import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service.js';
import { ActivityStatus, AttemptStatus } from '../../generated/prisma/enums.js';
import { JobQueue } from '../../common/jobs/job-queue.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { QuizAttemptService, SUBMIT_GRACE_MS } from './quiz-attempt.service.js';

export const FINALIZE_ATTEMPT_JOB = 'finalize.quiz-attempt';
/** Số lượt tối đa xếp việc trong một lượt quét — phần còn lại để phút sau */
const SCAN_BATCH = 500;
/** Khóa giữ tối đa 5 phút (lượt quét chỉ đọc và xếp việc, thường xong trong vài giây) */
const SCAN_LOCK_TTL_MS = 5 * 60_000;

/**
 * Tác vụ định kỳ chốt các lượt làm bài đã hết giờ mà học viên bỏ dở (không quay lại trang), để điểm vào sổ ngay
 * cả khi không ai mở trang đề kiểm tra.
 * NC-A3 / NC-A4: mỗi phút MỘT máy chủ (khóa Redis) tìm lượt hết giờ và xếp việc `finalize.quiz-attempt` cho từng
 * lượt (khóa trùng `finalize-attempt:<id>`); việc chạy ở bất kỳ máy chủ nào, có thử lại, dùng đúng luồng nộp bài
 * (chấm + đồng bộ sổ điểm) nên kết quả giống như học viên tự nộp.
 */
@Injectable()
export class QuizAttemptScheduler implements OnModuleInit {
  private readonly logger = new Logger(QuizAttemptScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly attempts: QuizAttemptService,
    private readonly locks: RedisLockService,
    // Chưa nạp module hàng đợi (vd. unit test) → chốt trực tiếp trong tiến trình như trước
    @Optional() private readonly jobs?: JobQueue,
  ) {}

  onModuleInit() {
    this.jobs?.registerHandler<{ attemptId: string }>(FINALIZE_ATTEMPT_JOB, (ctx) =>
      this.attempts.finalizeAttemptById(BigInt(ctx.payload.attemptId)),
    );
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async finalizeExpiredAttempts(): Promise<number> {
    // Máy chủ khác đang quét lượt này → bỏ qua
    return (await this.locks.runExclusive('quiz-attempt:finalize-expired', SCAN_LOCK_TTL_MS, () => this.scan())) ?? 0;
  }

  /** Trả số lượt đã xếp việc (hoặc đã chốt trực tiếp khi không có hàng đợi) */
  private async scan(): Promise<number> {
    const now = Date.now();
    // Qua hạn + gia hạn kỹ thuật (lưu nháp muộn) mới chốt, cùng ngưỡng với finalizeIfExpired
    const threshold = new Date(now - SUBMIT_GRACE_MS);
    const candidates = await this.prisma.quizAttempt.findMany({
      where: {
        status: AttemptStatus.IN_PROGRESS,
        OR: [
          { deadlineAt: { lt: threshold } },
          // Lượt cũ chưa có deadlineAt nhưng đề có thời lượng → tính động bằng isFinalizable
          { deadlineAt: null, quiz: { durationMinutes: { not: null } } },
          { quiz: { dueAt: { lt: threshold } } },
          { quiz: { status: ActivityStatus.CLOSED } },
        ],
      },
      select: {
        id: true,
        status: true,
        startedAt: true,
        deadlineAt: true,
        quiz: { select: { status: true, dueAt: true, durationMinutes: true, course: { select: { status: true } } } },
      },
      orderBy: { id: 'asc' },
      take: SCAN_BATCH,
    });
    // Chỉ xếp việc cho lượt thật sự đến hạn chốt — tránh việc rỗng chiếm mất khóa trùng của lượt
    const due = candidates.filter((a) => QuizAttemptService.isFinalizable(a.quiz, a, now));

    let handled = 0;
    for (const attempt of due) {
      try {
        handled += (await this.dispatch(attempt.id)) ? 1 : 0;
      } catch (error) {
        // Một lượt lỗi không chặn các lượt còn lại; sẽ thử lại ở phút sau
        this.logger.error(
          `Không chốt được lượt làm bài ${attempt.id.toString()}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (handled > 0) {
      this.logger.log(
        this.jobs ? `Đã xếp việc chốt ${handled} lượt làm bài hết giờ` : `Đã tự nộp ${handled} lượt làm bài quá hạn`,
      );
    }
    return handled;
  }

  private async dispatch(attemptId: bigint): Promise<boolean> {
    if (!this.jobs) return (await this.attempts.finalizeAttemptById(attemptId)).finalized;
    const job = await this.jobs.enqueue({
      queue: 'finalize',
      type: FINALIZE_ATTEMPT_JOB,
      payload: { attemptId: attemptId.toString() },
      dedupeKey: `finalize-attempt:${attemptId}`,
    });
    if (job.created) return true;
    // Khóa trùng trả về việc cũ: còn chờ / đang chạy thì thôi; đã kết thúc mà lượt vẫn dở (vd. thất bại hết số lần thử,
    // hoặc chạy lúc lượt vừa được gia hạn) thì chốt trực tiếp — lượt không bao giờ bị treo vì khóa trùng
    const previous = await this.jobs.getJob(job.id, 0n, true);
    if (previous && (previous.status === 'PENDING' || previous.status === 'RUNNING')) return false;
    return (await this.attempts.finalizeAttemptById(attemptId)).finalized;
  }
}
