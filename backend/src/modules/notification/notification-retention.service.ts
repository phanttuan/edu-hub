import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

const DAY_MS = 24 * 60 * 60_000;
/** Thông báo ĐÃ ĐỌC cũ hơn bấy nhiêu ngày bị xóa */
export const READ_RETENTION_DAYS = 180;
/** Mọi thông báo (kể cả chưa đọc) cũ hơn bấy nhiêu ngày bị xóa — sau một năm nội dung không còn giá trị nhắc việc */
export const MAX_RETENTION_DAYS = 365;
/** Xóa theo lô để không khóa bảng lâu khi lần đầu dọn một lượng lớn dữ liệu cũ */
const BATCH_SIZE = 5_000;
const MAX_BATCHES_PER_RUN = 200;

/**
 * Thời hạn lưu thông báo (CS-37): bảng thông báo tăng theo (số học viên × số sự kiện) nên phải có hạn lưu.
 * Chạy mỗi đêm; xóa là thao tác lặp lại an toàn nên nhiều instance cùng chạy không gây sai dữ liệu.
 * Số chưa đọc không đổi khi xóa bản đã đọc; bản chưa đọc quá 365 ngày bị xóa thì số chưa đọc tự giảm
 * ở lần tải sau (đệm tổng quan chỉ sống 60 giây).
 */
@Injectable()
export class NotificationRetentionService {
  private readonly logger = new Logger(NotificationRetentionService.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron('40 3 * * *', { waitForCompletion: true })
  async run(now = new Date()): Promise<{ removed: number }> {
    const where: Prisma.NotificationWhereInput = {
      OR: [
        { readAt: { not: null }, createdAt: { lt: new Date(now.getTime() - READ_RETENTION_DAYS * DAY_MS) } },
        { createdAt: { lt: new Date(now.getTime() - MAX_RETENTION_DAYS * DAY_MS) } },
      ],
    };
    let removed = 0;
    try {
      for (let batch = 0; batch < MAX_BATCHES_PER_RUN; batch++) {
        const ids = await this.prisma.notification.findMany({ where, select: { id: true }, take: BATCH_SIZE });
        if (ids.length === 0) break;
        const { count } = await this.prisma.notification.deleteMany({ where: { id: { in: ids.map((r) => r.id) } } });
        removed += count;
        if (ids.length < BATCH_SIZE) break;
      }
    } catch (err) {
      this.logger.warn(`NOTIFICATION_RETENTION_FAILED removed=${removed}: ${(err as Error).message}`);
    }
    if (removed) this.logger.log(`NOTIFICATION_RETENTION removed=${removed}`);
    return { removed };
  }
}
