import { describe, it, expect, vi } from 'vitest';
import { NotificationRetentionService } from './notification-retention.service.js';
import type { PrismaService } from '../../database/prisma.service.js';

describe('NotificationRetentionService (CS-37)', () => {
  it('xóa thông báo đã đọc quá 90 ngày và mọi thông báo quá 365 ngày, theo lô', async () => {
    const prisma = {
      notification: {
        findMany: vi.fn().mockResolvedValueOnce([{ id: 1n }, { id: 2n }]).mockResolvedValue([]),
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const svc = new NotificationRetentionService(prisma as unknown as PrismaService);
    const now = new Date('2026-11-27T00:00:00.000Z');

    await expect(svc.run(now)).resolves.toEqual({ removed: 2 });

    const where = prisma.notification.findMany.mock.calls[0][0].where;
    expect(where.OR[0]).toEqual({ readAt: { not: null }, createdAt: { lt: new Date('2026-08-29T00:00:00.000Z') } });
    expect(where.OR[1]).toEqual({ createdAt: { lt: new Date('2025-11-27T00:00:00.000Z') } });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [1n, 2n] } } });
  });

  it('lỗi DB không ném ra ngoài', async () => {
    const prisma = { notification: { findMany: vi.fn().mockRejectedValue(new Error('db down')), deleteMany: vi.fn() } };
    const svc = new NotificationRetentionService(prisma as unknown as PrismaService);
    await expect(svc.run()).resolves.toEqual({ removed: 0 });
  });
});

describe('NotificationRetentionService — chạy định kỳ (NC-A4, NC-A5)', () => {
  it('chỉ chạy trong khóa độc quyền; máy chủ khác đang giữ khóa thì bỏ qua lượt', async () => {
    const prisma = { notification: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() } };
    const locks = { runExclusive: vi.fn().mockResolvedValue(undefined) };
    const svc = new NotificationRetentionService(prisma as unknown as PrismaService, locks as never);
    await svc.scheduled();
    expect(locks.runExclusive).toHaveBeenCalledWith('notification-retention', expect.any(Number), expect.any(Function));
    expect(prisma.notification.findMany).not.toHaveBeenCalled();

    locks.runExclusive.mockImplementation((_k: string, _t: number, fn: () => Promise<unknown>) => fn());
    await svc.scheduled();
    expect(prisma.notification.findMany).toHaveBeenCalledOnce();
  });

  it('xóa theo lô 5.000 dòng cho tới khi hết', async () => {
    const full = Array.from({ length: 5_000 }, (_, i) => ({ id: BigInt(i + 1) }));
    const prisma = {
      notification: {
        findMany: vi.fn().mockResolvedValueOnce(full).mockResolvedValueOnce([{ id: 9_999n }]),
        deleteMany: vi.fn().mockResolvedValueOnce({ count: 5_000 }).mockResolvedValueOnce({ count: 1 }),
      },
    };
    const svc = new NotificationRetentionService(prisma as unknown as PrismaService);
    await expect(svc.run(new Date('2026-11-27T00:00:00.000Z'))).resolves.toEqual({ removed: 5_001 });
    expect(prisma.notification.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.notification.findMany.mock.calls[0][0].take).toBe(5_000);
  });
});
