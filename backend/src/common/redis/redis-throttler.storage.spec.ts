import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

afterEach(() => { vi.useRealTimers(); });

describe('RedisThrottlerStorage', () => {
  it('reuses fixed-window counting with no Redis and without extending the AI window', async () => {
    vi.useFakeTimers();
    const storage = new RedisThrottlerStorage(null, 'test:');
    expect((await storage.increment('ai:user:1', 1000, 1, 0, 'ai')).totalHits).toBe(1);
    vi.advanceTimersByTime(900);
    expect(await storage.increment('ai:user:1', 1000, 1, 0, 'ai')).toMatchObject({ totalHits: 2, isBlocked: false, timeToExpire: 1 });
    vi.advanceTimersByTime(100);
    expect((await storage.increment('ai:user:1', 1000, 1, 0, 'ai')).totalHits).toBe(1);
  });

  it('retains the existing non-AI blocking behavior', async () => {
    vi.useFakeTimers();
    const storage = new RedisThrottlerStorage(null, 'test:');
    await storage.increment('route', 1000, 1, 500, 'default');
    expect((await storage.increment('route', 1000, 1, 500, 'default')).isBlocked).toBe(true);
    vi.advanceTimersByTime(200);
    expect((await storage.increment('route', 1000, 1, 500, 'default')).timeToBlockExpire).toBe(1);
    vi.advanceTimersByTime(801);
    expect(await storage.increment('route', 1000, 1, 500, 'default')).toMatchObject({ totalHits: 1, isBlocked: false });
  });

  it('uses an isolated Redis namespace and passes the whole count operation to eval', async () => {
    const evalFn = vi.fn().mockResolvedValue([6, 1200, -2]);
    const storage = new RedisThrottlerStorage({ status: 'ready', eval: evalFn } as unknown as Redis, 'test:');
    expect(await storage.increment('ai:user:1', 60000, 5, 0, 'ai')).toMatchObject({ totalHits: 6, timeToExpire: 2, isBlocked: false });
    expect(evalFn).toHaveBeenCalledWith(expect.any(String), 2, 'test:throttle:ai:ai:user:1', 'test:throttle:ai:ai:user:1:block', '60000', '5', '0');
  });
});
