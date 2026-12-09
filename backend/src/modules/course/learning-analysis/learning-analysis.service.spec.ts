import { describe, expect, it, vi } from 'vitest';
import { readAiConfig } from '../../../config/ai.config.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { BadRequestException } from '@nestjs/common';
import { LearningAnalysisService } from './learning-analysis.service.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { AiException } from '../../ai/ai.errors.js';
import { FakeJobQueue } from '../../ai/testing/fake-job-queue.js';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import { CacheService } from '../../../common/redis/cache.service.js';

function setup() {
  const cache = {
    createMany: vi.fn().mockResolvedValue({ count: 1 }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const db = {
    courseLearningAnalysis: cache,
    course: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
    $transaction: async (fn: (tx: unknown) => unknown) =>
      fn({ courseLearningAnalysis: cache }),
  };
  const generate = vi
    .fn()
    .mockResolvedValue({ data: { summary: 'Lớp đã học.', priorities: [] } });
  const service = new LearningAnalysisService(
    db as unknown as PrismaService,
    { generateStructured: generate } as unknown as AiService,
    readAiConfig({ AI_PROVIDER: 'mock' }),
  );
  const report = {
    health: 'OK',
    fingerprint: 'first',
    members: [],
    findings: [],
    limitedFindings: [],
    snapshot: {
      hasEvidence: true,
      totalStudents: 10,
      participated: 5,
      modules: [],
      priorities: [],
    },
    interpretation: null,
    completedAt: null,
    processing: false,
  };
  return {
    cache,
    generate,
    service,
    report,
    get: vi.spyOn(service, 'get').mockResolvedValue(report),
  };
}

describe('LearningAnalysisService', () => {
  it('uses cached and empty snapshots without acquiring a claim or invoking AI', async () => {
    const { cache, generate, service, report, get } = setup();
    const cached = {
      ...report,
      interpretation: { summary: 'Đã lưu', priorities: [] },
    };
    get.mockResolvedValueOnce(cached);
    expect(await service.interpret(1n, 2n)).toBe(cached);
    get.mockResolvedValueOnce({
      ...report,
      snapshot: { ...report.snapshot, hasEvidence: false },
    });
    expect((await service.interpret(1n, 2n)).snapshot.hasEvidence).toBe(false);
    expect(cache.createMany).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
  });

  it('returns processing when another request acquired the claim', async () => {
    const { cache, generate, service, report, get } = setup();
    cache.updateMany.mockResolvedValueOnce({ count: 0 });
    get
      .mockResolvedValueOnce(report)
      .mockResolvedValueOnce({ ...report, processing: true });
    expect((await service.interpret(1n, 2n)).processing).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });

  it('returns the new snapshot when input changes while AI runs', async () => {
    const { cache, generate, service, report, get } = setup();
    const latest = { ...report, fingerprint: 'next' };
    get.mockResolvedValueOnce(report).mockResolvedValueOnce(latest);
    expect(await service.interpret(1n, 2n)).toBe(latest);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(cache.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          courseId: 1n,
          fingerprint: 'first',
          claimToken: expect.any(String) as string,
        },
      }),
    );
    expect(cache.deleteMany).not.toHaveBeenCalled();
  });

  it('releases the owned claim on provider failure for an explicit retry', async () => {
    const { cache, generate, service } = setup();
    const failure = new Error('AI temporarily unavailable');
    generate.mockRejectedValueOnce(failure);
    await expect(service.interpret(1n, 2n)).rejects.toBe(failure);
    expect(cache.deleteMany).toHaveBeenCalledWith({
      where: {
        courseId: 1n,
        fingerprint: 'first',
        claimToken: expect.any(String) as string,
      },
    });
  });
});

describe('LearningAnalysisService.requestInterpret (NC-D1)', () => {
  function queued() {
    const db = { course: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) } };
    const ai = { preflight: vi.fn().mockResolvedValue(undefined), generateStructured: vi.fn() };
    const queue = new FakeJobQueue();
    const service = new LearningAnalysisService(
      db as unknown as PrismaService,
      ai as unknown as AiService,
      readAiConfig({ AI_PROVIDER: 'mock' }),
      new AiJobRunner(queue, new RedisLockService(), new CacheService()),
    );
    service.onModuleInit();
    return { db, ai, queue, service };
  }

  it('checks the course and AI availability, then queues one job per course and teacher', async () => {
    const s = queued();
    await expect(s.service.requestInterpret(1n, 2n)).resolves.toEqual({ jobId: '1', joined: false });
    expect(s.ai.preflight.mock.calls[0][1]).toEqual({ validateInput: false });
    expect(s.queue.jobs[0].input).toMatchObject({ queue: 'ai', type: 'ai.learning-analysis', maxAttempts: 1, createdBy: 2n, payload: { courseId: '1', userId: '2' } });
    // Bấm lại khi việc còn chạy → cùng một việc
    await expect(s.service.requestInterpret(1n, 2n)).resolves.toEqual({ jobId: '1', joined: true });
    const interpret = vi.spyOn(s.service, 'interpret').mockResolvedValue({ fingerprint: 'f', interpretation: null } as never);
    const [job] = await s.queue.runAll();
    expect(interpret).toHaveBeenCalledWith(1n, 2n, expect.objectContaining({ id: 1n }));
    expect(job).toMatchObject({ status: 'SUCCEEDED', result: { fingerprint: 'f', interpretation: null } });
  });

  it('rejects archived courses and disabled AI before queueing', async () => {
    const s = queued();
    s.db.course.findUnique.mockResolvedValueOnce({ status: 'ARCHIVED' });
    await expect(s.service.requestInterpret(1n, 2n)).rejects.toBeInstanceOf(BadRequestException);
    s.ai.preflight.mockRejectedValueOnce(new AiException('AI_DISABLED'));
    await expect(s.service.requestInterpret(1n, 2n)).rejects.toMatchObject({ code: 'AI_DISABLED' });
    expect(s.queue.jobs).toHaveLength(0);
  });
});
