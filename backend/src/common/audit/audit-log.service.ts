import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ActorType } from '../../generated/prisma/enums.js';
import { currentRequestContext } from './request-context.js';

/** Mã hành động ghi vào audit_logs.action — dùng hằng này thay vì chuỗi tự do để bộ lọc trang nhật ký khớp */
export const AuditAction = {
  // Xác thực
  LOGIN_SUCCEEDED: 'LOGIN_SUCCEEDED',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGIN_LOCKED_OUT: 'LOGIN_LOCKED_OUT',
  LOGOUT: 'LOGOUT',
  LOGOUT_ALL: 'LOGOUT_ALL',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  PASSWORD_RESET: 'PASSWORD_RESET',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  // Quản trị
  USER_STATUS_CHANGED: 'USER_STATUS_CHANGED',
  USER_ROLE_CHANGED: 'USER_ROLE_CHANGED',
  USER_INVITED: 'USER_INVITED',
  USER_FORCE_LOGOUT: 'USER_FORCE_LOGOUT',
  USER_FORCE_PASSWORD_RESET: 'USER_FORCE_PASSWORD_RESET',
  COURSE_STATUS_CHANGED: 'COURSE_STATUS_CHANGED',
  // Khóa học, ghi danh
  COURSE_UPDATED: 'COURSE_UPDATED',
  COURSE_DELETED: 'COURSE_DELETED',
  COURSE_CODE_REGENERATED: 'COURSE_CODE_REGENERATED',
  ENROLLMENT_REMOVED: 'ENROLLMENT_REMOVED',
  ENROLLMENT_RESTORED: 'ENROLLMENT_RESTORED',
  ENROLLMENT_LEFT: 'ENROLLMENT_LEFT',
  // Nội dung, hoạt động
  MODULE_DELETED: 'MODULE_DELETED',
  CONTENT_VISIBILITY_CHANGED: 'CONTENT_VISIBILITY_CHANGED',
  LESSON_DELETED: 'LESSON_DELETED',
  ASSIGNMENT_DELETED: 'ASSIGNMENT_DELETED',
  ASSIGNMENT_REOPENED: 'ASSIGNMENT_REOPENED',
  QUIZ_DELETED: 'QUIZ_DELETED',
  // Thùng rác (NC-A5): khôi phục / xóa vĩnh viễn mục đã xóa mềm
  CONTENT_RESTORED: 'CONTENT_RESTORED',
  CONTENT_PURGED: 'CONTENT_PURGED',
  QUIZ_UNPUBLISHED: 'QUIZ_UNPUBLISHED',
  QUIZ_REGRADED: 'QUIZ_REGRADED',
  QUIZ_ATTEMPT_DELETED: 'QUIZ_ATTEMPT_DELETED',
  OVERRIDE_CHANGED: 'OVERRIDE_CHANGED',
  // Điểm
  GRADE_DELETED: 'GRADE_DELETED',
  GRADES_RELEASED: 'GRADES_RELEASED',
  GRADE_RESCALED: 'GRADE_RESCALED',
  ANNOUNCEMENT_CANCELLED: 'ANNOUNCEMENT_CANCELLED',
  CALENDAR_EVENT_DELETED: 'CALENDAR_EVENT_DELETED',
} as const;
export type AuditActionCode = (typeof AuditAction)[keyof typeof AuditAction];

export interface AuditEntry {
  /** null khi hệ thống tự thực hiện (tác vụ định kỳ) */
  actorId: bigint | null;
  action: AuditActionCode | string;
  entityType: string;
  entityId: bigint;
  before?: Prisma.InputJsonValue | null;
  after?: Prisma.InputJsonValue | null;
}

type AuditClient = Pick<Prisma.TransactionClient, 'auditLog'>;

/**
 * Ghi nhật ký hệ thống dùng chung (CS-47). IP, trình duyệt và mã yêu cầu lấy tự động từ ngữ cảnh yêu cầu.
 * - Truyền `tx` để ghi trong cùng giao dịch với thao tác nghiệp vụ (thao tác lỗi thì nhật ký cũng không ghi).
 * - Không truyền `tx`: ghi ngoài giao dịch và không bao giờ ném lỗi (nhật ký hỏng không làm hỏng thao tác).
 */
@Injectable()
export class AuditLogService {
  private readonly logger = new Logger(AuditLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  private toData(entry: AuditEntry): Prisma.AuditLogUncheckedCreateInput {
    const ctx = currentRequestContext();
    return {
      actorId: entry.actorId,
      actorType: entry.actorId === null ? ActorType.SYSTEM : ActorType.USER,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      beforeData: entry.before ?? undefined,
      afterData: entry.after ?? undefined,
      requestId: ctx?.requestId ?? null,
      ipAddress: ctx?.ipAddress ?? null,
      userAgent: ctx?.userAgent ?? null,
    };
  }

  /** Ghi trong giao dịch có sẵn — lỗi sẽ làm giao dịch rollback */
  async recordIn(tx: AuditClient, entry: AuditEntry): Promise<void> {
    await tx.auditLog.create({ data: this.toData(entry) });
  }

  /** Ghi độc lập, nuốt lỗi */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: this.toData(entry) });
    } catch (err) {
      this.logger.error(`Không ghi được nhật ký ${entry.action} (${entry.entityType}#${entry.entityId}): ${(err as Error).message}`);
    }
  }
}
