import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { UserRole, UserStatus } from '../../generated/prisma/enums.js';
import { invalidateUserStateCache } from '../../common/guards/jwt-auth.guard.js';
import { NotificationService } from '../notification/notification.service.js';
import {
  AdminAuditLogsQueryDto,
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
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationService,
  ) {}

  async findAuditLogs(query: AdminAuditLogsQueryDto) {
    const {
      action,
      entityType,
      actorId,
      from,
      to,
      page = 1,
      limit = 20,
    } = query;
    const start = from ? new Date(from) : undefined;
    const end = to ? new Date(to) : undefined;
    if (start && end && start > end)
      throw new BadRequestException(
        'Thời gian bắt đầu phải trước thời gian kết thúc',
      );
    if (actorId && BigInt(actorId) > 9223372036854775807n)
      throw new BadRequestException('ID người thực hiện không hợp lệ');
    const where: Prisma.AuditLogWhereInput = {
      ...(action && { action }),
      ...(entityType && { entityType }),
      ...(actorId && { actorId: BigInt(actorId) }),
      ...((start || end) && {
        occurredAt: { ...(start && { gte: start }), ...(end && { lte: end }) },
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

  async changeUserStatus(
    userId: bigint,
    dto: AdminUserStatusDto,
    actorId: bigint,
    requestId?: string,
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
      const result = await tx.user.updateMany({
        where: {
          id: userId,
          status: before.status,
          role: before.role,
          updatedAt: before.updatedAt,
        },
        data: { status: dto.status },
      });
      if (result.count !== 1)
        throw new ConflictException('Tài khoản vừa thay đổi. Vui lòng tải lại');
      if (dto.status === UserStatus.LOCKED) {
        await tx.refreshToken.updateMany({
          where: { userId, revoked: false },
          data: { revoked: true },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId,
          action: 'USER_STATUS_CHANGED',
          entityType: 'User',
          entityId: userId,
          requestId,
          beforeData: { status: before.status },
          afterData: { status: dto.status, reason: dto.reason },
        },
      });
      return tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: ADMIN_USER_SELECT,
      });
    });
    invalidateUserStateCache(userId);
    if (dto.status === UserStatus.LOCKED)
      this.notifications.disconnectUser(userId);
    return updated;
  }
}
