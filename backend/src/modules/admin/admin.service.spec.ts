import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AdminService, ADMIN_USER_SELECT } from './admin.service.js';
import { CourseService } from '../course/course.service.js';
import { CacheService } from '../../common/redis/cache.service.js';

const target = {
  id: 9007199254740993n,
  role: 'STUDENT',
  status: 'ACTIVE',
  updatedAt: new Date(),
};
describe('AdminService', () => {
  let db: any;
  let notifications: any;
  let service: AdminService;
  let events: string[];
  beforeEach(() => {
    events = [];
    db = {
      user: {
        findUnique: vi.fn().mockResolvedValue(target),
        findUniqueOrThrow: vi
          .fn()
          .mockResolvedValue({ ...target, status: 'LOCKED' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([target]),
        count: vi.fn().mockResolvedValue(1),
      },
      refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      auditLog: {
        create: vi.fn().mockImplementation(async () => {
          events.push('audit');
        }),
      },
      $transaction: vi.fn(async (callback) => {
        const result = await callback(db);
        events.push('commit');
        return result;
      }),
    };
    notifications = { disconnectUser: vi.fn(() => events.push('disconnect')) };
    service = new AdminService(db, notifications);
    CacheService.current = {
      del: vi.fn(async () => {
        events.push('invalidate');
      }),
    } as any;
  });
  afterEach(() => {
    CacheService.current = null;
  });
  it('uses safe select, stable order, filters and pagination', async () => {
    const result = await service.findUsers({
      search: 'Test',
      role: 'STUDENT',
      status: 'ACTIVE',
      page: 2,
      limit: 10,
    });
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: ADMIN_USER_SELECT,
        skip: 10,
        take: 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        where: {
          role: 'STUDENT',
          status: 'ACTIVE',
          OR: [
            { fullName: { contains: 'Test', mode: 'insensitive' } },
            { email: { contains: 'Test', mode: 'insensitive' } },
          ],
        },
      }),
    );
    expect(result.meta).toEqual({
      total: 1,
      page: 2,
      limit: 10,
      totalPages: 1,
    });
    expect(Object.keys(ADMIN_USER_SELECT).sort()).toEqual(
      [
        'id',
        'email',
        'fullName',
        'avatarUrl',
        'role',
        'status',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
  });
  it('returns 404 for missing detail', async () => {
    db.user.findUnique.mockResolvedValue(null);
    await expect(service.findUser(99n)).rejects.toThrow(NotFoundException);
  });
  it('locks, revokes and audits atomically, then invalidates and disconnects', async () => {
    await service.changeUserStatus(
      target.id,
      { status: 'LOCKED', reason: 'Support' },
      1n,
    );
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: target.id,
        role: target.role,
        status: target.status,
        updatedAt: target.updatedAt,
      },
      data: { status: 'LOCKED' },
    });
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: target.id, revoked: false },
      data: { revoked: true },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 1n,
        entityId: target.id,
        beforeData: { status: 'ACTIVE' },
        afterData: { status: 'LOCKED', reason: 'Support' },
      }),
    });
    expect(events).toEqual(['audit', 'commit', 'invalidate', 'disconnect']);
  });
  it.each([
    [null, NotFoundException],
    [{ ...target, role: 'ADMIN' }, ForbiddenException],
    [{ ...target, status: 'LOCKED' }, ConflictException],
  ])(
    'rejects unavailable/forbidden/unchanged target',
    async (before, ErrorType) => {
      db.user.findUnique.mockResolvedValue(before);
      await expect(
        service.changeUserStatus(
          target.id,
          { status: 'LOCKED', reason: 'Support' },
          1n,
        ),
      ).rejects.toThrow(ErrorType);
      expect(db.user.updateMany).not.toHaveBeenCalled();
      expect(events).toEqual([]);
    },
  );
  it('detects concurrent update and does not revoke or disconnect', async () => {
    db.user.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.changeUserStatus(
        target.id,
        { status: 'LOCKED', reason: 'Support' },
        1n,
      ),
    ).rejects.toThrow(ConflictException);
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
  it('does not run side effects when transaction cannot commit', async () => {
    db.$transaction.mockRejectedValue(new Error('rollback'));
    await expect(
      service.changeUserStatus(
        target.id,
        { status: 'LOCKED', reason: 'Support' },
        1n,
      ),
    ).rejects.toThrow('rollback');
    expect(events).toEqual([]);
  });
  it('audit failure aborts transaction and skips side effects', async () => {
    db.auditLog.create.mockRejectedValue(new Error('audit failed'));
    await expect(
      service.changeUserStatus(
        target.id,
        { status: 'LOCKED', reason: 'Support' },
        1n,
      ),
    ).rejects.toThrow('audit failed');
    expect(events).toEqual([]);
  });
  it('unlock never restores revoked tokens or disconnects', async () => {
    db.user.findUnique.mockResolvedValue({ ...target, status: 'LOCKED' });
    await service.changeUserStatus(
      target.id,
      { status: 'ACTIVE', reason: 'Resolved' },
      1n,
    );
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(notifications.disconnectUser).not.toHaveBeenCalled();
    expect(events).toEqual(['audit', 'commit', 'invalidate']);
  });
});

describe('Admin course status audit', () => {
  it('commits status and audit before cache invalidation', async () => {
    const events: string[] = [];
    const db: any = {
      course: {
        findUnique: vi
          .fn()
          .mockResolvedValue({
            id: 1n,
            status: 'ACTIVE',
            updatedAt: new Date(),
          }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ status: 'ARCHIVED' }),
      },
      auditLog: {
        create: vi.fn(async () => {
          events.push('audit');
        }),
      },
    };
    db.$transaction = vi.fn(async (cb) => {
      const result = await cb(db);
      events.push('commit');
      return result;
    });
    const cache: any = {
      delByPrefix: vi.fn(async () => {
        events.push('cache');
      }),
    };
    const service = new CourseService(db, undefined, cache);
    await service.changeStatus(
      1n,
      { status: 'ARCHIVED' },
      { actorId: 2n, reason: 'Completed' },
    );
    expect(events).toEqual(['audit', 'commit', 'cache']);
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: 'Course',
        afterData: { status: 'ARCHIVED', reason: 'Completed' },
      }),
    });
    db.course.updateMany.mockResolvedValue({ count: 0 });
    events.length = 0;
    await expect(
      service.changeStatus(
        1n,
        { status: 'CLOSED' },
        { actorId: 2n, reason: 'Completed' },
      ),
    ).rejects.toThrow(ConflictException);
    expect(events).toEqual([]);
  });
});
