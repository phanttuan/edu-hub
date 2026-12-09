import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { AuthService } from './auth.service.js';

const ACTIVE_USER = { id: 2n, email: 'a@test.local', fullName: 'A', passwordHash: 'old-hash', status: 'ACTIVE' };

function setup(overrides: { user?: unknown; latestOtp?: unknown; activeOtp?: unknown; consumed?: number } = {}) {
  const tx = {
    otp: { updateMany: vi.fn().mockResolvedValue({ count: overrides.consumed ?? 1 }) },
    user: { update: vi.fn() },
    refreshToken: { updateMany: vi.fn().mockResolvedValue({ count: 3 }) },
  };
  const db: any = {
    user: { findUnique: vi.fn().mockResolvedValue('user' in overrides ? overrides.user : ACTIVE_USER) },
    otp: {
      findFirst: vi.fn().mockResolvedValue('latestOtp' in overrides ? overrides.latestOtp : overrides.activeOtp ?? null),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn().mockResolvedValue({ id: 50n }),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn().mockResolvedValue({ attempts: 1 }),
    },
    $transaction: vi.fn(async (arg: any) => (typeof arg === 'function' ? arg(tx) : Promise.all(arg))),
  };
  const mail = { sendOtpEmail: vi.fn().mockResolvedValue({ success: true }) };
  const revocation = { revokeAllBefore: vi.fn() };
  const notifications = { disconnectUser: vi.fn() };
  const service = new AuthService(
    db,
    {} as any,
    { get: () => undefined } as any,
    mail as any,
    notifications as any,
    revocation as any,
  );
  return { service, db, tx, mail, revocation, notifications };
}

describe('AuthService — quên mật khẩu', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gửi OTP cho tài khoản mật khẩu, trả thông báo chung', async () => {
    const { service, mail, db } = setup();
    const res = await service.forgotPassword({ email: ' A@Test.Local ' });
    expect(res.message).toMatch(/Nếu email này có tài khoản/);
    await vi.waitFor(() => {
      expect(mail.sendOtpEmail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'a@test.local', type: 'PASSWORD_RESET' }),
      );
      expect(db.otp.create).toHaveBeenCalled();
    });
  });

  it('không lộ email: tài khoản không tồn tại / bị khóa → cùng thông báo, không gửi mail', async () => {
    for (const user of [null, { ...ACTIVE_USER, status: 'LOCKED' }]) {
      const { service, mail } = setup({ user });
      const res = await service.forgotPassword({ email: 'a@test.local' });
      expect(res.message).toMatch(/Nếu email này có tài khoản/);
      expect(mail.sendOtpEmail).not.toHaveBeenCalled();
    }
  });

  it('không chờ nhà cung cấp email: trả lời ngay cả khi việc gửi còn treo (không lộ email qua thời gian phản hồi)', async () => {
    const { service, mail } = setup();
    mail.sendOtpEmail.mockReturnValue(new Promise(() => undefined)); // không bao giờ xong
    const res = await service.forgotPassword({ email: 'a@test.local' });
    expect(res.message).toMatch(/Nếu email này có tài khoản/);
    await vi.waitFor(() => {
      expect(mail.sendOtpEmail).toHaveBeenCalledOnce();
    });
  });

  it('lỗi gửi email không lọt ra response (chỉ email có tài khoản mới gây ra lỗi này)', async () => {
    const { service, mail, db } = setup();
    mail.sendOtpEmail.mockRejectedValue(new BadRequestException('Hệ thống gửi email tạm thời chưa sẵn sàng'));
    await expect(service.forgotPassword({ email: 'a@test.local' })).resolves.toMatchObject({
      message: expect.stringMatching(/Nếu email này có tài khoản/),
    });
    // Chờ luồng gửi nền chạy xong và tự dọn lỗi, không để lại unhandled rejection
    await vi.waitFor(() => {
      expect(db.otp.deleteMany).toHaveBeenCalledWith({ where: { id: 50n } });
    });
  });

  it('CS-46: tài khoản Google chưa có mật khẩu nhận được mã để đặt mật khẩu đầu tiên', async () => {
    const { service, mail } = setup({ user: { ...ACTIVE_USER, passwordHash: null } });
    await service.forgotPassword({ email: 'a@test.local' });
    await vi.waitFor(() => {
      expect(mail.sendOtpEmail).toHaveBeenCalledOnce();
    });
  });

  it('CS-49: gửi email lỗi → xóa mã vừa tạo, không chặn người dùng 60 giây', async () => {
    const { service, mail, db } = setup();
    mail.sendOtpEmail.mockRejectedValue(new BadRequestException('lỗi gửi'));
    await service.forgotPassword({ email: 'a@test.local' });
    await vi.waitFor(() => {
      expect(db.otp.deleteMany).toHaveBeenCalledWith({ where: { id: 50n } });
    });
  });

  it('cooldown 60 giây: không gửi thêm mail', async () => {
    const { service, mail } = setup({ latestOtp: { createdAt: new Date(), blockedUntil: null } });
    await service.forgotPassword({ email: 'a@test.local' });
    expect(mail.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('đặt lại mật khẩu: đổi hash, thu hồi mọi phiên, ngắt socket', async () => {
    const otpRecord = {
      id: 9n, otpHash: 'h', maxAttempts: 5, attempts: 0, blockedUntil: null,
      expiresAt: new Date(Date.now() + 60_000), consumedAt: null,
    };
    const { service, tx, revocation, notifications } = setup({ activeOtp: otpRecord });
    vi.spyOn(bcrypt, 'compare').mockImplementation((async (plain: unknown) => plain === '123456') as never);
    vi.spyOn(bcrypt, 'hash').mockImplementation((async () => 'new-hash') as never);

    const res = await service.resetPassword({ email: 'a@test.local', otp: '123456', newPassword: 'NewPass123' });

    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 2n }, data: { passwordHash: 'new-hash', mustChangePassword: false } });
    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: 2n, revoked: false },
      data: { revoked: true, revokedAt: expect.any(Date) },
    });
    expect(revocation.revokeAllBefore).toHaveBeenCalledWith(2n, expect.any(Number));
    expect(notifications.disconnectUser).toHaveBeenCalledWith(2n);
    expect(res.message).toMatch(/thành công/);
  });

  it('không có yêu cầu đặt lại hợp lệ → 400', async () => {
    const { service } = setup({ activeOtp: null });
    await expect(
      service.resetPassword({ email: 'a@test.local', otp: '123456', newPassword: 'NewPass123' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('mã đã bị request khác dùng (consumed song song) → 400, không đổi mật khẩu', async () => {
    const otpRecord = {
      id: 9n, otpHash: 'h', maxAttempts: 5, attempts: 0, blockedUntil: null,
      expiresAt: new Date(Date.now() + 60_000), consumedAt: null,
    };
    const { service, tx } = setup({ activeOtp: otpRecord, consumed: 0 });
    vi.spyOn(bcrypt, 'compare').mockImplementation((async (plain: unknown) => plain === '123456') as never);
    vi.spyOn(bcrypt, 'hash').mockImplementation((async () => 'new-hash') as never);

    await expect(
      service.resetPassword({ email: 'a@test.local', otp: '123456', newPassword: 'NewPass123' }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });
});
