import { describe, expect, it, vi } from 'vitest';
import { readAiConfig } from '../../config/ai.config.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { AiLogMaintenanceService } from './ai-log-maintenance.service.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';

function setup(env: Record<string, unknown> = {}) {
  const log = { updateMany: vi.fn().mockResolvedValue({ count: 2 }), deleteMany: vi.fn().mockResolvedValue({ count: 7 }) };
  const service = new AiLogMaintenanceService({ aiRequestLog: log } as unknown as PrismaService, readAiConfig({ AI_PROVIDER: 'mock', ...env }));
  return { service, log };
}

describe('AiLogMaintenanceService', () => {
  const now = new Date('2026-11-19T10:00:00.000Z');

  it('marks requests stuck in STARTED past the AI ceiling as INTERRUPTED (CS-71) and removes old logs', async () => {
    const s = setup({ AI_TIMEOUT_MS: 30_000, AI_LOG_RETENTION_DAYS: 30 });
    await expect(s.service.run(now)).resolves.toEqual({ interrupted: 2, removed: 7 });
    expect(s.log.updateMany).toHaveBeenCalledWith({
      where: { status: 'STARTED', createdAt: { lt: new Date(now.getTime() - 90_000 - 60_000) } },
      data: { status: 'INTERRUPTED', errorCode: 'AI_INTERRUPTED', finishedAt: now },
    });
    expect(s.log.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date('2026-10-20T10:00:00.000Z') } } });
  });

  it('sweeps interrupted requests on startup without blocking bootstrap', async () => {
    const s = setup();
    expect(s.service.onApplicationBootstrap()).toBeUndefined();
    await vi.waitFor(() => expect(s.log.updateMany).toHaveBeenCalledTimes(1));
    expect(s.log.updateMany.mock.calls[0][0].data.status).toBe('INTERRUPTED');
  });

  it('runs each scheduled sweep on one instance only (NC-A4)', async () => {
    const log = { updateMany: vi.fn().mockResolvedValue({ count: 0 }), deleteMany: vi.fn().mockResolvedValue({ count: 0 }) };
    const locks = new RedisLockService();
    const runExclusive = vi.spyOn(locks, 'runExclusive');
    const a = new AiLogMaintenanceService({ aiRequestLog: log } as unknown as PrismaService, readAiConfig({ AI_PROVIDER: 'mock' }), locks);
    const b = new AiLogMaintenanceService({ aiRequestLog: log } as unknown as PrismaService, readAiConfig({ AI_PROVIDER: 'mock' }), locks);
    let release!: () => void;
    log.updateMany.mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve({ count: 0 }))));
    const first = a.sweepInterrupted();
    await b.sweepInterrupted();
    release();
    await first;
    expect(log.updateMany).toHaveBeenCalledTimes(1);
    await a.scheduledMaintenance();
    expect(runExclusive.mock.calls.map(([key]) => key)).toEqual(['ai-log:interrupted-sweep', 'ai-log:interrupted-sweep', 'ai-log:maintenance']);
  });

  it('keeps every log when retention is 0 and never throws from the scheduler', async () => {
    const s = setup({ AI_LOG_RETENTION_DAYS: 0 });
    await s.service.run(now);
    expect(s.log.deleteMany).not.toHaveBeenCalled();

    s.log.updateMany.mockRejectedValueOnce(new Error('db down'));
    await expect(s.service.run(now)).resolves.toEqual({ interrupted: 0, removed: 0 });
    await expect(s.service.markInterrupted(now)).resolves.toBe(2);
  });
});
