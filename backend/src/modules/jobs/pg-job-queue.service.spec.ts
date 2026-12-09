import { describe, expect, it, vi } from 'vitest';
import { PgJobQueueService, readWorkerSettings } from './pg-job-queue.service.js';

function makePrisma() {
  return {
    $queryRaw: vi.fn(),
    backgroundJob: {
      create: vi.fn().mockResolvedValue({ id: 5n }),
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
  };
}

const service = (prisma = makePrisma(), env: Record<string, unknown> = { NODE_ENV: 'test' }) =>
  new PgJobQueueService(prisma as never, undefined, { get: (k: string) => env[k] } as never);

describe('readWorkerSettings (NC-A3)', () => {
  it('disables the worker under NODE_ENV=test unless explicitly enabled', () => {
    expect(readWorkerSettings((k) => ({ NODE_ENV: 'test' })[k]).enabled).toBe(false);
    expect(readWorkerSettings((k) => ({ NODE_ENV: 'test', JOB_WORKER_ENABLED: 'true' })[k]).enabled).toBe(true);
    expect(readWorkerSettings((k) => ({ NODE_ENV: 'production' })[k]).enabled).toBe(true);
    expect(readWorkerSettings((k) => ({ JOB_WORKER_ENABLED: false })[k]).enabled).toBe(false);
  });

  it('reads queues, stale threshold and retention with safe defaults', () => {
    const s = readWorkerSettings((k) => ({ JOB_WORKER_QUEUES: 'ai,export', JOB_STALE_AFTER_MS: '5' })[k]);
    expect(s.queues).toEqual(['ai', 'export']);
    expect(s.staleAfterMs).toBe(600_000);
    expect(s.retentionDays).toBe(14);
  });
});

describe('PgJobQueueService.enqueue', () => {
  it('creates a job with BigInt payload values serialised and clamped attempts', async () => {
    const prisma = makePrisma();
    const result = await service(prisma).enqueue({
      queue: 'notify',
      type: 'notify.announcement',
      payload: { announcementId: 9n },
      createdBy: 3n,
      maxAttempts: 99,
    });
    expect(result).toEqual({ id: 5n, created: true });
    expect(prisma.backgroundJob.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ payload: { announcementId: '9' }, maxAttempts: 20, createdBy: 3n, queue: 'notify' }),
      select: { id: true },
    });
  });

  it('uses the transaction client when given (outbox)', async () => {
    const prisma = makePrisma();
    const tx = makePrisma();
    await service(prisma).enqueue({ queue: 'mail', type: 'mail.send', payload: {} }, tx as never);
    expect(tx.backgroundJob.create).toHaveBeenCalled();
    expect(prisma.backgroundJob.create).not.toHaveBeenCalled();
  });

  it('returns the existing job when the dedupe key is taken (ON CONFLICT DO NOTHING)', async () => {
    const prisma = makePrisma();
    prisma.$queryRaw.mockResolvedValueOnce([]);
    prisma.backgroundJob.findUnique.mockResolvedValueOnce({ id: 42n });
    const result = await service(prisma).enqueue({ queue: 'notify', type: 'notify.x', payload: {}, dedupeKey: 'ann:1' });
    expect(result).toEqual({ id: 42n, created: false });
    expect(prisma.backgroundJob.create).not.toHaveBeenCalled();
  });

  it('reports created=true when the dedupe insert wins', async () => {
    const prisma = makePrisma();
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 77n }]);
    expect(await service(prisma).enqueue({ queue: 'notify', type: 'notify.x', payload: {}, dedupeKey: 'k' })).toEqual({
      id: 77n,
      created: true,
    });
  });

  it('rejects unknown queues and duplicate handlers', async () => {
    const s = service();
    await expect(s.enqueue({ queue: 'nope' as never, type: 'x', payload: {} })).rejects.toThrow();
    s.registerHandler('a.b', async () => undefined);
    expect(() => s.registerHandler('a.b', async () => undefined)).toThrow();
  });
});

describe('PgJobQueueService visibility and cancel', () => {
  const row = {
    id: 1n,
    queue: 'ai',
    type: 'ai.x',
    status: 'RUNNING',
    progress: 40,
    result: null,
    lastError: null,
    attempts: 1,
    createdAt: new Date(),
    finishedAt: null,
    createdBy: 10n,
  };

  it('only the creator or an admin can see a job', async () => {
    const prisma = makePrisma();
    prisma.backgroundJob.findUnique.mockResolvedValue(row);
    const s = service(prisma);
    expect(await s.getJob(1n, 10n, false)).toMatchObject({ id: '1', status: 'RUNNING', progress: 40 });
    expect(await s.getJob(1n, 11n, false)).toBeNull();
    expect(await s.getJob(1n, 11n, true)).not.toBeNull();
  });

  it('cancel restricts non-admins to their own jobs and only pending / running ones', async () => {
    const prisma = makePrisma();
    const s = service(prisma);
    await s.cancel(1n, 10n, false);
    expect(prisma.backgroundJob.updateMany).toHaveBeenCalledWith({
      where: { id: 1n, status: { in: ['PENDING', 'RUNNING'] }, createdBy: 10n },
      data: expect.objectContaining({ status: 'CANCELLED' }),
    });
    prisma.backgroundJob.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await s.cancel(1n, 99n, true)).toBe(false);
  });

  it('purges finished jobs older than the retention window', async () => {
    const prisma = makePrisma();
    const now = new Date('2026-11-30T00:00:00Z');
    expect(await service(prisma).deleteFinished(now)).toBe(2);
    const where = prisma.backgroundJob.deleteMany.mock.calls[0][0].where;
    expect(where.status.in).toEqual(['SUCCEEDED', 'FAILED', 'CANCELLED']);
    expect(where.finishedAt.lt.toISOString()).toBe('2026-11-16T00:00:00.000Z');
  });

  it('does not start the worker loop when disabled', () => {
    const prisma = makePrisma();
    service(prisma).onApplicationBootstrap();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
