import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AI_CONFIG, type AiConfig } from '../../config/ai.config.js';
import { aiRequestCeilingMs } from './ai.service.js';
import { PrismaService } from '../../database/prisma.service.js';

/**
 * Bản ghi STARTED quá trần thời gian một yêu cầu AI + khoảng đệm này chắc chắn không còn tiến trình nào xử lý
 * (máy chủ khởi động lại / sập giữa chừng). Khoảng đệm nhỏ vì trần đã là hạn chót cứng của AiService; nó chỉ
 * bù lệch đồng hồ giữa các instance và thời gian ghi log sau khi gọi xong.
 */
const INTERRUPTED_PADDING_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Mã lỗi ghi vào nhật ký cho yêu cầu bị gián đoạn — khớp mã AI_INTERRUPTED trong ai.errors.ts */
export const AI_INTERRUPTED_CODE = 'AI_INTERRUPTED';

/**
 * Bảo trì bảng nhật ký gọi AI:
 * - CS-71: lần gọi kẹt ở STARTED quá trần thời gian AI → INTERRUPTED (mã AI_INTERRUPTED, "bị gián đoạn, hãy thử lại").
 *   Chạy ngay khi khởi động (dọn những yêu cầu bị cắt ngang bởi lần khởi động lại vừa rồi) và mỗi 5 phút
 *   (một instance khác chết giữa chừng). Không đánh dấu yêu cầu còn trong trần → an toàn khi chạy nhiều instance.
 * - Mỗi giờ: xóa nhật ký cũ hơn AI_LOG_RETENTION_DAYS ngày (0 = giữ mãi). Nội dung AI đã dùng (mục tiêu, câu hỏi,
 *   lộ trình…) chỉ mất liên kết truy vết tới lần gọi (khóa ngoại SET NULL), không mất dữ liệu.
 */
@Injectable()
export class AiLogMaintenanceService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AiLogMaintenanceService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
  ) {}

  /** Không chờ: khởi động ứng dụng không phụ thuộc việc dọn nhật ký */
  onApplicationBootstrap() {
    void this.markInterrupted();
  }

  /** Đánh dấu INTERRUPTED các yêu cầu STARTED đã quá trần thời gian; không bao giờ ném lỗi */
  @Cron('*/5 * * * *', { waitForCompletion: true })
  async markInterrupted(now = new Date()): Promise<number> {
    try {
      const { count } = await this.prisma.aiRequestLog.updateMany({
        where: {
          status: 'STARTED',
          createdAt: { lt: new Date(now.getTime() - aiRequestCeilingMs(this.config) - INTERRUPTED_PADDING_MS) },
        },
        data: { status: 'INTERRUPTED', errorCode: AI_INTERRUPTED_CODE, finishedAt: now },
      });
      if (count) this.logger.warn(`AI_LOG_INTERRUPTED count=${count}`);
      return count;
    } catch {
      this.logger.warn('AI_LOG_INTERRUPTED_SWEEP_FAILED');
      return 0;
    }
  }

  @Cron('17 * * * *', { waitForCompletion: true })
  async run(now = new Date()) {
    const interrupted = await this.markInterrupted(now);
    let removed = 0;
    if (this.config.logRetentionDays > 0) {
      try {
        ({ count: removed } = await this.prisma.aiRequestLog.deleteMany({
          where: { createdAt: { lt: new Date(now.getTime() - this.config.logRetentionDays * DAY_MS) } },
        }));
      } catch {
        this.logger.warn('AI_LOG_MAINTENANCE_FAILED');
      }
    }
    if (removed) this.logger.log(`AI_LOG_MAINTENANCE removed=${removed}`);
    return { interrupted, removed };
  }
}
