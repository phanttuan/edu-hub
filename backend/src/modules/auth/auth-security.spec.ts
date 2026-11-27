import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException, HttpException, UnauthorizedException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { AuthService, MAX_SESSION_FAMILY_AGE_MS } from './auth.service.js';
import { LoginAttemptService, LOGIN_MAX_FAILURES } from './login-attempt.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { isTeacherSignupAllowed, parseTeacherSignupDomains, passwordPolicyError, generateTemporaryPassword } from './password-policy.js';

const config = (extra: Record<string, string> = {}) =>
  ({ get: (key: string) => extra[key] ?? (key.includes('SECRET') ? 'test-secret' : undefined) }) as any;

describe('CS-42: khóa tạm theo email khi đăng nhập sai nhiều lần', () => {
  afterEach(() => vi.restoreAllMocks());

  it('10 lần sai → 429 kèm thời gian chờ; email không tồn tại cũng bị đếm như nhau; ghi nhật ký', async () => {
    const cache = new CacheService(null);
    const attempts = new LoginAttemptService(cache);
    const audit = { record: vi.fn() };
    const db: any = { user: { findUnique: vi.fn().mockResolvedValue(null) } };
    const service = new AuthService(db, {} as any, config(), {} as any, undefined, undefined, audit as any, attempts);
    const res: any = { cookie: vi.fn(), clearCookie: vi.fn() };

    for (let i = 1; i < LOGIN_MAX_FAILURES; i++) {
      await expect(service.login({ email: 'ghost@test.local', password: 'x' }, res)).rejects.toThrow(UnauthorizedException);
    }
    const err = await service.login({ email: 'ghost@test.local', password: 'x' }, res).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(429);
    expect(err.getResponse().errors.retryAfterSeconds).toBeGreaterThan(0);
    // Đang khóa: không tra DB nữa
    db.user.findUnique.mockClear();
    await expect(service.login({ email: 'ghost@test.local', password: 'x' }, res)).rejects.toThrow(HttpException);
    expect(db.user.findUnique).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'LOGIN_LOCKED_OUT' }));
    expect(audit.record.mock.calls.filter(([e]) => e.action === 'LOGIN_FAILED')).toHaveLength(LOGIN_MAX_FAILURES);
  });

  it('khóa lần sau dài gấp đôi; đăng nhập đúng xóa bộ đếm', async () => {
    const attempts = new LoginAttemptService(new CacheService(null));
    const now = Date.now();
    let first = 0;
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) first = (await attempts.recordFailure('a@b.c', now)).lockedUntil;
    let second = 0;
    for (let i = 0; i < LOGIN_MAX_FAILURES; i++) second = (await attempts.recordFailure('a@b.c', now)).lockedUntil;
    expect(second - now).toBe(2 * (first - now));
    await attempts.reset('a@b.c');
    expect(await attempts.lockedUntil('a@b.c', now)).toBeNull();
  });

  it('CS-45: tài khoản chỉ có Google (chưa có mật khẩu) nhận cùng thông báo chung', async () => {
    const db: any = { user: { findUnique: vi.fn().mockResolvedValue({ id: 3n, email: 'g@test.local', passwordHash: null, status: 'ACTIVE' }) } };
    const service = new AuthService(db, {} as any, config(), {} as any);
    await expect(service.login({ email: 'g@test.local', password: 'x' }, {} as any)).rejects.toThrow(
      'Email hoặc mật khẩu không chính xác.',
    );
  });

  it('CS-48: tài khoản bị khóa thấy lý do khóa sau khi nhập đúng mật khẩu', async () => {
    vi.spyOn(bcrypt, 'compare').mockImplementation((async () => true) as never);
    const db: any = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: 3n, email: 'l@test.local', passwordHash: 'h', status: 'LOCKED', lockReason: 'Gian lận thi cử' }) },
    };
    const service = new AuthService(db, {} as any, config(), {} as any);
    const err = await service.login({ email: 'l@test.local', password: 'x' }, {} as any).catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.message).toContain('Gian lận thi cử');
  });
});

