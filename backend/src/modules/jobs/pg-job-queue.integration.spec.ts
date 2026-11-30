import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../../database/prisma.service.js';
import { PermanentJobError } from '../../common/jobs/job-queue.js';
import { PgJobQueueService } from './pg-job-queue.service.js';

/**
 * Chạy trên DB kiểm thử thật (NC-A3): lấy việc bằng FOR UPDATE SKIP LOCKED, thử lại, dedupe, outbox.
 * Mỗi lần chạy dùng tiền tố loại việc riêng và chỉ lấy việc của tiền tố đó (DB dùng chung với kiểm thử khác).
 */
describe('PgJobQueueService – real database', () => {
  let prisma: PrismaService;
  const prefix = `itest.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
  const env: Record<string, unknown> = { NODE_ENV: 'test', JOB_CONCURRENCY: 'maintenance=3' };
  const newQueue = () => new PgJobQueueService(prisma, undefined, { get: (k: string) => env[k] } as never);

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.backgroundJob.deleteMany({ where: { type: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it('enqueue → runOnce → SUCCEEDED with result and progress', async () => {
    const queue = newQueue();
    const type = `${prefix}.ok`;
    const progress: number[] = [];
    queue.registerHandler<{ n: string }>(type, async (ctx) => {
      await ctx.reportProgress(50);
      progress.push((await prisma.backgroundJob.findUnique({ where: { id: ctx.id } }))!.progress!);
      return { doubled: Number(ctx.payload.n) * 2, big: 1n };
    });
    const { id } = await queue.enqueue({ queue: 'maintenance', type, payload: { n: 21n } });

    expect(await queue.runOnce({ types: [type] })).toBe(1);
    const job = await prisma.backgroundJob.findUniqueOrThrow({ where: { id } });
    expect(job).toMatchObject({ status: 'SUCCEEDED', progress: 100, attempts: 1, lockedBy: null });
    expect(job.result).toEqual({ doubled: 42, big: '1' });
    expect(job.finishedAt).not.toBeNull();
    expect(progress).toEqual([50]);
  });

  it('failure → retry later with backoff → FAILED when attempts run out; safe message only', async () => {
    const queue = newQueue();
    const type = `${prefix}.flaky`;
    queue.registerHandler(type, async () => {
      throw new Error('connect ECONNREFUSED 10.0.0.5:443');
    });
    const { id } = await queue.enqueue({ queue: 'maintenance', type, payload: {}, maxAttempts: 2 });

    await queue.runOnce({ types: [type] });
    let job = await prisma.backgroundJob.findUniqueOrThrow({ where: { id } });
    expect(job.status).toBe('PENDING');
    expect(job.attempts).toBe(1);
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now());
    // chưa tới hạn → không bị lấy lại
    expect(await queue.runOnce({ types: [type] })).toBe(0);

    await prisma.backgroundJob.update({ where: { id }, data: { runAt: new Date(Date.now() - 1000) } });
    await queue.runOnce({ types: [type] });
    job = await prisma.backgroundJob.findUniqueOrThrow({ where: { id } });
    expect(job).toMatchObject({ status: 'FAILED', attempts: 2 });
    expect(job.lastError).toContain('ECONNREFUSED');

    const view = await queue.getJob(id, 1n, true);
    expect(view?.error).toBe('Công việc gặp lỗi khi xử lý. Vui lòng thử lại sau.');
  });

  it('PermanentJobError fails at once with its Vietnamese message', async () => {
    const queue = newQueue();
    const type = `${prefix}.permanent`;
    queue.registerHandler(type, async () => {
      throw new PermanentJobError('Bài tập không còn tồn tại');
    });
    const { id } = await queue.enqueue({ queue: 'maintenance', type, payload: {}, maxAttempts: 5 });
    await queue.runOnce({ types: [type] });
    const view = await queue.getJob(id, 1n, true);
    expect(view).toMatchObject({ status: 'FAILED', attempts: 1, error: 'Bài tập không còn tồn tại' });
  });

  it('two workers never claim the same job (FOR UPDATE SKIP LOCKED)', async () => {
    const type = `${prefix}.parallel`;
    const seen: string[] = [];
    const handler = async (ctx: { id: bigint }) => {
      seen.push(ctx.id.toString());
      await new Promise((r) => setTimeout(r, 150));
    };
    const a = newQueue();
    const b = newQueue();
    a.registerHandler(type, handler);
    b.registerHandler(type, handler);
    for (let i = 0; i < 6; i++) await a.enqueue({ queue: 'maintenance', type, payload: { i } });

    const [na, nb] = await Promise.all([a.runOnce({ types: [type] }), b.runOnce({ types: [type] })]);
    expect(na + nb).toBe(6);
    expect(na).toBeLessThanOrEqual(3);
    expect(nb).toBeLessThanOrEqual(3);
    expect(new Set(seen).size).toBe(6);
    expect(seen).toHaveLength(6);
    expect(await prisma.backgroundJob.count({ where: { type, status: 'SUCCEEDED' } })).toBe(6);
  });

  it('dedupeKey returns the existing job; enqueue inside a rolled-back transaction leaves nothing (outbox)', async () => {
    const queue = newQueue();
    const type = `${prefix}.dedupe`;
    const first = await queue.enqueue({ queue: 'maintenance', type, payload: {}, dedupeKey: `${prefix}:k1` });
    const second = await prisma.$transaction((tx) =>
      queue.enqueue({ queue: 'maintenance', type, payload: {}, dedupeKey: `${prefix}:k1` }, tx),
    );
    expect(first.created).toBe(true);
    expect(second).toEqual({ id: first.id, created: false });

    await expect(
      prisma.$transaction(async (tx) => {
        await queue.enqueue({ queue: 'maintenance', type: `${prefix}.rolledback`, payload: {} }, tx);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await prisma.backgroundJob.count({ where: { type: `${prefix}.rolledback` } })).toBe(0);
  });

  it('cancelled jobs are not picked up; stale RUNNING jobs are recovered', async () => {
    const queue = newQueue();
    const type = `${prefix}.cancel`;
    let ran = 0;
    queue.registerHandler(type, async () => {
      ran++;
    });
    const { id } = await queue.enqueue({ queue: 'maintenance', type, payload: {}, createdBy: null });
    expect(await queue.cancel(id, 1n, true)).toBe(true);
    expect(await queue.runOnce({ types: [type] })).toBe(0);
    expect(ran).toBe(0);
    expect(await queue.cancel(id, 1n, true)).toBe(false);

    const stale = await prisma.backgroundJob.create({
      data: {
        queue: 'maintenance',
        type: `${prefix}.stale`,
        payload: {},
        status: 'RUNNING',
        attempts: 1,
        maxAttempts: 3,
        lockedAt: new Date(Date.now() - 2 * 60 * 60_000),
        lockedBy: 'dead-worker',
      },
    });
    expect(await queue.recoverStale()).toBeGreaterThanOrEqual(1);
    expect(await prisma.backgroundJob.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({
      status: 'PENDING',
      lockedBy: null,
    });
  });
});
