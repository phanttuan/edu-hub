import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AdminService, ADMIN_USER_SELECT } from './admin.service.js';
import { CourseService } from '../course/course.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { AuditLogService } from '../../common/audit/audit-log.service.js';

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
    service = new AdminService(db, notifications, new AuditLogService(db));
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
      search: 'Te',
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
            { fullName: { contains: 'Te', mode: 'insensitive' } },
            { email: { contains: 'Te', mode: 'insensitive' } },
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
        'lockReason',
        'mustChangePassword',
        'createdAt',
        'updatedAt',
      ].sort(),
    );
  });
  it('NC-A1: từ khóa ≥ 3 ký tự → xếp theo độ giống bằng truy vấn có tham số, giữ bộ lọc + phân trang + meta', async () => {
    const a = { ...target, id: 1n };
    const b = { ...target, id: 2n };
    db.$queryRaw = vi.fn().mockResolvedValue([{ id: 2n }, { id: 1n }]);
    db.user.findMany.mockResolvedValue([a, b]);
    db.user.count.mockResolvedValue(12);

    const result = await service.findUsers({ search: ' 50%_an ', role: 'STUDENT', status: 'ACTIVE', page: 2, limit: 10 } as never);

    // Tổng đếm bằng đúng điều kiện ILIKE của Prisma (dùng chỉ mục trigram)
    expect(db.user.count).toHaveBeenCalledWith({
      where: {
        role: 'STUDENT',
        status: 'ACTIVE',
        OR: [
          { fullName: { contains: '50%_an', mode: 'insensitive' } },
          { email: { contains: '50%_an', mode: 'insensitive' } },
        ],
      },
    });
    const [strings, ...values] = db.$queryRaw.mock.calls[0];
    const sql = strings.join('?');
    expect(sql).toContain('similarity(u.full_name');
    expect(sql).toContain('LIMIT');
    // Tham số: không ghép chuỗi; ký tự đại diện của LIKE được thoát
    const flat = JSON.stringify(values, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    expect(flat).toContain(JSON.stringify('%50\\%\\_an%'));
    expect(flat).toContain('STUDENT');
    expect(flat).toContain('ACTIVE');
    // Giữ thứ tự xếp hạng từ SQL
    expect(result.items.map((u: { id: bigint }) => u.id)).toEqual([2n, 1n]);
    expect(result.meta).toEqual({ total: 12, page: 2, limit: 10, totalPages: 2 });
  });
  it('NC-A1: từ khóa ngắn (< 3 ký tự) → vẫn sắp theo ngày tạo, không dùng truy vấn thô', async () => {
    db.$queryRaw = vi.fn();
    await service.findUsers({ search: 'an', page: 1, limit: 20 } as never);
    expect(db.$queryRaw).not.toHaveBeenCalled();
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
      data: { status: 'LOCKED', lockReason: 'Support' },
    });
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: target.id, revoked: false },
      data: { revoked: true, revokedAt: expect.any(Date) },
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
        findUnique: vi.fn().mockResolvedValue({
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
    // Bộ đệm khóa học theo phiên bản (NC-A4): mọi cách xóa đệm đều ghi nhận vào thứ tự sự kiện
    const cache: any = {
      delByPrefix: vi.fn(async () => {
        events.push('cache');
      }),
      bumpVersion: vi.fn(async () => {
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

describe('Admin audit log reads', () => {
  const entry = {
    id: 9007199254740993n,
    entityId: 9007199254740994n,
    actor: null,
    actorType: 'SYSTEM',
    action: 'USER_STATUS_CHANGED',
    entityType: 'User',
    occurredAt: new Date(),
    beforeData: { status: 'ACTIVE' },
    afterData: { status: 'LOCKED', reason: 'Support' },
    requestId: null,
  };
  let db: any;
  let service: AdminService;
  beforeEach(() => {
    db = {
      auditLog: {
        count: vi.fn().mockResolvedValue(21),
        findMany: vi.fn().mockResolvedValue([entry]),
        create: vi.fn(),
      },
      user: { updateMany: vi.fn() },
      $transaction: vi.fn(),
    };
    service = new AdminService(db, {} as any, new AuditLogService(db));
  });
  it('returns stable pagination and safe actor selection without mutations', async () => {
    const result = await service.findAuditLogs({ page: 2, limit: 20 });
    expect(db.auditLog.findMany).toHaveBeenCalledWith({
      where: {},
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      skip: 20,
      take: 20,
      select: {
        id: true,
        occurredAt: true,
        actorType: true,
        action: true,
        entityType: true,
        entityId: true,
        beforeData: true,
        afterData: true,
        requestId: true,
        ipAddress: true,
        userAgent: true,
        actor: { select: { id: true, fullName: true, email: true } },
      },
    });
    expect(result.meta).toEqual({
      total: 21,
      page: 2,
      limit: 20,
      totalPages: 2,
    });
    expect(result.items[0]).toEqual(entry);
    expect(db.auditLog.create).not.toHaveBeenCalled();
    expect(db.user.updateMany).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('filters exact action/entity, bigint actor and inclusive timestamps', async () => {
    const from = '2026-11-01T00:00:00Z';
    const to = '2026-11-09T23:59:59Z';
    await service.findAuditLogs({
      action: 'FUTURE_ACTION',
      entityType: 'Course',
      actorId: '9007199254740993',
      from,
      to,
      page: 1,
      limit: 10,
    });
    const where = {
      action: 'FUTURE_ACTION',
      entityType: 'Course',
      actorId: 9007199254740993n,
      occurredAt: { gte: new Date(from), lte: new Date(to) },
    };
    expect(db.auditLog.count).toHaveBeenCalledWith({ where });
    expect(db.auditLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where }),
    );
  });
  it('accepts a single date bound (a YYYY-MM-DD day starts at 00:00 Vietnam time)', async () => {
    await service.findAuditLogs({ from: '2026-11-01', page: 1, limit: 20 });
    expect(db.auditLog.count).toHaveBeenCalledWith({
      where: { occurredAt: { gte: new Date('2026-10-31T17:00:00Z') } },
    });
  });
  it('returns empty out-of-range pages with accurate total', async () => {
    db.auditLog.findMany.mockResolvedValue([]);
    const result = await service.findAuditLogs({ page: 5, limit: 20 });
    expect(result).toEqual({
      items: [],
      meta: { total: 21, page: 5, limit: 20, totalPages: 2 },
    });
  });
  it.each([
    { from: '2026-11-09', to: '2026-11-01' },
    { actorId: '9223372036854775808' },
  ])('rejects unsafe bounds before database access', async (query) => {
    await expect(
      service.findAuditLogs({ ...query, page: 1, limit: 20 }),
    ).rejects.toThrow(BadRequestException);
    expect(db.auditLog.count).not.toHaveBeenCalled();
    expect(db.auditLog.findMany).not.toHaveBeenCalled();
  });
});

describe('AdminService — mời, đổi vai trò, buộc đặt lại / đăng xuất (CS-48)', () => {
  const student = { id: 5n, email: 's@test.local', fullName: 'S', role: 'STUDENT', status: 'ACTIVE', updatedAt: new Date() };
  const make = (overrides: Record<string, any> = {}) => {
    const db: any = {
      user: {
        findUnique: vi.fn().mockResolvedValue(student),
        findUniqueOrThrow: vi.fn().mockResolvedValue(student),
        create: vi.fn().mockResolvedValue({ ...student, id: 6n }),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      course: { count: vi.fn().mockResolvedValue(0) },
      refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      auditLog: { create: vi.fn() },
      ...overrides,
    };
    db.$transaction = vi.fn(async (cb: any) => cb(db));
    const notices = { sendTemporaryPassword: vi.fn().mockResolvedValue(undefined) };
    const revocation = { revokeAllBefore: vi.fn() };
    const notifications = { disconnectUser: vi.fn() };
    const service = new AdminService(db, notifications as any, new AuditLogService(db), revocation as any, notices as any);
    return { db, notices, revocation, notifications, service };
  };
  afterEach(() => {
    CacheService.current = null;
  });

  it('mời người dùng: mật khẩu tạm, bắt đổi mật khẩu, gửi email, ghi nhật ký', async () => {
    const { db, notices, service } = make();
    db.user.findUnique.mockResolvedValue(null);
    await service.createUser({ email: ' New@Test.Local ', fullName: 'Người mới', role: 'TEACHER' as any }, 1n);
    expect(db.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: 'new@test.local', mustChangePassword: true }) }),
    );
    expect(notices.sendTemporaryPassword).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'new@test.local', roleLabel: 'Giáo viên' }),
      expect.any(String),
      'INVITE',
      db, // NC-A3: email mời xếp hàng trong giao dịch tạo tài khoản (outbox)
    );
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'USER_INVITED' }) });
  });

  it('mời người dùng: email gửi lỗi → báo lỗi rõ ràng (giao dịch hủy)', async () => {
    const { db, notices, service } = make();
    db.user.findUnique.mockResolvedValue(null);
    notices.sendTemporaryPassword.mockRejectedValue(new BadRequestException('x'));
    await expect(
      service.createUser({ email: 'n@test.local', fullName: 'N N', role: 'STUDENT' as any }, 1n),
    ).rejects.toThrow(/Không gửi được email mời/);
  });

  it('đổi vai trò: chặn giáo viên còn khóa học, chặn tự đổi, vô hiệu phiên sau khi đổi', async () => {
    const { db, service, revocation } = make();
    db.user.findUnique.mockResolvedValue({ ...student, role: 'TEACHER' });
    db.course.count.mockResolvedValue(2);
    await expect(service.changeUserRole(5n, { role: 'STUDENT' as any, reason: 'x' }, 1n)).rejects.toThrow(ConflictException);
    await expect(service.changeUserRole(1n, { role: 'TEACHER' as any, reason: 'x' }, 1n)).rejects.toThrow(ForbiddenException);
    db.user.findUnique.mockResolvedValue(student);
    await service.changeUserRole(5n, { role: 'TEACHER' as any, reason: 'Được tuyển dụng' }, 1n);
    expect(db.user.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { role: 'TEACHER' } }));
    expect(revocation.revokeAllBefore).toHaveBeenCalledWith(5n);
  });

  it('buộc đăng xuất: thu hồi mọi phiên, ghi nhật ký; không áp dụng cho quản trị viên khác', async () => {
    const { db, service, notifications } = make();
    await expect(service.forceLogout(5n, 'Nghi lộ mật khẩu', 1n)).resolves.toEqual({ revokedSessions: 2 });
    expect(db.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'USER_FORCE_LOGOUT' }) });
    expect(notifications.disconnectUser).toHaveBeenCalledWith(5n);
    db.user.findUnique.mockResolvedValue({ ...student, role: 'ADMIN' });
    await expect(service.forceLogout(5n, 'x', 1n)).rejects.toThrow(ForbiddenException);
  });

  it('buộc đặt lại mật khẩu: mật khẩu tạm + mustChangePassword, gửi email loại RESET', async () => {
    const { db, notices, service } = make();
    await service.forcePasswordReset(5n, 'Yêu cầu của học viên', 1n);
    expect(db.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mustChangePassword: true }) }),
    );
    expect(notices.sendTemporaryPassword).toHaveBeenCalledWith(expect.anything(), expect.any(String), 'RESET', expect.anything());
  });

  it('nhật ký: lọc "đến ngày" dạng YYYY-MM-DD gồm trọn ngày (giờ Việt Nam), ô tìm kiếm theo người thực hiện / IP', async () => {
    const db: any = { auditLog: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) } };
    const service = new AdminService(db, {} as any, new AuditLogService(db));
    await service.findAuditLogs({ to: '2026-11-09', search: 'an', page: 1, limit: 20 });
    const where = db.auditLog.count.mock.calls[0][0].where;
    // hết ngày 09/11 giờ Việt Nam = 00:00 ngày 10/11 (UTC+7) = 17:00 UTC ngày 09/11
    expect(where.occurredAt).toEqual({ lt: new Date('2026-11-09T17:00:00Z') });
    expect(where.OR).toHaveLength(3);
  });

  it('theo dõi AI: tổng hợp số lượt, tỉ lệ thành công, độ trễ, token theo tính năng và model', async () => {
    const db: any = {
      aiRequestLog: {
        aggregate: vi.fn().mockResolvedValue({
          _count: { _all: 10 },
          _avg: { durationMs: 1234.6 },
          _sum: { inputTokens: 5000, outputTokens: 2000 },
        }),
        groupBy: vi
          .fn()
          .mockResolvedValueOnce([
            { status: 'SUCCESS', _count: { _all: 8 } },
            { status: 'FAILED', _count: { _all: 2 } },
          ])
          .mockResolvedValueOnce([
            { feature: 'AI_3', _count: { _all: 10 }, _avg: { durationMs: 1234.6 }, _sum: { inputTokens: 5000, outputTokens: 2000 } },
          ])
          .mockResolvedValueOnce([
            { feature: 'AI_3', status: 'SUCCESS', _count: { _all: 8 } },
            { feature: 'AI_3', status: 'FAILED', _count: { _all: 2 } },
          ])
          .mockResolvedValueOnce([
            { provider: 'gemini', model: 'gemini-3.5-flash-lite', _count: { _all: 10 }, _avg: { durationMs: 1234.6 }, _sum: { inputTokens: 5000, outputTokens: 2000 } },
          ]),
        count: vi.fn().mockResolvedValue(1),
        findMany: vi.fn().mockResolvedValue([{ id: 1n, feature: 'AI_3', status: 'SUCCESS' }]),
      },
    };
    const service = new AdminService(db, {} as any, new AuditLogService(db));
    const res = await service.getAiUsage({ days: 30, page: 1, limit: 20 });
    expect(res.summary).toEqual({
      total: 10,
      succeeded: 8,
      failed: 2,
      rejected: 0,
      interrupted: 0,
      successRate: 80,
      avgDurationMs: 1235,
      totalInputTokens: 5000,
      totalOutputTokens: 2000,
    });
    expect(res.byFeature).toHaveLength(1);
    expect(res.byModel[0]).toMatchObject({ provider: 'gemini', model: 'gemini-3.5-flash-lite', total: 10 });
    expect(res.logs.meta).toEqual({ total: 1, page: 1, limit: 20, totalPages: 1 });
  });
});
