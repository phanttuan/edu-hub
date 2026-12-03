import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { PermanentJobError } from '../../common/jobs/job-queue.js';
import { AiJobRunner, toAiJobError, toJobResult } from './ai-job.helper.js';
import { AiException } from './ai.errors.js';
import { FakeJobQueue } from './testing/fake-job-queue.js';

function setup() {
  const queue = new FakeJobQueue();
  const locks = new RedisLockService();
  const runner = new AiJobRunner(queue, locks, new CacheService());
  return { queue, locks, runner };
}
const lock = (mode: 'join' | 'reject') => ({ key: 'demo:1', mode, busyMessage: 'Đang chạy yêu cầu trước.' });

describe('AiJobRunner (NC-D1)', () => {
  it('queues on "ai" with one attempt and stores the handler result as JSON (BigInt → string)', async () => {
    const s = setup();
    const run = vi.fn().mockResolvedValue({ id: 5n, at: new Date('2026-11-30T00:00:00Z'), nothing: undefined });
    s.runner.register<{ value: string }>('ai.demo', run);
    await expect(s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: { value: 'x' } })).resolves.toEqual({ jobId: '1', joined: false });
    expect(s.queue.jobs[0].input).toEqual({ queue: 'ai', type: 'ai.demo', createdBy: 3n, maxAttempts: 1, payload: { value: 'x' } });
    const [job] = await s.queue.runAll();
    expect(job).toMatchObject({ status: 'SUCCEEDED', result: { id: '5', at: '2026-11-30T00:00:00.000Z' } });
    expect(run.mock.calls[0][0]).toEqual({ value: 'x' });
  });

  it('holds the lock from enqueue until the job finishes, then frees it (also on failure)', async () => {
    const s = setup();
    s.runner.register('ai.demo', async () => { throw new AiException('AI_PROVIDER_UNAVAILABLE'); });
    await s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('reject') });
    // Khóa không lộ ra trong payload handler nhận được
    expect(s.queue.jobs[0].input.payload).toHaveProperty('__aiJobLock');
    await expect(s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('reject') })).rejects.toBeInstanceOf(ConflictException);
    const [job] = await s.queue.runAll();
    expect(job).toMatchObject({ status: 'FAILED', error: 'Dịch vụ AI hiện không khả dụng. Vui lòng thử lại sau.' });
    await expect(s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('reject') })).resolves.toEqual({ jobId: '2', joined: false });
  });

  it('joins the running job for identical requests', async () => {
    const s = setup();
    s.runner.register('ai.demo', async () => ({ ok: true }));
    await s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('join') });
    await expect(s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('join') })).resolves.toEqual({ jobId: '1', joined: true });
    expect(s.queue.jobs).toHaveLength(1);
  });

  it('clears a stale lock left by a job cancelled while pending', async () => {
    const s = setup();
    s.runner.register('ai.demo', async () => ({ ok: true }));
    await s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('reject') });
    await s.queue.cancel(1n);
    await expect(s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('reject') })).resolves.toEqual({ jobId: '2', joined: false });
  });

  it('releases the lock when enqueueing fails and reports a missing queue clearly', async () => {
    const s = setup();
    vi.spyOn(s.queue, 'enqueue').mockRejectedValueOnce(new Error('db down'));
    await expect(s.runner.enqueue({ type: 'ai.demo', userId: 3n, payload: {}, lock: lock('reject') })).rejects.toThrow('db down');
    await expect(s.locks.isHeld('ai-job:demo:1')).resolves.toBe(false);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const orphan = new AiJobRunner();
    orphan.register('ai.demo', async () => null);
    expect(error).toHaveBeenCalled();
    await expect(orphan.enqueue({ type: 'ai.demo', userId: 3n, payload: {} })).rejects.toBeInstanceOf(ServiceUnavailableException);
    error.mockRestore();
  });

  it('turns any error into a safe Vietnamese PermanentJobError', () => {
    expect(toAiJobError(new BadRequestException('Bài học quá ngắn'))).toMatchObject({ message: 'Bài học quá ngắn' });
    expect(toAiJobError(new BadRequestException(['Lỗi đầu tiên', 'Lỗi thứ hai']))).toMatchObject({ message: 'Lỗi đầu tiên' });
    expect(toAiJobError(new AiException('AI_RATE_LIMITED', 30, 'Bạn đã dùng hết 5 lượt AI trong 1 phút.'))).toMatchObject({ message: 'Bạn đã dùng hết 5 lượt AI trong 1 phút.' });
    const internal = toAiJobError(new Error('connection string with password'));
    expect(internal).toBeInstanceOf(PermanentJobError);
    expect(internal.message).toBe('Không thể hoàn tất yêu cầu AI. Vui lòng thử lại sau.');
    expect(toJobResult(undefined)).toBeNull();
  });
});
