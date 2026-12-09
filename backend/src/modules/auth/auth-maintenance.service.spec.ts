import { describe, it, expect, vi } from 'vitest';
import { AuthMaintenanceService } from './auth-maintenance.service.js';
import type { PrismaService } from '../../database/prisma.service.js';
import type { RedisLockService } from '../../common/redis/redis-lock.service.js';

function makePrisma() {
  return {
    refreshToken: {
      findMany: vi.fn().mockResolvedValueOnce([{ id: 1n }, { id: 2n }]).mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    otp: {
      findMany: vi.fn().mockResolvedValueOnce([{ id: 7n }]).mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

describe('AuthMaintenanceService (NC-A5)', () => {
  const now = new Date('2026-11-30T12:00:00.000Z');

  it('xóa theo lô token làm mới hết hạn (kể cả đã thu hồi) và OTP hết hạn quá 1 ngày, không còn bị khóa', async () => {
    const prisma = makePrisma();
    const locks = { runExclusive: vi.fn((_k: string, _t: number, fn: () => Promise<unknown>) => fn()) };
    const svc = new AuthMaintenanceService(prisma as unknown as PrismaService, locks as unknown as RedisLockService);

    await expect(svc.run(now)).resolves.toEqual({ refreshTokens: 2, otps: 1 });
    expect(locks.runExclusive).toHaveBeenCalledWith('auth-maintenance', expect.any(Number), expect.any(Function));
    expect(prisma.refreshToken.findMany.mock.calls[0][0]).toMatchObject({ where: { expiresAt: { lt: now } }, take: 5_000 });
    expect(prisma.refreshToken.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [1n, 2n] } } });
    expect(prisma.otp.findMany.mock.calls[0][0].where).toEqual({
      expiresAt: { lt: new Date('2026-11-29T12:00:00.000Z') },
      OR: [{ blockedUntil: null }, { blockedUntil: { lt: now } }],
    });
    expect(prisma.otp.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [7n] } } });
  });

  it('máy chủ khác đang giữ khóa → bỏ qua lượt', async () => {
    const prisma = makePrisma();
    const locks = { runExclusive: vi.fn().mockResolvedValue(undefined) };
    const svc = new AuthMaintenanceService(prisma as unknown as PrismaService, locks as unknown as RedisLockService);
    await expect(svc.run(now)).resolves.toEqual({ refreshTokens: 0, otps: 0 });
    expect(prisma.refreshToken.findMany).not.toHaveBeenCalled();
  });

  it('lỗi một bảng không chặn bảng còn lại', async () => {
    const prisma = makePrisma();
    prisma.refreshToken.findMany = vi.fn().mockRejectedValue(new Error('db down'));
    const svc = new AuthMaintenanceService(prisma as unknown as PrismaService, {} as RedisLockService);
    await expect(svc.cleanup(now)).resolves.toEqual({ refreshTokens: 0, otps: 1 });
  });
});
