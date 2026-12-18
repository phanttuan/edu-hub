import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { LearningFollowUpService } from './learning-follow-up.service.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { FakeJobQueue } from '../../ai/testing/fake-job-queue.js';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import { CacheService } from '../../../common/redis/cache.service.js';

function setup(status = 'ACTIVE') {
  const db = {
    course: { findUnique: vi.fn().mockResolvedValue({ status }) },
    learningFollowUp: { findFirst: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    quiz: { findFirst: vi.fn() },
    quizAttempt: { count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn(),
  };
  const ai = {
    generateStructured: vi.fn(),
  };
  return { db, ai, service: new LearningFollowUpService(db as unknown as PrismaService, ai as unknown as AiService) };
}

describe('LearningFollowUpService', () => {
  it('retries a skill approval that collided with a concurrent one, then reports a conflict', async () => {
    const serialization = () => new Prisma.PrismaClientKnownRequestError('Serialization failure', { code: 'P2034', clientVersion: '7.10.0' });
    const s = setup();
    s.db.$transaction.mockRejectedValueOnce(serialization()).mockResolvedValueOnce(undefined);
    await expect(s.service.approveSkill(2n, 5n, 'Mảng')).resolves.toBeUndefined();
    expect(s.db.$transaction).toHaveBeenCalledTimes(2);

    const busy = setup();
    busy.db.$transaction.mockRejectedValue(serialization());
    await expect(busy.service.approveSkill(2n, 5n, 'Mảng')).rejects.toBeInstanceOf(ConflictException);
    expect(busy.db.$transaction).toHaveBeenCalledTimes(3);

    // Lỗi khác không bị nuốt hay thử lại
    const broken = setup();
    broken.db.$transaction.mockRejectedValue(new Error('boom'));
    await expect(broken.service.approveSkill(2n, 5n, 'Mảng')).rejects.toThrow('boom');
    expect(broken.db.$transaction).toHaveBeenCalledTimes(1);
  });

  describe('gắn đề kiểm tra lại (đóng băng sau khi đã có kết quả)', () => {
    const createdAt = new Date('2026-12-01T00:00:00Z');
    const group = (quizId: bigint | null) => ({
      id: 1n,
      courseId: 2n,
      quizId,
      createdAt,
      members: [{ id: '20', value: 0 }, { id: '21', value: 0 }],
      criterion: { kind: 'submission', threshold: 1, moduleId: '4', evidenceIds: [] },
    });
    const eligibleQuiz = {
      scoringEnabled: true,
      openAt: new Date('2026-12-02T00:00:00Z'),
      moduleId: 4n,
      quizQuestions: [],
    };

    it('gắn đề lần đầu: không cần kiểm tra kết quả, cập nhật có điều kiện theo đề cũ', async () => {
      const s = setup();
      s.db.learningFollowUp.findFirst.mockResolvedValue(group(null));
      s.db.quiz.findFirst.mockResolvedValue(eligibleQuiz);

      await s.service.link(2n, 1n, '8');

      expect(s.db.quizAttempt.count).not.toHaveBeenCalled();
      expect(s.db.learningFollowUp.updateMany).toHaveBeenCalledWith({
        where: { id: 1n, courseId: 2n, quizId: null },
        data: { quizId: 8n },
      });
    });

    it('đổi đề khi chưa học viên nào nộp đề cũ thì được', async () => {
      const s = setup();
      s.db.learningFollowUp.findFirst.mockResolvedValue(group(7n));
      s.db.quiz.findFirst.mockResolvedValue(eligibleQuiz);

      await s.service.link(2n, 1n, '8');

      expect(s.db.quizAttempt.count).toHaveBeenCalledWith({
        where: {
          quizId: 7n,
          studentId: { in: [20n, 21n] },
          submittedAt: { gte: createdAt },
          status: { in: ['SUBMITTED', 'GRADED'] },
        },
      });
      expect(s.db.learningFollowUp.updateMany).toHaveBeenCalledWith({
        where: { id: 1n, courseId: 2n, quizId: 7n },
        data: { quizId: 8n },
      });
    });

    it('đã có học viên nộp đề đo lại → 409, giữ nguyên đề cũ', async () => {
      const s = setup();
      s.db.learningFollowUp.findFirst.mockResolvedValue(group(7n));
      s.db.quiz.findFirst.mockResolvedValue(eligibleQuiz);
      s.db.quizAttempt.count.mockResolvedValue(1);

      await expect(s.service.link(2n, 1n, '8')).rejects.toBeInstanceOf(ConflictException);
      expect(s.db.learningFollowUp.updateMany).not.toHaveBeenCalled();
    });

    it('chọn lại đúng đề đang gắn là thao tác không đổi', async () => {
      const s = setup();
      s.db.learningFollowUp.findFirst.mockResolvedValue(group(8n));
      s.db.quiz.findFirst.mockResolvedValue(eligibleQuiz);
      s.db.quizAttempt.count.mockResolvedValue(3);

      await expect(s.service.link(2n, 1n, '8')).resolves.toBeUndefined();
      expect(s.db.learningFollowUp.updateMany).not.toHaveBeenCalled();
    });

    it('hai yêu cầu đổi đề đồng thời: yêu cầu thua nhận 409', async () => {
      const s = setup();
      s.db.learningFollowUp.findFirst.mockResolvedValue(group(null));
      s.db.quiz.findFirst.mockResolvedValue(eligibleQuiz);
      s.db.learningFollowUp.updateMany.mockResolvedValue({ count: 0 });

      await expect(s.service.link(2n, 1n, '8')).rejects.toBeInstanceOf(ConflictException);
    });
  });

  it('blocks skill labels and quiz links in an archived course', async () => {
    const s = setup('ARCHIVED');
    await expect(s.service.suggestSkill(2n, 1n, 5n)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.approveSkill(2n, 5n, 'Mảng')).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.service.link(2n, 1n, '3')).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
    expect(s.db.$transaction).not.toHaveBeenCalled();
  });
});

describe('LearningFollowUpService.requestSuggestSkill (NC-D1)', () => {
  it('validates the question and AI input before queueing; the job returns { name }', async () => {
    const s = setup();
    Object.assign(s.db, {
      quizQuestion: { findFirst: vi.fn().mockResolvedValue({ quizId: 3n, quiz: { status: 'DRAFT' }, questionSnapshot: { content: 'Câu hỏi về mảng', choices: [] } }) },
      learningSkill: { findMany: vi.fn().mockResolvedValue([{ name: 'Mảng' }]) },
    });
    Object.assign(s.ai, { preflight: vi.fn().mockResolvedValue(undefined) });
    s.ai.generateStructured.mockResolvedValue({ data: { name: 'Duyệt mảng' }, requestId: '9' });
    const queue = new FakeJobQueue();
    const service = new LearningFollowUpService(
      s.db as unknown as PrismaService,
      s.ai as unknown as AiService,
      new AiJobRunner(queue, new RedisLockService(), new CacheService()),
    );
    service.onModuleInit();
    await expect(service.requestSuggestSkill(2n, 1n, 5n)).resolves.toEqual({ jobId: '1', joined: false });
    const preflight = (s.ai as unknown as { preflight: ReturnType<typeof vi.fn> }).preflight;
    expect(preflight.mock.calls[0][0]).toMatchObject({ userId: 1n, input: { content: 'Câu hỏi về mảng', catalog: ['Mảng'] } });
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
    const [job] = await queue.runAll();
    expect(job).toMatchObject({ status: 'SUCCEEDED', result: { name: 'Duyệt mảng' } });

    // Câu hỏi không thuộc đề nháp → 409 ngay, không xếp hàng
    (s.db as unknown as { quizQuestion: { findFirst: ReturnType<typeof vi.fn> } }).quizQuestion.findFirst.mockResolvedValueOnce({ quizId: 3n, quiz: { status: 'PUBLISHED' }, questionSnapshot: {} });
    await expect(service.requestSuggestSkill(2n, 1n, 5n)).rejects.toBeInstanceOf(ConflictException);
    expect(queue.jobs).toHaveLength(1);
  });
});
