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
import { AiRequestStatus, UserRole, UserStatus } from '../../generated/prisma/enums.js';
import { invalidateUserStateCache } from '../../common/guards/jwt-auth.guard.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { TokenRevocationService } from '../../common/redis/token-revocation.service.js';
import { startOfAppDay } from '../../common/constants/time-zone.js';
import { NotificationService } from '../notification/notification.service.js';
import { AccountNoticeService } from '../mail/account-notice.service.js';
import {
  PASSWORD_HASH_ROUNDS,
  generateTemporaryPassword,
  roleLabel,
} from '../auth/password-policy.js';
import {
  AdminAiUsageQueryDto,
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

/** Giao dịch có email bên trong (mời / đặt lại mật khẩu): khi không có hàng đợi thì gửi trực tiếp → chờ nhà cung cấp lâu hơn mặc định 5 giây */
const EMAIL_TX_OPTIONS = { timeout: 20_000, maxWait: 5_000 };

/** Từ khóa tìm người dùng dài từ bấy nhiêu ký tự thì xếp theo độ giống (pg_trgm cần ≥ 3 ký tự mới có trigram đầy đủ) */
const SIMILARITY_MIN_LENGTH = 3;

const DAY_MS = 24 * 60 * 60_000;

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
    // Ngày dạng YYYY-MM-DD (bộ lọc chọn ngày) hiểu theo giờ Việt Nam, không theo UTC hay giờ máy chủ.
    // "Đến ngày 09/11" phải gồm cả ngày 09/11 → < 00:00 ngày 10/11 giờ Việt Nam
    const fromDay = from ? startOfAppDay(from) : null;
    const toDay = to ? startOfAppDay(to) : null;
    const start = from ? (fromDay ?? new Date(from)) : undefined;
    const endExclusive = toDay ? new Date(toDay.getTime() + DAY_MS) : undefined;
    const end = to && !endExclusive ? new Date(to) : undefined;
    if (start && (end ?? endExclusive) && start > (end ?? endExclusive)!)
      throw new BadRequestException(
        'Thời gian bắt đầu phải trước thời gian kết thúc',
      );
    if (actorId && BigInt(actorId) > 9223372036854775807n)
      throw new BadRequestException('Mã người thực hiện không hợp lệ');
    if (entityId && BigInt(entityId) > 9223372036854775807n)
      throw new BadRequestException('Mã đối tượng không hợp lệ');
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

  /**
   * Danh sách người dùng cho trang quản trị (NC-A1): lọc vai trò / trạng thái, tìm theo tên hoặc email bằng
   * `ILIKE '%…%'` (Prisma `contains` + `mode: 'insensitive'`) — dùng được chỉ mục trigram GIN trên `full_name`, `email`.
   * Từ khóa từ 3 ký tự: xếp theo độ giống (`similarity` của pg_trgm, lấy max của tên và email) rồi mới tới ngày tạo,
   * để "nguyen van an" đưa đúng người lên đầu thay vì người mới tạo gần nhất. Tập kết quả và `meta` không đổi.
   */
  async findUsers(query: AdminUsersQueryDto) {
    const { role, status, page = 1, limit = 20 } = query;
    const search = query.search?.trim() || undefined;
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
    const skip = (page - 1) * limit;
    const meta = (total: number) => ({ total, page, limit, totalPages: Math.ceil(total / limit) });

    if (search && search.length >= SIMILARITY_MIN_LENGTH) {
      const [total, ranked] = await Promise.all([
        this.prisma.user.count({ where }),
        this.rankUsersBySimilarity(search, role, status, skip, limit),
      ]);
      const ids = ranked.map((r) => r.id);
      const rows = ids.length
        ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: ADMIN_USER_SELECT })
        : [];
      const byId = new Map(rows.map((u) => [u.id.toString(), u]));
      const items = ids.map((id) => byId.get(id.toString())).filter((u): u is NonNullable<typeof u> => u !== undefined);
      return { items, meta: meta(total) };
    }

    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        select: ADMIN_USER_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
      }),
    ]);
    return { items, meta: meta(total) };
  }

  /**
   * Một trang id người dùng khớp từ khóa, xếp theo độ giống. Truy vấn có tham số (không ghép chuỗi);
   * điều kiện lọc trùng khớp với `where` của Prisma ở trên nên tổng số và trang luôn nhất quán.
   */
  private rankUsersBySimilarity(
    search: string,
    role: UserRole | undefined,
    status: UserStatus | undefined,
    skip: number,
    take: number,
  ): Promise<{ id: bigint }[]> {
    // Ký tự đại diện của LIKE trong từ khóa được hiểu theo nghĩa đen, giống `contains` của Prisma
    const pattern = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const filters = [Prisma.sql`(u.full_name ILIKE ${pattern} OR u.email ILIKE ${pattern})`];
    if (role) filters.push(Prisma.sql`u.role::text = ${role}`);
    if (status) filters.push(Prisma.sql`u.status::text = ${status}`);
    return this.prisma.$queryRaw<{ id: bigint }[]>`
      SELECT u.id
      FROM users u
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY GREATEST(similarity(u.full_name, ${search}), similarity(u.email, ${search})) DESC,
               u.created_at DESC, u.id DESC
      LIMIT ${take} OFFSET ${skip}`;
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
   * Email mời được xếp hàng TRONG giao dịch (outbox, NC-A3): tài khoản chỉ tồn tại khi email chắc chắn sẽ được gửi
   * (có thử lại); chưa cấu hình gửi email thì không tạo tài khoản (người dùng không có cách nào đăng nhập).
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
          tx,
        );
        return user;
      }, EMAIL_TX_OPTIONS);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002')
        throw new ConflictException(`Email ${email} đã có tài khoản trong hệ thống`);
      if (err instanceof BadRequestException) {
        throw new BadRequestException(
          'Không gửi được email mời nên chưa tạo tài khoản. Vui lòng kiểm tra cấu hình email hoặc thử lại sau.',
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
            `Không thể đổi vai trò vì giáo viên này đang sở hữu ${owned} khóa học trong hệ thống.`,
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
          tx,
        );
        return tx.user.findUniqueOrThrow({ where: { id: userId }, select: ADMIN_USER_SELECT });
      }, EMAIL_TX_OPTIONS);
    } catch (err) {
      if (err instanceof BadRequestException) {
        throw new BadRequestException(
          'Không gửi được email mật khẩu tạm nên chưa đặt lại mật khẩu. Vui lòng thử lại sau.',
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

  /** Theo dõi sử dụng AI theo khoảng thời gian, tính năng, model và danh sách chi tiết (NC-D2) */
  async getAiUsage(query: AdminAiUsageQueryDto) {
    const { days = 30, feature, status, page = 1, limit = 20 } = query;
    const search = query.search?.trim() || undefined;
    const since = new Date(Date.now() - days * 24 * 60 * 60_000);
    const periodWhere: Prisma.AiRequestLogWhereInput = { createdAt: { gte: since } };
    const listWhere: Prisma.AiRequestLogWhereInput = {
      ...periodWhere,
      ...(feature && { feature }),
      ...(status && { status }),
      ...(search && {
        OR: [
          { model: { contains: search, mode: 'insensitive' } },
          { resolvedModel: { contains: search, mode: 'insensitive' } },
          { errorCode: { contains: search, mode: 'insensitive' } },
          { user: { is: { fullName: { contains: search, mode: 'insensitive' } } } },
          { user: { is: { email: { contains: search, mode: 'insensitive' } } } },
        ],
      }),
    };

    const [totals, statusGroups, featureGroups, featureStatusGroups, modelGroups, listTotal, items] =
      await Promise.all([
        this.prisma.aiRequestLog.aggregate({
          where: periodWhere,
          _count: { _all: true },
          _avg: { durationMs: true },
          _sum: { inputTokens: true, outputTokens: true },
        }),
        this.prisma.aiRequestLog.groupBy({
          by: ['status'],
          where: periodWhere,
          _count: { _all: true },
        }),
        this.prisma.aiRequestLog.groupBy({
          by: ['feature'],
          where: periodWhere,
          _count: { _all: true },
          _avg: { durationMs: true },
          _sum: { inputTokens: true, outputTokens: true },
        }),
        this.prisma.aiRequestLog.groupBy({
          by: ['feature', 'status'],
          where: periodWhere,
          _count: { _all: true },
        }),
        this.prisma.aiRequestLog.groupBy({
          by: ['provider', 'model'],
          where: periodWhere,
          _count: { _all: true },
          _avg: { durationMs: true },
          _sum: { inputTokens: true, outputTokens: true },
          orderBy: { _count: { model: 'desc' } },
          take: 10,
        }),
        this.prisma.aiRequestLog.count({ where: listWhere }),
        this.prisma.aiRequestLog.findMany({
          where: listWhere,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true,
            feature: true,
            provider: true,
            model: true,
            resolvedModel: true,
            promptVersion: true,
            status: true,
            errorCode: true,
            attemptCount: true,
            inputTokens: true,
            outputTokens: true,
            durationMs: true,
            createdAt: true,
            finishedAt: true,
            user: { select: { id: true, fullName: true, email: true } },
          },
        }),
      ]);

    const statusCount = (s: AiRequestStatus) =>
      statusGroups.find((g) => g.status === s)?._count._all ?? 0;
    const total = totals._count._all;
    const succeeded = statusCount(AiRequestStatus.SUCCESS);
    const failed = statusCount(AiRequestStatus.FAILED);
    const rejected = statusCount(AiRequestStatus.REJECTED);
    const interrupted = statusCount(AiRequestStatus.INTERRUPTED);

    const byFeature = featureGroups
      .map((g) => {
        const countByStatus = (s: AiRequestStatus) =>
          featureStatusGroups.find((fs) => fs.feature === g.feature && fs.status === s)?._count._all ?? 0;
        return {
          feature: g.feature,
          total: g._count._all,
          succeeded: countByStatus(AiRequestStatus.SUCCESS),
          failed:
            countByStatus(AiRequestStatus.FAILED) +
            countByStatus(AiRequestStatus.REJECTED) +
            countByStatus(AiRequestStatus.INTERRUPTED),
          avgDurationMs: g._avg.durationMs ? Math.round(g._avg.durationMs) : 0,
          inputTokens: g._sum.inputTokens ?? 0,
          outputTokens: g._sum.outputTokens ?? 0,
        };
      })
      .sort((a, b) => b.total - a.total);

    const byModel = modelGroups.map((g) => ({
      provider: g.provider,
      model: g.model,
      total: g._count._all,
      avgDurationMs: g._avg.durationMs ? Math.round(g._avg.durationMs) : 0,
      inputTokens: g._sum.inputTokens ?? 0,
      outputTokens: g._sum.outputTokens ?? 0,
    }));

    return {
      days,
      summary: {
        total,
        succeeded,
        failed,
        rejected,
        interrupted,
        successRate: total > 0 ? Math.round((succeeded / total) * 1000) / 10 : 0,
        avgDurationMs: totals._avg.durationMs ? Math.round(totals._avg.durationMs) : 0,
        totalInputTokens: totals._sum.inputTokens ?? 0,
        totalOutputTokens: totals._sum.outputTokens ?? 0,
      },
      byFeature,
      byModel,
      logs: {
        items,
        meta: { total: listTotal, page, limit, totalPages: Math.ceil(listTotal / limit) },
      },
    };
  }
}
