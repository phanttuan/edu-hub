import { describe, it, expect, beforeEach, vi } from 'vitest';
import { QuizAttemptScheduler } from './quiz-attempt.scheduler.js';
import { PrismaService } from '../../database/prisma.service.js';
import { QuizAttemptService } from './quiz-attempt.service.js';
import { ActivityStatus, AttemptStatus } from '../../generated/prisma/enums.js';

describe('QuizAttemptScheduler', () => {
  let scheduler: QuizAttemptScheduler;
  let prisma: { quizAttempt: { findMany: ReturnType<typeof vi.fn> } };
  let attempts: { finalizeOpenAttempts: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    prisma = { quizAttempt: { findMany: vi.fn() } };
    attempts = { finalizeOpenAttempts: vi.fn() };
    scheduler = new QuizAttemptScheduler(
      prisma as unknown as PrismaService,
      attempts as unknown as QuizAttemptService,
    );
  });

  it('chỉ quét lượt IN_PROGRESS đã quá hạn / đề quá hạn / đề đã đóng, mỗi đề gọi finalizeOpenAttempts một lần', async () => {
    prisma.quizAttempt.findMany.mockResolvedValue([{ quizId: 1n }, { quizId: 2n }]);
    attempts.finalizeOpenAttempts.mockResolvedValueOnce(2).mockResolvedValueOnce(1);

    const finalized = await scheduler.finalizeExpiredAttempts();

    expect(finalized).toBe(3);
    const where = prisma.quizAttempt.findMany.mock.calls[0][0].where;
    expect(where.status).toBe(AttemptStatus.IN_PROGRESS);
    expect(where.OR).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ deadlineAt: { lt: expect.any(Date) } }),
        { quiz: { status: ActivityStatus.CLOSED } },
      ]),
    );
    expect(prisma.quizAttempt.findMany).toHaveBeenCalledWith(expect.objectContaining({ distinct: ['quizId'] }));
    expect(attempts.finalizeOpenAttempts).toHaveBeenCalledTimes(2);
    expect(attempts.finalizeOpenAttempts).toHaveBeenNthCalledWith(1, 1n);
    expect(attempts.finalizeOpenAttempts).toHaveBeenNthCalledWith(2, 2n);
  });

  it('một đề lỗi không chặn các đề còn lại', async () => {
    prisma.quizAttempt.findMany.mockResolvedValue([{ quizId: 1n }, { quizId: 2n }]);
    attempts.finalizeOpenAttempts.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce(1);

    await expect(scheduler.finalizeExpiredAttempts()).resolves.toBe(1);
    expect(attempts.finalizeOpenAttempts).toHaveBeenCalledTimes(2);
  });

  it('không chạy chồng khi lượt quét trước chưa xong', async () => {
    let release!: () => void;
    prisma.quizAttempt.findMany.mockReturnValue(new Promise<unknown[]>((resolve) => (release = () => resolve([]))));

    const first = scheduler.finalizeExpiredAttempts();
    const second = await scheduler.finalizeExpiredAttempts();
    expect(second).toBe(0);
    expect(prisma.quizAttempt.findMany).toHaveBeenCalledTimes(1);

    release();
    await expect(first).resolves.toBe(0);
  });
});
