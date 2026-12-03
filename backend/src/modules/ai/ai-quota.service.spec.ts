import { describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { readAiConfig } from '../../config/ai.config.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { AiQuotaService, formatReset, vietnamDay } from './ai-quota.service.js';

function setup(role: string | null = 'TEACHER', env: Record<string, unknown> = {}, redis: Redis | null = null) {
  const findUnique = vi.fn().mockResolvedValue(role ? { role } : null);
  const service = new AiQuotaService(
    readAiConfig({ AI_PROVIDER: 'mock', ...env }),
    { user: { findUnique } } as unknown as PrismaService,
    redis,
  );
  return { service, findUnique };
}

describe('AiQuotaService (NC-D4)', () => {
  it('uses the Vietnam calendar day and resets at local midnight', () => {
    // 17:30 UTC = 00:30 ngày hôm sau ở Việt Nam
    expect(vietnamDay(new Date('2026-11-30T17:30:00Z'))).toEqual({ day: '2026-12-01', resetsAt: new Date('2026-12-01T17:00:00Z') });
    expect(vietnamDay(new Date('2026-11-30T16:59:59Z'))).toEqual({ day: '2026-11-30', resetsAt: new Date('2026-11-30T17:00:00Z') });
    expect(formatReset(new Date('2026-12-01T17:00:00Z'))).toBe('00:00 ngày 02/12/2026 (giờ Việt Nam)');
  });

  it('counts per user per day by role and refuses once the limit is reached (memory fallback)', async () => {
    const s = setup('TEACHER', { AI_DAILY_QUOTA_TEACHER: 2 });
    const now = new Date('2026-11-30T03:00:00Z');
    await expect(s.service.consume(1n, now)).resolves.toMatchObject({ allowed: true, used: 1, limit: 2 });
    await expect(s.service.consume(1n, now)).resolves.toMatchObject({ allowed: true, used: 2 });
    await expect(s.service.consume(1n, now)).resolves.toMatchObject({ allowed: false, used: 2 });
    await expect(s.service.status(1n, undefined, now)).resolves.toEqual({
      limit: 2, used: 2, remaining: 0, resetsAt: '2026-11-30T17:00:00.000Z',
    });
    // Người khác và ngày hôm sau có bộ đếm riêng
    await expect(s.service.consume(2n, now)).resolves.toMatchObject({ allowed: true, used: 1 });
    await expect(s.service.consume(1n, new Date('2026-11-30T17:00:01Z'))).resolves.toMatchObject({ allowed: true, used: 1 });
    // Trả lại lượt khi yêu cầu bị dừng trước khi tới nhà cung cấp
    await s.service.refund(1n, now);
    await expect(s.service.status(1n, 'TEACHER', now)).resolves.toMatchObject({ used: 1, remaining: 1 });
    // Vai trò được nhớ tạm, không đọc DB mỗi lượt
    expect(s.findUnique).toHaveBeenCalledTimes(2);
  });

  it('leaves admins unlimited by default (limit/remaining null)', async () => {
    const s = setup('ADMIN');
    for (let i = 0; i < 5; i++) await expect(s.service.consume(1n)).resolves.toMatchObject({ allowed: true, limit: 0 });
    await expect(s.service.status(1n)).resolves.toMatchObject({ limit: null, remaining: null, used: 5 });
    await expect(setup('TEACHER').service.status(1n)).resolves.toMatchObject({ limit: 100, remaining: 100 });
  });

  it('counts atomically in Redis with expiry at Vietnam midnight', async () => {
    const redis = { status: 'ready', eval: vi.fn().mockResolvedValue([0, 100]), get: vi.fn().mockResolvedValue('100') };
    const s = setup('TEACHER', {}, redis as unknown as Redis);
    const now = new Date('2026-11-30T03:00:00Z');
    await expect(s.service.consume(7n, now)).resolves.toMatchObject({ allowed: false, used: 100, limit: 100 });
    const [script, keys, key, resetAt, limit] = redis.eval.mock.calls[0];
    expect(script).toContain('PEXPIREAT');
    expect([keys, key, resetAt, limit]).toEqual([1, 'eduhub:ai:daily:2026-11-30:7', String(Date.parse('2026-11-30T17:00:00Z')), '100']);
    await expect(s.service.status(7n, 'TEACHER', now)).resolves.toMatchObject({ used: 100, remaining: 0 });
    // Redis lỗi → vẫn đếm trong bộ nhớ thay vì chặn người dùng
    redis.eval.mockRejectedValueOnce(new Error('down'));
    await expect(s.service.consume(7n, now)).resolves.toMatchObject({ allowed: true, used: 1 });
  });

  it('validates the daily quota variables', () => {
    expect(() => readAiConfig({ AI_DAILY_QUOTA_TEACHER: '-1' })).toThrow('AI_DAILY_QUOTA_TEACHER');
    expect(() => readAiConfig({ AI_DAILY_QUOTA_ADMIN: 'abc' })).toThrow('AI_DAILY_QUOTA_ADMIN');
    expect(readAiConfig({ AI_DAILY_QUOTA_TEACHER: '0' }).dailyQuota).toEqual({ TEACHER: 0, ADMIN: 0 });
  });
});
