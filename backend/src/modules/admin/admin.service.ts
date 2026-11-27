import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { UserRole, UserStatus } from '../../generated/prisma/enums.js';
import { invalidateUserStateCache } from '../../common/guards/jwt-auth.guard.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { TokenRevocationService } from '../../common/redis/token-revocation.service.js';
import { NotificationService } from '../notification/notification.service.js';
import { AccountNoticeService } from '../mail/account-notice.service.js';
import {
  PASSWORD_HASH_ROUNDS,
  generateTemporaryPassword,
  roleLabel,
} from '../auth/password-policy.js';
import {
  AdminAuditLogsQueryDto,
  AdminCreateUserDto,
  AdminUserRoleDto,
  AdminUsersQueryDto,
  AdminUserStatusDto,
} from './dto/admin.dto.js';

export const ADMIN_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  avatarUrl: true,
  role: true,
  status: true,
  lockReason: true,
  mustChangePassword: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

/** Giao dịch có gửi email bên trong (mời / đặt lại mật khẩu): chờ nhà cung cấp email lâu hơn mặc định 5 giây */
const EMAIL_TX_OPTIONS = { timeout: 20_000, maxWait: 5_000 };

/** Ngày dạng YYYY-MM-DD (bộ lọc chọn ngày) → tính trọn ngày đó cho mốc "đến" */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditLogService,
    @Optional() private readonly revocation?: TokenRevocationService,
    @Optional() private readonly notices?: AccountNoticeService,
  ) {}

  async findAuditLogs(query: AdminAuditLogsQueryDto) {
    const {
      action,
      entityType,
      entityId,
      actorId,
      search,
      from,
      to,
      page = 1,
      limit = 20,
    } = query;
    const start = from ? new Date(from) : undefined;
    // "Đến ngày 09/11" phải gồm cả ngày 09/11 → < 00:00 ngày 10/11
    const endExclusive = to && DATE_ONLY.test(to) ? new Date(new Date(to).getTime() + 24 * 60 * 60_000) : undefined;
    const end = to && !endExclusive ? new Date(to) : undefined;
    if (start && (end ?? endExclusive) && start > (end ?? endExclusive)!)
      throw new BadRequestException(
        'Thời gian bắt đầu phải trước thời gian kết thúc',
      );
    if (actorId && BigInt(actorId) > 9223372036854775807n)
      throw new BadRequestException('ID người thực hiện không hợp lệ');
    if (entityId && BigInt(entityId) > 9223372036854775807n)
      throw new BadRequestException('ID đối tượng không hợp lệ');
    const where: Prisma.AuditLogWhereInput = {
      ...(action && { action }),
      ...(entityType && { entityType }),
      ...(entityId && { entityId: BigInt(entityId) }),
      ...(actorId && { actorId: BigInt(actorId) }),
      ...((start || end || endExclusive) && {
        occurredAt: {
          ...(start && { gte: start }),
          ...(end && { lte: end }),
          ...(endExclusive && { lt: endExclusive }),
        },
      }),
      // Ô tìm kiếm: tên / email người thực hiện, địa chỉ IP, mã yêu cầu
      ...(search && {
        OR: [
          { actor: { is: { fullName: { contains: search, mode: 'insensitive' } } } },
          { actor: { is: { email: { contains: search, mode: 'insensitive' } } } },
          { ipAddress: { contains: search } },
          ...(/^[0-9a-f-]{36}$/i.test(search) ? [{ requestId: search }] : []),
        ],
      }),
    };
    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          occurredAt: true,
          actorType: true,
          action: true,
          entityType: true,
          entityId: true,
          beforeData: true,
          afterData: true,
          requestId: true,
          ipAddress: true,
          userAgent: true,
          actor: { select: { id: true, fullName: true, email: true } },
        },
      }),
    ]);
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findUsers(query: AdminUsersQueryDto) {
    const { search, role, status, page = 1, limit = 20 } = query;
    const where: Prisma.UserWhereInput = {
      ...(role && { role }),
      ...(status && { status }),
      ...(search && {
        OR: [
          { fullName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };
    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: ADMIN_USER_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findUser(userId: bigint) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: ADMIN_USER_SELECT,
    });
    if (!user) throw new NotFoundException('Người dùng không tồn tại');
    return user;
  }

  /** Đối tượng thao tác phải tồn tại, không phải chính mình và không phải quản trị viên khác */
  private assertManageable(
    target: { role: UserRole } | null,
    targetId: bigint,
    actorId: bigint,
    action: string,
  ): asserts target is NonNullable<typeof target> {
    if (!target) throw new NotFoundException('Người dùng không tồn tại');
    if (targetId === actorId)
      throw new ForbiddenException(`Không thể ${action} cho chính tài khoản của bạn`);
    if (target.role === UserRole.ADMIN)
      throw new ForbiddenException(`Không thể ${action} cho quản trị viên khác`);
  }

  /** Vô hiệu ngay mọi phiên đang dùng của người dùng (access token, trạng thái đệm, kết nối thời gian thực) */
  private async endActiveSessions(userId: bigint) {
    await this.revocation?.revokeAllBefore(userId);
    invalidateUserStateCache(userId);
    this.notifications.disconnectUser(userId);
  }

  async changeUserStatus(
    userId: bigint,
    dto: AdminUserStatusDto,
    actorId: bigint,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({
        where: { id: userId },
        select: ADMIN_USER_SELECT,
      });
      if (!before) throw new NotFoundException('Người dùng không tồn tại');
      if (before.role === UserRole.ADMIN)
        throw new ForbiddenException(
          'Không thể thay đổi trạng thái quản trị viên',
        );
      if (before.status === dto.status)
        throw new ConflictException('Tài khoản đã ở trạng thái này');
      const locking = dto.status === UserStatus.LOCKED;
      const result = await tx.user.updateMany({
        where: {
          id: userId,
          status: before.status,
          role: before.role,
          updatedAt: before.updatedAt,
        },
        // Lý do khóa được lưu để hiện cho người dùng ở màn đăng nhập (CS-48); mở khóa thì xóa
        data: { status: dto.status, lockReason: locking ? dto.reason : null },
      });
      if (result.count !== 1)
        throw new ConflictException('Tài khoản vừa thay đổi. Vui lòng tải lại');
      if (locking) {
        await tx.refreshToken.updateMany({
          where: { userId, revoked: false },
          data: { revoked: true, revokedAt: new Date() },
        });
      }
      await this.audit.recordIn(tx, {
        actorId,
        action: AuditAction.USER_STATUS_CHANGED,
        entityType: 'User',
        entityId: userId,
        before: { status: before.status },
        after: { status: dto.status, reason: dto.reason },
      });
      return tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: ADMIN_USER_SELECT,
      });
    });
    invalidateUserStateCache(userId);
    if (dto.status === UserStatus.LOCKED) {
      await this.revocation?.revokeAllBefore(userId);
      this.notifications.disconnectUser(userId);
      this.notices?.notifyAccountLocked(updated, dto.reason);
    } else {
      this.notices?.notifyAccountUnlocked(updated);
    }
    return updated;
  }

  /**
   * Mời / tạo người dùng (CS-48): mật khẩu tạm ngẫu nhiên gửi qua email, bắt đổi ở lần đăng nhập đầu.
   * Email gửi TRONG giao dịch: không gửi được thì không tạo tài khoản (người dùng không có cách nào đăng nhập).
   */
  async createUser(dto: AdminCreateUserDto, actorId: bigint) {
    const email = dto.email.trim().toLowerCase();
    const exists = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (exists) throw new ConflictException(`Email ${email} đã có tài khoản trong hệ thống`);

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, PASSWORD_HASH_ROUNDS);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email,
            fullName: dto.fullName,
            role: dto.role,
            status: UserStatus.ACTIVE,
            passwordHash,
            mustChangePassword: true,
          },
          select: ADMIN_USER_SELECT,
        });
        await this.audit.recordIn(tx, {
          actorId,
          action: AuditAction.USER_INVITED,
          entityType: 'User',
          entityId: user.id,
          after: { email, fullName: dto.fullName, role: dto.role },
        });
        if (!this.notices) throw new BadRequestException('Hệ thống gửi email chưa sẵn sàng');
        await this.notices.sendTemporaryPassword(
          { email, fullName: dto.fullName, roleLabel: roleLabel(dto.role) },
          temporaryPassword,
          'INVITE',
        );
        return user;
      }, EMAIL_TX_OPTIONS);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002')
        throw new ConflictException(`Email ${email} đã có tài khoản trong hệ thống`);
      if (err instanceof BadRequestException) {
        throw new BadRequestException(
          'Không gửi được email mời nên chưa tạo tài khoản. Vui lòng kiểm tra cấu hình email (RESEND_API_KEY) hoặc thử lại sau.',
        );
      }
      throw err;
    }
  }

  /**
   * Đổi vai trò (CS-48). Không đổi vai trò của chính mình / quản trị viên khác. Giáo viên còn phụ trách khóa học
   * không đổi được sang vai trò khác (khóa học sẽ không còn ai quản lý). Phiên hiện tại bị vô hiệu để token
   * mang vai trò mới ngay ở lần làm mới kế tiếp.
   */
  async changeUserRole(userId: bigint, dto: AdminUserRoleDto, actorId: bigint) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id: userId }, select: ADMIN_USER_SELECT });
      this.assertManageable(before, userId, actorId, 'đổi vai trò');
      if (before.role === dto.role) throw new ConflictException(`Người dùng đã có vai trò ${roleLabel(dto.role)}`);
      if (before.role === UserRole.TEACHER) {
        const owned = await tx.course.count({ where: { ownerId: userId } });
        if (owned > 0)
          throw new ConflictException(
            `Giáo viên đang phụ trách ${owned} khóa học. Hãy chuyển các khóa học cho giáo viên khác trước khi đổi vai trò.`,
          );
      }
      const result = await tx.user.updateMany({
        where: { id: userId, role: before.role, updatedAt: before.updatedAt },
        data: { role: dto.role },
      });
      if (result.count !== 1) throw new ConflictException('Tài khoản vừa thay đổi. Vui lòng tải lại');
      await this.audit.recordIn(tx, {
        actorId,
        action: AuditAction.USER_ROLE_CHANGED,
        entityType: 'User',
        entityId: userId,
        before: { role: before.role },
        after: { role: dto.role, reason: dto.reason },
      });
      return tx.user.findUniqueOrThrow({ where: { id: userId }, select: ADMIN_USER_SELECT });
    });
    await this.endActiveSessions(userId);
    return updated;
  }

  /**
   * Buộc đặt lại mật khẩu (CS-48): mật khẩu cũ mất hiệu lực, gửi mật khẩu tạm qua email, đăng xuất mọi thiết bị,
   * bắt đổi mật khẩu ngay khi đăng nhập. Không gửi được email → hủy (mật khẩu cũ vẫn dùng được).
   */
  async forcePasswordReset(userId: bigint, reason: string, actorId: bigint) {
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, PASSWORD_HASH_ROUNDS);
    let updated;
    try {
      updated = await this.prisma.$transaction(async (tx) => {
        const before = await tx.user.findUnique({ where: { id: userId }, select: ADMIN_USER_SELECT });
        this.assertManageable(before, userId, actorId, 'buộc đặt lại mật khẩu');
        if (before.status === UserStatus.LOCKED)
          throw new ConflictException('Tài khoản đang bị khóa. Hãy mở khóa trước khi đặt lại mật khẩu.');
        await tx.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: true } });
        await tx.refreshToken.updateMany({
          where: { userId, revoked: false },
          data: { revoked: true, revokedAt: new Date() },
        });
        await this.audit.recordIn(tx, {
          actorId,
          action: AuditAction.USER_FORCE_PASSWORD_RESET,
          entityType: 'User',
          entityId: userId,
          after: { reason },
        });
        if (!this.notices) throw new BadRequestException('Hệ thống gửi email chưa sẵn sàng');
        await this.notices.sendTemporaryPassword(
          { email: before.email, fullName: before.fullName, roleLabel: roleLabel(before.role) },
          temporaryPassword,
          'RESET',
        );
        return tx.user.findUniqueOrThrow({ where: { id: userId }, select: ADMIN_USER_SELECT });
      }, EMAIL_TX_OPTIONS);
    } catch (err) {
      if (err instanceof BadRequestException) {
        throw new BadRequestException(
          'Không gửi được email chứa mật khẩu tạm nên chưa đặt lại mật khẩu. Vui lòng kiểm tra cấu hình email hoặc thử lại sau.',
        );
      }
      throw err;
    }
    await this.endActiveSessions(userId);
    return updated;
  }

  /** Buộc đăng xuất mọi thiết bị (CS-48) */
  async forceLogout(userId: bigint, reason: string, actorId: bigint) {
    const revoked = await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUnique({ where: { id: userId }, select: ADMIN_USER_SELECT });
      this.assertManageable(before, userId, actorId, 'buộc đăng xuất');
      const result = await tx.refreshToken.updateMany({
        where: { userId, revoked: false },
        data: { revoked: true, revokedAt: new Date() },
      });
      await this.audit.recordIn(tx, {
        actorId,
        action: AuditAction.USER_FORCE_LOGOUT,
        entityType: 'User',
        entityId: userId,
        after: { reason, revokedSessions: result.count },
      });
      return result.count;
    });
    await this.endActiveSessions(userId);
    this.logger.log(`Quản trị viên ${actorId} buộc đăng xuất người dùng ${userId} (${revoked} phiên).`);
    return { revokedSessions: revoked };
  }
}