describe('CS-44: dòng phiên refresh token', () => {
  afterEach(() => vi.restoreAllMocks());

  const setup = (record: Record<string, unknown>, child: unknown) => {
    vi.spyOn(bcrypt, 'compare').mockImplementation((async () => true) as never);
    const db: any = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: 2n, status: 'ACTIVE', email: 'u@t', fullName: 'U', role: 'STUDENT' }) },
      refreshToken: {
        findUnique: vi.fn().mockResolvedValue({ id: 3n, userId: 2n, tokenHash: 'h', expiresAt: new Date(Date.now() + 60_000), ...record }),
        findFirst: vi.fn().mockResolvedValue(child),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({ id: 4n }),
        update: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const jwt: any = { verify: vi.fn().mockReturnValue({ sub: '2', jti: '3' }), sign: vi.fn().mockReturnValue('tok') };
    const audit = { record: vi.fn() };
    const revocation = { revokeAllBefore: vi.fn() };
    const service = new AuthService(db, jwt, config(), {} as any, undefined, revocation as any, audit as any);
    const res: any = { cookie: vi.fn(), clearCookie: vi.fn() };
    return { service, db, audit, revocation, res };
  };

  it('dùng lại token đã xoay vòng (quá thời gian chạy song song) → thu hồi cả dòng phiên + ghi nhật ký', async () => {
    const { service, db, audit, revocation, res } = setup(
      { revoked: true, revokedAt: new Date(Date.now() - 60_000), familyId: 'fam-1', familyCreatedAt: new Date() },
      { id: 4n },
    );
    await expect(service.refreshToken('old', res)).rejects.toThrow(UnauthorizedException);
    expect(db.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'fam-1', revoked: false },
      data: { revoked: true, revokedAt: expect.any(Date) },
    });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'REFRESH_TOKEN_REUSED', entityId: 2n }));
    expect(revocation.revokeAllBefore).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('token bị thu hồi do đăng xuất (không có token con) → chỉ 401, không coi là dùng lại', async () => {
    const { service, audit, res } = setup(
      { revoked: true, revokedAt: new Date(Date.now() - 60_000), familyId: 'fam-1', familyCreatedAt: new Date() },
      null,
    );
    await expect(service.refreshToken('old', res)).rejects.toThrow(UnauthorizedException);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('xoay vòng giữ nguyên dòng phiên', async () => {
    const familyCreatedAt = new Date(Date.now() - 60_000);
    const { service, db, res } = setup({ revoked: false, familyId: 'fam-1', familyCreatedAt }, null);
    await service.refreshToken('old', res);
    expect(db.refreshToken.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ familyId: 'fam-1', familyCreatedAt }) }),
    );
  });

  it('dòng phiên quá 30 ngày → phải đăng nhập lại', async () => {
    const { service, db, res } = setup(
      { revoked: false, familyId: 'fam-1', familyCreatedAt: new Date(Date.now() - MAX_SESSION_FAMILY_AGE_MS - 1000) },
      null,
    );
    await expect(service.refreshToken('old', res)).rejects.toThrow(UnauthorizedException);
    expect(db.refreshToken.create).not.toHaveBeenCalled();
  });
});

describe('CS-49: đăng xuất mọi thiết bị đòi token còn hiệu lực', () => {
  it('token đã hết hạn → chỉ đăng xuất thiết bị này, trả 401, không thu hồi phiên khác', async () => {
    const db: any = { refreshToken: { updateMany: vi.fn() } };
    const jwt: any = {
      verify: vi.fn((_t: string, opts: { ignoreExpiration?: boolean }) => {
        if (!opts.ignoreExpiration) throw new Error('jwt expired');
        return { sub: '2' };
      }),
      decode: vi.fn().mockReturnValue({ exp: 1 }),
    };
    const service = new AuthService(db, jwt, config(), {} as any);
    const res: any = { cookie: vi.fn(), clearCookie: vi.fn() };
    await expect(service.logout({ accessTokenRaw: 'expired', allDevices: true }, res)).rejects.toThrow(UnauthorizedException);
    expect(db.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(res.clearCookie).toHaveBeenCalled();
  });
});

describe('CS-43 / CS-41: chính sách đăng ký và mật khẩu', () => {
  it('tên miền giáo viên', () => {
    const domains = parseTeacherSignupDomains(' hcmute.edu.vn, @Truong.vn ,');
    expect(domains).toEqual(['hcmute.edu.vn', 'truong.vn']);
    expect(isTeacherSignupAllowed('a@hcmute.edu.vn', domains)).toBe(true);
    expect(isTeacherSignupAllowed('a@fit.hcmute.edu.vn', domains)).toBe(true);
    expect(isTeacherSignupAllowed('a@gmail.com', domains)).toBe(false);
    expect(isTeacherSignupAllowed('a@evilhcmute.edu.vn', domains)).toBe(false);
    expect(isTeacherSignupAllowed('a@gmail.com', [])).toBe(true);
  });

  it('đăng ký Giáo viên ngoài tên miền cho phép → 403; email đã có tài khoản → cùng phản hồi "đã gửi mã"', async () => {
    const notices = { notifyRegistrationAttempt: vi.fn() };
    const db: any = { user: { findUnique: vi.fn().mockResolvedValue({ email: 'old@gmail.com', fullName: 'Old' }) } };
    const service = new AuthService(
      db, {} as any, config({ TEACHER_SIGNUP_DOMAINS: 'hcmute.edu.vn' }), {} as any,
      undefined, undefined, undefined, undefined, notices as any, new CacheService(null),
    );
    await expect(
      service.register({ email: 'x@gmail.com', fullName: 'X Y', password: 'Abcdef12', role: 'TEACHER' }),
    ).rejects.toThrow(ForbiddenException);
    const res = await service.register({ email: 'old@gmail.com', fullName: 'X Y', password: 'Abcdef12', role: 'STUDENT' });
    expect(res).toMatchObject({ message: 'Mã xác thực OTP đã được gửi đến email của bạn.', cooldownSeconds: 60 });
    expect(notices.notifyRegistrationAttempt).toHaveBeenCalledOnce();
  });

  it('mật khẩu tạm luôn đạt chính sách', () => {
    for (let i = 0; i < 50; i++) expect(passwordPolicyError(generateTemporaryPassword())).toBeNull();
    expect(passwordPolicyError('short')).not.toBeNull();
  });
});
