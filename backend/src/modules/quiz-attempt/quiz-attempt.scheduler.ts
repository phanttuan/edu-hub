import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service.js';
import { ActivityStatus, AttemptStatus } from '../../generated/prisma/enums.js';
import { QuizAttemptService, SUBMIT_GRACE_MS } from './quiz-attempt.service.js';

/**
 * Job định kỳ chốt các lượt làm bài đã quá hạn mà sinh viên bỏ dở (không quay lại trang),
 * để điểm vào sổ ngay cả khi không ai mở trang đề kiểm tra. Dùng lại đúng luồng nộp bài
 * (`finalizeOpenAttempts` → chấm + đồng bộ sổ điểm) nên kết quả giống như sinh viên tự nộp.
 */
@Injectable()
export class QuizAttemptScheduler {
  private readonly logger = new Logger(QuizAttemptScheduler.name);
  /** Chặn hai lần chạy chồng nhau khi một lượt quét kéo dài hơn một phút */
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: QuizAttemptService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async finalizeExpiredAttempts(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      // Qua hạn + gia hạn kỹ thuật (lưu nháp muộn) mới chốt, cùng ngưỡng với finalizeIfExpired
      const threshold = new Date(Date.now() - SUBMIT_GRACE_MS);
      const rows = await this.prisma.quizAttempt.findMany({
        where: {
          status: AttemptStatus.IN_PROGRESS,
          OR: [
            { deadlineAt: { lt: threshold } },
            // Lượt cũ chưa có deadlineAt nhưng đề có thời lượng → để finalizeIfExpired tính động
            { deadlineAt: null, quiz: { durationMinutes: { not: null } } },
            { quiz: { dueAt: { lt: threshold } } },
            { quiz: { status: ActivityStatus.CLOSED } },
          ],
        },
        select: { quizId: true },
        distinct: ['quizId'],
      });

      let finalized = 0;
      for (const { quizId } of rows) {
        try {
          finalized += await this.attempts.finalizeOpenAttempts(quizId);
        } catch (error) {
          // Một đề lỗi không chặn các đề còn lại; lượt sẽ được thử lại ở phút sau
          this.logger.error(`Không chốt được lượt làm bài của đề ${quizId.toString()}`, error instanceof Error ? error.stack : String(error));
        }
      }
      if (finalized > 0) {
        this.logger.log(`Đã tự nộp ${finalized} lượt làm bài quá hạn (${rows.length} đề)`);
      }
      return finalized;
    } finally {
      this.running = false;
    }
  }
}
