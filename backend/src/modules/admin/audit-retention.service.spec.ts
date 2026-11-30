import { describe, it, expect, vi } from 'vitest';
import { AuditRetentionService } from './audit-retention.service.js';
import type { PrismaService } from '../../database/prisma.service.js';

const config = (value?: string) => ({ get: vi.fn().mockReturnValue(value) }) as never;

function makePrisma(ids: bigint[] = [1n, 2n]) {
  return {
    auditLog: {
      findMany: vi.fn().mockResolvedValueOnce(ids.map((id) => ({ id }))).mockResolvedValue([]),
      deleteMany: vi.fn().mockResolvedValue({ count: ids.length }),
    },
  };
}

describe('AuditRetentionService (NC-A5)', () => {
  const now = new Date('2026-11-30T00:00:00.000Z');

  it('mặc định giữ 365 ngày; xóa theo lô bản ghi cũ hơn mốc', async () => {
    const prisma = makePrisma();
    const svc = new AuditRetentionService(prisma as unknown as PrismaService, config(undefined));
    await expect(svc.run(now)).resolves.toEqual({ removed: 2 });
    const args = prisma.auditLog.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ occurredAt: { lt: new Date('2025-11-30T00:00:00.000Z') } });
    expect(args.take).toBe(5_000);
    expect(prisma.auditLog.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [1n, 2n] } } });
  });

  it('AUDIT_LOG_RETENTION_DAYS=0 → giữ mãi, không xóa gì', async () => {
    const prisma = makePrisma();
    const svc = new AuditRetentionService(prisma as unknown as PrismaService, config('0'));
    await expect(svc.run(now)).resolves.toEqual({ removed: 0 });
    expect(prisma.auditLog.findMany).not.toHaveBeenCalled();
  });

  it('giá trị tùy chỉnh / không hợp lệ', async () => {
    expect(new AuditRetentionService({} as PrismaService, config('30')).retentionDays).toBe(30);
    expect(new AuditRetentionService({} as PrismaService, config('-5')).retentionDays).toBe(365);
    expect(new AuditRetentionService({} as PrismaService, config('abc')).retentionDays).toBe(365);
  });

  it('chạy định kỳ trong khóa độc quyền (NC-A4); lỗi DB không ném ra ngoài', async () => {
    const prisma = { auditLog: { findMany: vi.fn().mockRejectedValue(new Error('db down')), deleteMany: vi.fn() } };
    const locks = { runExclusive: vi.fn((_k: string, _t: number, fn: () => Promise<unknown>) => fn()) };
    const svc = new AuditRetentionService(prisma as unknown as PrismaService, config(undefined), locks as never);
    await expect(svc.scheduled()).resolves.toBeUndefined();
    expect(locks.runExclusive).toHaveBeenCalledWith('audit-log-retention', expect.any(Number), expect.any(Function));
  });
});
