import { describe, it, expect, vi } from 'vitest';
import { NotificationRetentionService } from './notification-retention.service.js';
import type { PrismaService } from '../../database/prisma.service.js';

describe('NotificationRetentionService (CS-37)', () => {
  it('xóa thông báo đã đọc quá 180 ngày và mọi thông báo quá 365 ngày, theo lô', async () => {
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
    expect(where.OR[0]).toEqual({ readAt: { not: null }, createdAt: { lt: new Date('2026-05-31T00:00:00.000Z') } });
    expect(where.OR[1]).toEqual({ createdAt: { lt: new Date('2025-11-27T00:00:00.000Z') } });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [1n, 2n] } } });
  });

  it('lỗi DB không ném ra ngoài', async () => {
    const prisma = { notification: { findMany: vi.fn().mockRejectedValue(new Error('db down')), deleteMany: vi.fn() } };
    const svc = new NotificationRetentionService(prisma as unknown as PrismaService);
    await expect(svc.run()).resolves.toEqual({ removed: 0 });
  });
});
