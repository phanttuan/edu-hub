import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { deleteInBatches } from './batch-delete.js';

const DAY_MS = 24 * 60 * 60_000;
/** Thông báo ĐÃ ĐỌC cũ hơn bấy nhiêu ngày bị xóa (NC-A5) */
export const READ_RETENTION_DAYS = 90;
/** Mọi thông báo (kể cả chưa đọc) cũ hơn bấy nhiêu ngày bị xóa — sau một năm nội dung không còn giá trị nhắc việc */
export const MAX_RETENTION_DAYS = 365;
/** Khóa tác vụ định kỳ: đủ dài cho lượt dọn lớn nhất (200 lô × 5.000 dòng) */
const LOCK_TTL_MS = 30 * 60_000;

/**
 * Thời hạn lưu thông báo (CS-37, NC-A5): bảng thông báo tăng theo (số học viên × số sự kiện) nên phải có hạn lưu.
 * Chạy mỗi đêm, chỉ một máy chủ chạy mỗi lượt (NC-A4); xóa theo lô 5.000 dòng để không khóa bảng lâu.
 * Số chưa đọc không đổi khi xóa bản đã đọc; bản chưa đọc quá 365 ngày bị xóa thì số chưa đọc tự giảm
 * ở lần tải sau (đệm tổng quan chỉ sống 60 giây).
 */
@Injectable()
export class NotificationRetentionService {
  private readonly logger = new Logger(NotificationRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Tùy chọn cho unit test; trong ứng dụng luôn có (RedisModule toàn cục)
    @Optional() private readonly locks?: RedisLockService,
  ) {}

  @Cron('40 3 * * *', { waitForCompletion: true, timeZone: APP_TIME_ZONE }) // giờ Việt Nam, không theo giờ máy chủ
  async scheduled(): Promise<void> {
    if (!this.locks) {
      await this.run();
      return;
    }
    await this.locks.runExclusive('notification-retention', LOCK_TTL_MS, () => this.run());
  }

  async run(now = new Date()): Promise<{ removed: number }> {
    const where: Prisma.NotificationWhereInput = {
      OR: [
        { readAt: { not: null }, createdAt: { lt: new Date(now.getTime() - READ_RETENTION_DAYS * DAY_MS) } },
        { createdAt: { lt: new Date(now.getTime() - MAX_RETENTION_DAYS * DAY_MS) } },
      ],
    };
    let removed = 0;
    try {
      removed = await deleteInBatches(
        async (take) =>
          (await this.prisma.notification.findMany({ where, select: { id: true }, take })).map((r) => r.id),
        async (ids) => (await this.prisma.notification.deleteMany({ where: { id: { in: ids } } })).count,
      );
    } catch (err) {
      this.logger.warn(`NOTIFICATION_RETENTION_FAILED: ${(err as Error).message}`);
    }
    if (removed) this.logger.log(`NOTIFICATION_RETENTION removed=${removed}`);
    return { removed };
  }
}
