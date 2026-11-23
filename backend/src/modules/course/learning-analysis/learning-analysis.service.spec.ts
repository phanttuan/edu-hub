import { describe, expect, it, vi } from 'vitest';
import { readAiConfig } from '../../../config/ai.config.js';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { LearningAnalysisService } from './learning-analysis.service.js';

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
