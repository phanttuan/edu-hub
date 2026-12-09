import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { deleteInBatches } from '../notification/batch-delete.js';

const DAY_MS = 24 * 60 * 60_000;
/** Mặc định giữ nhật ký kiểm toán 1 năm */
export const DEFAULT_AUDIT_LOG_RETENTION_DAYS = 365;
const LOCK_TTL_MS = 30 * 60_000;

/**
 * Thời hạn lưu nhật ký kiểm toán (NC-A5): xóa bản ghi cũ hơn `AUDIT_LOG_RETENTION_DAYS` ngày (mặc định 365;
 * 0 = giữ mãi). Chạy mỗi đêm, chỉ một máy chủ chạy mỗi lượt; xóa theo lô 5.000 dòng (chỉ mục `occurred_at`).
 */
@Injectable()
export class AuditRetentionService {
  private readonly logger = new Logger(AuditRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly locks?: RedisLockService,
  ) {}

  /** Số ngày giữ; giá trị sai / âm → mặc định; 0 → giữ mãi */
  get retentionDays(): number {
    const raw = this.config?.get<string | number>('AUDIT_LOG_RETENTION_DAYS');
    if (raw === undefined || raw === null || raw === '') return DEFAULT_AUDIT_LOG_RETENTION_DAYS;
    const days = Number(raw);
    if (!Number.isInteger(days) || days < 0) {
      this.logger.warn(`AUDIT_LOG_RETENTION_DAYS="${raw}" không hợp lệ, dùng mặc định ${DEFAULT_AUDIT_LOG_RETENTION_DAYS}`);
      return DEFAULT_AUDIT_LOG_RETENTION_DAYS;
    }
    return days;
  }

  @Cron('50 3 * * *', { waitForCompletion: true, timeZone: APP_TIME_ZONE }) // giờ Việt Nam, không theo giờ máy chủ
  async scheduled(): Promise<void> {
    if (!this.locks) {
      await this.run();
      return;
    }
    await this.locks.runExclusive('audit-log-retention', LOCK_TTL_MS, () => this.run());
  }

  async run(now = new Date()): Promise<{ removed: number }> {
    const days = this.retentionDays;
    if (days === 0) return { removed: 0 };
    const where = { occurredAt: { lt: new Date(now.getTime() - days * DAY_MS) } };
    let removed = 0;
    try {
      removed = await deleteInBatches(
        async (take) =>
          (await this.prisma.auditLog.findMany({ where, select: { id: true }, orderBy: { occurredAt: 'asc' }, take })).map(
            (r) => r.id,
          ),
        async (ids) => (await this.prisma.auditLog.deleteMany({ where: { id: { in: ids } } })).count,
      );
    } catch (err) {
      this.logger.warn(`AUDIT_LOG_RETENTION_FAILED: ${(err as Error).message}`);
    }
    if (removed) this.logger.log(`AUDIT_LOG_RETENTION removed=${removed} retentionDays=${days}`);
    return { removed };
  }
}
