import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FINALIZE_ATTEMPT_JOB, QuizAttemptScheduler } from './quiz-attempt.scheduler.js';
import { PrismaService } from '../../database/prisma.service.js';
import { QuizAttemptService } from './quiz-attempt.service.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import type { JobQueue } from '../../common/jobs/job-queue.js';
import { ActivityStatus, AttemptStatus, CourseStatus } from '../../generated/prisma/enums.js';

const NOW = new Date('2026-11-30T10:00:00.000Z');
const quiz = (overrides: Record<string, unknown> = {}) => ({
  status: ActivityStatus.PUBLISHED,
  dueAt: new Date('2026-12-30T00:00:00.000Z'),
  durationMinutes: 30,
  course: { status: CourseStatus.ACTIVE },
  ...overrides,
});
const row = (id: bigint, deadlineAt: Date | null, quizOverrides: Record<string, unknown> = {}) => ({
  id,
  status: AttemptStatus.IN_PROGRESS,
  startedAt: new Date(NOW.getTime() - 60 * 60_000),
  deadlineAt,
  quiz: quiz(quizOverrides),
});

describe('QuizAttemptScheduler (NC-A3 / NC-A4)', () => {
  let prisma: { quizAttempt: { findMany: ReturnType<typeof vi.fn> } };
  let attempts: { finalizeAttemptById: ReturnType<typeof vi.fn> };
  let jobs: {
    enqueue: ReturnType<typeof vi.fn>;
    registerHandler: ReturnType<typeof vi.fn>;
    getJob: ReturnType<typeof vi.fn>;
  };
  let locks: RedisLockService;
  const make = (queue: unknown = jobs) =>
    new QuizAttemptScheduler(
      prisma as unknown as PrismaService,
      attempts as unknown as QuizAttemptService,
      locks,
      (queue ?? undefined) as JobQueue | undefined,
    );

  beforeEach(() => {
    // Chỉ giả giờ hệ thống — vi.waitFor vẫn cần bộ hẹn giờ thật
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    prisma = { quizAttempt: { findMany: vi.fn().mockResolvedValue([]) } };
    attempts = { finalizeAttemptById: vi.fn().mockResolvedValue({ finalized: true }) };
    jobs = {
      enqueue: vi.fn().mockImplementation(async (input: { payload: { attemptId: string } }) => ({
        id: BigInt(input.payload.attemptId) + 1000n,
        created: true,
      })),
      registerHandler: vi.fn(),
      getJob: vi.fn(),
    };
    locks = new RedisLockService();
  });

  it('xếp việc finalize.quiz-attempt cho từng lượt thật sự hết giờ, khóa trùng theo lượt', async () => {
    prisma.quizAttempt.findMany.mockResolvedValue([
      row(1n, new Date(NOW.getTime() - 60_000)), // hết giờ 1 phút
      row(2n, new Date(NOW.getTime() - 1_000)), // còn trong gia hạn kỹ thuật 3 giây → chưa chốt
      row(3n, new Date(NOW.getTime() + 10 * 60_000), { status: ActivityStatus.CLOSED }), // đề đã đóng
    ]);

    await expect(make().finalizeExpiredAttempts()).resolves.toBe(2);

    const where = prisma.quizAttempt.findMany.mock.calls[0][0].where;
    expect(where.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(where.OR).toEqual(expect.arrayContaining([{ quiz: { status: ActivityStatus.CLOSED } }]));
    expect(jobs.enqueue).toHaveBeenCalledTimes(2);
    expect(jobs.enqueue).toHaveBeenCalledWith({
      queue: 'finalize',
      type: FINALIZE_ATTEMPT_JOB,
      payload: { attemptId: '1' },
      dedupeKey: 'finalize-attempt:1',
    });
    expect(jobs.enqueue.mock.calls[1][0].dedupeKey).toBe('finalize-attempt:3');
    // Không chốt tuần tự trong tiến trình khi đã có hàng đợi
    expect(attempts.finalizeAttemptById).not.toHaveBeenCalled();
  });

  it('đăng ký handler chốt lượt idempotent', async () => {
    const scheduler = make();
    scheduler.onModuleInit();
    expect(jobs.registerHandler).toHaveBeenCalledWith(FINALIZE_ATTEMPT_JOB, expect.any(Function));
    const handler = jobs.registerHandler.mock.calls[0][1];
    await expect(handler({ payload: { attemptId: '7' } })).resolves.toEqual({ finalized: true });
    expect(attempts.finalizeAttemptById).toHaveBeenCalledWith(7n);
  });

  it('khóa trùng trả về việc đã kết thúc mà lượt vẫn dở → chốt trực tiếp; việc còn chờ → bỏ qua', async () => {
    prisma.quizAttempt.findMany.mockResolvedValue([row(1n, new Date(0)), row(2n, new Date(0))]);
    jobs.enqueue.mockResolvedValueOnce({ id: 11n, created: false }).mockResolvedValueOnce({ id: 12n, created: false });
    jobs.getJob.mockResolvedValueOnce({ status: 'FAILED' }).mockResolvedValueOnce({ status: 'PENDING' });

    await expect(make().finalizeExpiredAttempts()).resolves.toBe(1);
    expect(attempts.finalizeAttemptById).toHaveBeenCalledTimes(1);
    expect(attempts.finalizeAttemptById).toHaveBeenCalledWith(1n);
  });

  it('một lượt lỗi không chặn các lượt còn lại', async () => {
    prisma.quizAttempt.findMany.mockResolvedValue([row(1n, new Date(0)), row(2n, new Date(0))]);
    jobs.enqueue.mockRejectedValueOnce(new Error('db down'));
    await expect(make().finalizeExpiredAttempts()).resolves.toBe(1);
    expect(jobs.enqueue).toHaveBeenCalledTimes(2);
  });

  it('chỉ một lượt quét chạy cùng lúc (khóa runExclusive): lượt thứ hai bỏ qua', async () => {
    let release!: () => void;
    prisma.quizAttempt.findMany.mockReturnValue(new Promise<unknown[]>((resolve) => (release = () => resolve([]))));
    const scheduler = make();

    const first = scheduler.finalizeExpiredAttempts();
    await vi.waitFor(() => expect(prisma.quizAttempt.findMany).toHaveBeenCalledTimes(1));
    await expect(scheduler.finalizeExpiredAttempts()).resolves.toBe(0);
    expect(prisma.quizAttempt.findMany).toHaveBeenCalledTimes(1);

    release();
    await expect(first).resolves.toBe(0);
  });

  it('chưa có hàng đợi → chốt trực tiếp như trước', async () => {
    prisma.quizAttempt.findMany.mockResolvedValue([row(1n, new Date(0))]);
    await expect(make(null).finalizeExpiredAttempts()).resolves.toBe(1);
    expect(attempts.finalizeAttemptById).toHaveBeenCalledWith(1n);
  });
});
