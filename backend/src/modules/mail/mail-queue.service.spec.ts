import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MAIL_SEND_JOB, MailQueueService } from './mail-queue.service.js';
import { MailDeliveryError, type MailService } from './mail.service.js';
import { AccountNoticeService } from './account-notice.service.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { PermanentJobError, type JobContext, type JobHandler, type JobQueue } from '../../common/jobs/job-queue.js';
import { OtpType } from '../../generated/prisma/enums.js';

const config = { get: (k: string) => (k === 'JWT_SECRET' ? 'test-secret-for-mail-queue-32-chars!!' : undefined) } as never;

describe('MailQueueService (NC-A3)', () => {
  let mail: {
    sendOtpEmail: ReturnType<typeof vi.fn>;
    sendNoticeEmail: ReturnType<typeof vi.fn>;
    assertConfigured: ReturnType<typeof vi.fn>;
  };
  let prisma: any;
  let jobs: { enqueue: ReturnType<typeof vi.fn>; registerHandler: ReturnType<typeof vi.fn> };
  let handler: JobHandler;
  let queue: MailQueueService;
  const tx = { marker: 'tx' } as never;

  const ctx = (payload: Record<string, unknown>, attempt = 1, maxAttempts = 3): JobContext =>
    ({ id: 1n, type: MAIL_SEND_JOB, payload, attempt, maxAttempts, createdBy: null }) as unknown as JobContext;

  beforeEach(() => {
    mail = {
      sendOtpEmail: vi.fn().mockResolvedValue({ success: true, messageId: 'm1' }),
      sendNoticeEmail: vi.fn().mockResolvedValue({ success: true, messageId: 'm2' }),
      assertConfigured: vi.fn(),
    };
    prisma = {
      otp: {
        findUnique: vi.fn().mockResolvedValue({
          id: 5n,
          email: 'a@x.vn',
          type: OtpType.REGISTER_VERIFY,
          consumedAt: null,
          expiresAt: new Date(Date.now() + 60_000),
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    jobs = {
      enqueue: vi.fn().mockResolvedValue({ id: 1n, created: true }),
      registerHandler: vi.fn((_t: string, h: JobHandler) => (handler = h)),
    };
    queue = new MailQueueService(mail as unknown as MailService, prisma as PrismaService, config, jobs as unknown as JobQueue);
    queue.onModuleInit();
  });

  const otpParams = {
    to: 'a@x.vn',
    fullName: 'An',
    otp: '123456',
    roleName: 'Học viên',
    type: OtpType.REGISTER_VERIFY,
    expiresInMinutes: 5,
    otpId: 5n,
    expiresAt: new Date('2026-11-30T10:05:00.000Z'),
  };

  it('OTP: xếp hàng mail.send với ít lần thử, khóa chống trùng theo mã; mã OTP KHÔNG lưu dạng rõ', async () => {
    await expect(queue.sendOtp(otpParams)).resolves.toEqual({ queued: true });
    expect(mail.assertConfigured).toHaveBeenCalled();
    const [input] = jobs.enqueue.mock.calls[0];
    expect(input).toMatchObject({ queue: 'mail', type: MAIL_SEND_JOB, maxAttempts: 3, dedupeKey: `${MAIL_SEND_JOB}:otp:5` });
    expect(input.payload).toMatchObject({ template: 'otp', otpId: '5', expiresAt: '2026-11-30T10:05:00.000Z' });
    expect(JSON.stringify(input.payload)).not.toContain('123456');
    expect(queue.open(input.payload.secret)).toBe('123456');
  });

  it('OTP: chưa cấu hình gửi email → lỗi ngay, không xếp hàng', async () => {
    mail.assertConfigured.mockImplementation(() => {
      throw new MailDeliveryError('chưa sẵn sàng', true);
    });
    await expect(queue.sendOtp(otpParams)).rejects.toBeInstanceOf(MailDeliveryError);
    expect(jobs.enqueue).not.toHaveBeenCalled();
  });

  it('handler OTP: gửi đúng mã, xong thì vô hiệu các mã cũ cùng loại', async () => {
    await queue.sendOtp(otpParams);
    const payload = jobs.enqueue.mock.calls[0][0].payload;
    await expect(handler(ctx(payload))).resolves.toEqual({ messageId: 'm1' });
    expect(mail.sendOtpEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@x.vn', otp: '123456', expiresInMinutes: 5 }));
    expect(prisma.otp.updateMany).toHaveBeenCalledWith({
      where: { email: 'a@x.vn', type: OtpType.REGISTER_VERIFY, consumedAt: null, id: { not: 5n } },
      data: { consumedAt: expect.any(Date) },
    });
  });

  it('handler OTP: mã đã bị thay / đã dùng → bỏ qua; mã đã hết hạn → dừng hẳn (không thử lại)', async () => {
    await queue.sendOtp(otpParams);
    const payload = jobs.enqueue.mock.calls[0][0].payload;
    prisma.otp.findUnique.mockResolvedValueOnce(null);
    await expect(handler(ctx(payload))).resolves.toEqual({ skipped: 'otp-inactive' });
    prisma.otp.findUnique.mockResolvedValueOnce({ id: 5n, consumedAt: null, expiresAt: new Date(Date.now() - 1) });
    await expect(handler(ctx(payload))).rejects.toBeInstanceOf(PermanentJobError);
    expect(mail.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('handler OTP: lỗi thoáng qua → ném để thử lại; lần cuối vẫn lỗi → xóa mã mới (người dùng yêu cầu lại được ngay)', async () => {
    await queue.sendOtp(otpParams);
    const payload = jobs.enqueue.mock.calls[0][0].payload;
    mail.sendOtpEmail.mockRejectedValue(new MailDeliveryError('mạng', false));
    await expect(handler(ctx(payload, 1, 3))).rejects.toBeInstanceOf(MailDeliveryError);
    expect(prisma.otp.deleteMany).not.toHaveBeenCalled();
    await expect(handler(ctx(payload, 3, 3))).rejects.toBeInstanceOf(MailDeliveryError);
    expect(prisma.otp.deleteMany).toHaveBeenCalledWith({ where: { id: 5n, consumedAt: null } });
  });

  it('handler: lỗi vĩnh viễn của nhà cung cấp (địa chỉ sai…) → PermanentJobError', async () => {
    mail.sendNoticeEmail.mockRejectedValue(new MailDeliveryError('địa chỉ sai', true));
    await expect(
      handler(ctx({ template: 'notice', to: 'x', subject: 's', content: { fullName: 'A', heading: 'h', paragraphs: [] } })),
    ).rejects.toBeInstanceOf(PermanentJobError);
  });

  it('notice có giá trị nhạy cảm: xếp hàng trong tx, giá trị mã hóa, điền lại lúc gửi', async () => {
    const content = { fullName: 'A', heading: 'h', paragraphs: ['p'], highlight: { label: 'Mật khẩu tạm', value: 'Secret#123' } };
    await queue.sendNotice({ to: 'a@x.vn', subject: 's', content }, { tx, secret: 'Secret#123' });
    const [input, usedTx] = jobs.enqueue.mock.calls[0];
    expect(usedTx).toBe(tx);
    expect(input.maxAttempts).toBe(5);
    expect(JSON.stringify(input.payload)).not.toContain('Secret#123');
    await handler(ctx(input.payload));
    expect(mail.sendNoticeEmail).toHaveBeenCalledWith({
      to: 'a@x.vn',
      subject: 's',
      content: { ...content, highlight: { label: 'Mật khẩu tạm', value: 'Secret#123' } },
    });
  });

  it('không có hàng đợi → gửi trực tiếp như trước', async () => {
    const direct = new MailQueueService(mail as unknown as MailService, prisma as PrismaService, config);
    await expect(direct.sendOtp(otpParams)).resolves.toEqual({ queued: false });
    expect(mail.sendOtpEmail).toHaveBeenCalledWith(expect.objectContaining({ otp: '123456' }));
  });
});

describe('AccountNoticeService với hàng đợi (CS-34)', () => {
  it('email "để biết" đi qua hàng đợi; lỗi xếp hàng không ném ra ngoài', async () => {
    const queue = { queued: true, sendNotice: vi.fn().mockRejectedValue(new Error('db down')) };
    const mail = { sendNoticeEmail: vi.fn(), assertConfigured: vi.fn() };
    const svc = new AccountNoticeService(mail as never, queue as never);
    expect(() => svc.notifyAccountLocked({ email: 'a@x.vn', fullName: 'A' }, 'vi phạm')).not.toThrow();
    await Promise.resolve();
    expect(queue.sendNotice).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@x.vn', subject: 'Tài khoản EduHub của bạn đã bị khóa' }));
    expect(mail.sendNoticeEmail).not.toHaveBeenCalled();
  });

  it('mật khẩu tạm: kiểm tra đã cấu hình email rồi xếp hàng trong tx của nơi gọi', async () => {
    const queue = { queued: true, sendNotice: vi.fn().mockResolvedValue({ queued: true }) };
    const mail = { sendNoticeEmail: vi.fn(), assertConfigured: vi.fn() };
    const svc = new AccountNoticeService(mail as never, queue as never);
    const tx = { marker: 1 } as never;
    await svc.sendTemporaryPassword({ email: 'a@x.vn', fullName: 'A', roleLabel: 'Học viên' }, 'Tmp#1', 'INVITE', tx);
    expect(mail.assertConfigured).toHaveBeenCalled();
    expect(queue.sendNotice).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@x.vn' }), { tx, secret: 'Tmp#1' });

    mail.assertConfigured.mockImplementation(() => {
      throw new MailDeliveryError('chưa sẵn sàng', true);
    });
    await expect(
      svc.sendTemporaryPassword({ email: 'a@x.vn', fullName: 'A', roleLabel: 'Học viên' }, 'Tmp#1', 'RESET', tx),
    ).rejects.toBeInstanceOf(MailDeliveryError);
  });
});
