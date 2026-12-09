import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { AuthService } from './auth.service.js';

/**
 * Bản ghi OTP dùng chung giữa các mock Prisma → mô phỏng được nhiều request verify chạy song song
 * (updateMany kiểm tra điều kiện và ghi trong cùng một bước, giống một câu UPDATE ... WHERE của Postgres).
 */
function createOtpDb(initial: Record<string, any>) {
  const row = { ...initial };
  const matches = (where: Record<string, any>) =>
    Object.entries(where).every(([key, cond]) => {
      if (key === 'id') return row.id === cond;
      if (cond === null) return row[key] === null;
      if (cond && typeof cond === 'object' && 'lt' in cond) return row[key] < cond.lt;
      if (cond && typeof cond === 'object' && 'lte' in cond) return row[key] !== null && row[key] <= cond.lte;
      return row[key] === cond;
    });
  const db = {
    otp: {
      findFirst: vi.fn(async () => ({ ...row })),
      findUnique: vi.fn(async () => ({ attempts: row.attempts })),
      updateMany: vi.fn(async ({ where, data }: any) => {
        if (!matches(where)) return { count: 0 };
        for (const [key, value] of Object.entries(data)) {
          row[key] = value && typeof value === 'object' && 'increment' in value
            ? row[key] + (value as any).increment
            : value;
        }
        return { count: 1 };
      }),
    },
  };
  return { db, row };
}

describe('AuthService.verifyOtp — giới hạn số lần nhập sai', () => {
  let res: any;

  beforeEach(() => {
    res = { cookie: vi.fn(), clearCookie: vi.fn() };
  });
  afterEach(() => vi.restoreAllMocks());

  const baseRow = () => ({
    id: 7n,
    email: 'a@test.local',
    otpHash: 'hash',
    payload: '{}',
    attempts: 0,
    maxAttempts: 5,
    blockedUntil: null,
    consumedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
  });

  const makeService = (db: any) =>
    new AuthService(db, {} as any, { get: () => undefined } as any, {} as any);

  it('10 lần đoán song song chỉ được so mã tối đa 5 lần rồi bị khóa', async () => {
    const { db, row } = createOtpDb(baseRow());
    // bcrypt chậm: nhường event loop để mọi request đã giữ chỗ trước khi có kết quả so mã
    const compare = vi
      .spyOn(bcrypt, 'compare')
      .mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 5));
        return false;
      });
    const service = makeService(db);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.verifyOtp({ email: 'a@test.local', otp: '000000' } as any, res)),
    );

    expect(compare).toHaveBeenCalledTimes(5);
    expect(row.attempts).toBe(5);
    expect(row.blockedUntil).toBeInstanceOf(Date);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    const errors = results.map((r) => (r as PromiseRejectedResult).reason);
    expect(errors.filter((e) => e instanceof ForbiddenException).length).toBeGreaterThanOrEqual(5);
  });

  it('nhập sai một lần → còn 4 lượt', async () => {
    const { db, row } = createOtpDb(baseRow());
    vi.spyOn(bcrypt, 'compare').mockImplementation(async () => false);

    await expect(
      makeService(db).verifyOtp({ email: 'a@test.local', otp: '000000' } as any, res),
    ).rejects.toThrow(new UnauthorizedException('Mã xác thực OTP không chính xác. Bạn còn 4 lần thử.'));
    expect(row.attempts).toBe(1);
    expect(row.blockedUntil).toBeNull();
  });

  it('hết thời gian khóa → được cấp lại lượt thử', async () => {
    const { db, row } = createOtpDb({ ...baseRow(), attempts: 5, blockedUntil: new Date(Date.now() - 1000) });
    vi.spyOn(bcrypt, 'compare').mockImplementation(async () => false);

    await expect(
      makeService(db).verifyOtp({ email: 'a@test.local', otp: '000000' } as any, res),
    ).rejects.toThrow(UnauthorizedException);
    expect(row.attempts).toBe(1);
    expect(row.blockedUntil).toBeNull();
  });
});
