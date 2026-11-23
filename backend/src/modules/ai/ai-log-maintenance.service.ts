import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AI_CONFIG, type AiConfig } from '../../config/ai.config.js';
import { aiRequestCeilingMs } from './ai.service.js';
import { PrismaService } from '../../database/prisma.service.js';

/** Bản ghi STARTED quá hạn chót này coi như tiến trình đã dừng giữa chừng (máy chủ khởi động lại / sập) */
const ABANDONED_PADDING_MS = 5 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Bảo trì bảng nhật ký gọi AI, chạy mỗi giờ:
 * - lần gọi kẹt ở STARTED quá AI_TIMEOUT_MS + 5 phút → FAILED (mã AI_ABANDONED), để thống kê không lẫn yêu cầu "đang chạy" giả;
 * - xóa nhật ký cũ hơn AI_LOG_RETENTION_DAYS ngày (0 = giữ mãi). Nội dung AI đã dùng (mục tiêu, câu hỏi, lộ trình…)
 *   chỉ mất liên kết truy vết tới lần gọi (khóa ngoại SET NULL), không mất dữ liệu.
 */
@Injectable()
export class AiLogMaintenanceService {
  private readonly logger = new Logger(AiLogMaintenanceService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
  ) {}

  @Cron('17 * * * *', { waitForCompletion: true })
  async run(now = new Date()) {
    try {
      const abandoned = await this.prisma.aiRequestLog.updateMany({
        where: { status: 'STARTED', createdAt: { lt: new Date(now.getTime() - aiRequestCeilingMs(this.config) - ABANDONED_PADDING_MS) } },
        data: { status: 'FAILED', errorCode: 'AI_ABANDONED', finishedAt: now },
      });
      let removed = 0;
      if (this.config.logRetentionDays > 0) {
        ({ count: removed } = await this.prisma.aiRequestLog.deleteMany({
          where: { createdAt: { lt: new Date(now.getTime() - this.config.logRetentionDays * DAY_MS) } },
        }));
      }
      if (abandoned.count || removed) this.logger.log(`AI_LOG_MAINTENANCE abandoned=${abandoned.count} removed=${removed}`);
      return { abandoned: abandoned.count, removed };
    } catch {
      this.logger.warn('AI_LOG_MAINTENANCE_FAILED');
      return { abandoned: 0, removed: 0 };
    }
  }
}
