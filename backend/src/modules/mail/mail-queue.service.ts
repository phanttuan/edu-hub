import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { OtpType } from '../../generated/prisma/enums.js';
import { JobQueue, PermanentJobError, type JobContext, type JobPayload } from '../../common/jobs/job-queue.js';
import { MailDeliveryError, MailService } from './mail.service.js';
import type { NoticeEmailParams } from './templates/notice-email.template.js';

/** Loại việc gửi email trên hàng đợi `mail` (NC-A3) */
export const MAIL_SEND_JOB = 'mail.send';
/** Email "để biết" (đổi mật khẩu, khóa tài khoản…): thử lại nhiều lần, giãn cách do hàng đợi đảm nhận */
const NOTICE_MAX_ATTEMPTS = 5;
/** OTP: mã chỉ sống vài phút nên thử lại ít lần; quá hạn mã thì dừng hẳn */
const OTP_MAX_ATTEMPTS = 3;

type NoticeContent = Omit<NoticeEmailParams, 'logoUrl'>;

interface OtpMailPayload extends JobPayload {
  template: 'otp';
  to: string;
  fullName: string;
  roleName: string;
  otpType: OtpType;
  expiresInMinutes: number;
  /** Bản ghi OTP — không còn hiệu lực (đã dùng / đã thay) thì không gửi */
  otpId: string;
  expiresAt: string;
  /** Mã OTP đã mã hóa (AES-256-GCM), không lưu dạng rõ trong bảng việc nền */
  secret: string;
}

interface NoticeMailPayload extends JobPayload {
  template: 'notice';
  to: string;
  subject: string;
  content: NoticeContent;
  /** Giá trị nhạy cảm (mật khẩu tạm) đã mã hóa — điền vào `content.highlight.value` lúc gửi */
  secret?: string;
}

type MailJobPayload = OtpMailPayload | NoticeMailPayload;

/**
 * Gửi email qua hàng đợi `mail` (NC-A3, CS-34): nhà cung cấp email chậm / lỗi không còn chặn đăng ký hay thao tác chính,
 * email được thử lại có giãn cách. Không có hàng đợi (unit test, chưa cài JobsModule) → gửi trực tiếp như trước.
 * Mã OTP / mật khẩu tạm được mã hóa trong payload bằng khóa suy ra từ `MAIL_PAYLOAD_SECRET` (mặc định: `JWT_SECRET`).
 */
@Injectable()
export class MailQueueService implements OnModuleInit {
  private readonly logger = new Logger(MailQueueService.name);
  private readonly key: Buffer;

  constructor(
    private readonly mail: MailService,
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly jobs?: JobQueue,
  ) {
    const secret =
      config?.get<string>('MAIL_PAYLOAD_SECRET') || config?.get<string>('JWT_SECRET') || config?.get<string>('JWT_ACCESS_SECRET');
    if (!secret) this.logger.warn('Thiếu MAIL_PAYLOAD_SECRET / JWT_SECRET: dùng khóa tạm của tiến trình cho payload email');
    this.key = createHash('sha256')
      .update(`eduhub:mail-payload:${secret ?? randomBytes(32).toString('hex')}`)
      .digest();
  }

  /** true khi email đi qua hàng đợi (ngược lại gửi trực tiếp) */
  get queued(): boolean {
    return Boolean(this.jobs);
  }

  onModuleInit() {
    this.jobs?.registerHandler<MailJobPayload>(MAIL_SEND_JOB, (ctx) => this.handle(ctx));
  }

  /**
   * Xếp hàng email OTP. Chưa cấu hình gửi email → ném lỗi ngay (người dùng đang chờ mã, xếp hàng là vô ích).
   * Việc tự dừng khi mã hết hạn; gửi xong thì các mã cũ cùng loại mới bị vô hiệu; thất bại hẳn thì xóa mã mới
   * để người dùng yêu cầu lại được ngay (CS-49). Không có hàng đợi → gửi trực tiếp (ném lỗi khi gửi lỗi).
   */
  async sendOtp(params: {
    to: string;
    fullName: string;
    otp: string;
    roleName: string;
    type: OtpType;
    expiresInMinutes: number;
    otpId: bigint;
    expiresAt: Date;
  }): Promise<{ queued: boolean }> {
    if (!this.jobs) {
      await this.mail.sendOtpEmail({
        to: params.to,
        fullName: params.fullName,
        otp: params.otp,
        roleName: params.roleName,
        expiresInMinutes: params.expiresInMinutes,
        type: params.type,
      });
      return { queued: false };
    }
    this.mail.assertConfigured();
    await this.jobs.enqueue({
      queue: 'mail',
      type: MAIL_SEND_JOB,
      payload: {
        template: 'otp',
        to: params.to,
        fullName: params.fullName,
        roleName: params.roleName,
        otpType: params.type,
        expiresInMinutes: params.expiresInMinutes,
        otpId: params.otpId.toString(),
        expiresAt: params.expiresAt.toISOString(),
        secret: this.seal(params.otp),
      } satisfies OtpMailPayload,
      dedupeKey: `${MAIL_SEND_JOB}:otp:${params.otpId}`,
      maxAttempts: OTP_MAX_ATTEMPTS,
      priority: 10,
    });
    return { queued: true };
  }

  /**
   * Xếp hàng email thông báo. `tx`: ghi trong giao dịch nghiệp vụ (outbox) — email chỉ đi khi giao dịch commit.
   * `secret`: giá trị nhạy cảm điền vào `content.highlight.value` lúc gửi (không lưu dạng rõ).
   * Không có hàng đợi → gửi trực tiếp (ném lỗi khi gửi lỗi).
   */
  async sendNotice(
    params: { to: string; subject: string; content: NoticeContent },
    options: { tx?: Prisma.TransactionClient; secret?: string; dedupeKey?: string } = {},
  ): Promise<{ queued: boolean }> {
    if (!this.jobs) {
      const content =
        options.secret !== undefined && params.content.highlight
          ? { ...params.content, highlight: { ...params.content.highlight, value: options.secret } }
          : params.content;
      await this.mail.sendNoticeEmail({ ...params, content });
      return { queued: false };
    }
    const content =
      options.secret !== undefined && params.content.highlight
        ? { ...params.content, highlight: { ...params.content.highlight, value: '' } }
        : params.content;
    await this.jobs.enqueue(
      {
        queue: 'mail',
        type: MAIL_SEND_JOB,
        payload: {
          template: 'notice',
          to: params.to,
          subject: params.subject,
          content,
          ...(options.secret !== undefined && { secret: this.seal(options.secret) }),
        } satisfies NoticeMailPayload,
        ...(options.dedupeKey && { dedupeKey: options.dedupeKey }),
        maxAttempts: NOTICE_MAX_ATTEMPTS,
      },
      options.tx,
    );
    return { queued: true };
  }

  // ───────────────────────── Việc nền ─────────────────────────

  private async handle(ctx: JobContext<MailJobPayload>) {
    const payload = ctx.payload;
    return payload.template === 'otp' ? this.handleOtp(payload, ctx) : this.handleNotice(payload);
  }

  private async handleOtp(payload: OtpMailPayload, ctx: JobContext<MailJobPayload>) {
    const otpId = BigInt(payload.otpId);
    const otp = await this.prisma.otp.findUnique({
      where: { id: otpId },
      select: { id: true, email: true, type: true, consumedAt: true, expiresAt: true },
    });
    // Mã đã bị thay / đã dùng / đã dọn → không gửi nữa (không phải lỗi)
    if (!otp || otp.consumedAt) return { skipped: 'otp-inactive' };
    if (otp.expiresAt.getTime() <= Date.now()) {
      throw new PermanentJobError('Mã xác thực đã hết hạn trước khi gửi được email');
    }
    try {
      const sent = await this.mail.sendOtpEmail({
        to: payload.to,
        fullName: payload.fullName,
        otp: this.open(payload.secret),
        roleName: payload.roleName,
        expiresInMinutes: payload.expiresInMinutes,
        type: payload.otpType,
      });
      // Gửi được mã mới rồi mới vô hiệu các mã cũ cùng loại (người dùng vẫn dùng mã cũ khi mã mới gửi lỗi)
      await this.prisma.otp.updateMany({
        where: { email: otp.email, type: otp.type, consumedAt: null, id: { not: otp.id } },
        data: { consumedAt: new Date() },
      });
      return { messageId: sent.messageId ?? null };
    } catch (err) {
      const permanent = err instanceof MailDeliveryError && err.permanent;
      if (permanent || ctx.attempt >= ctx.maxAttempts) {
        // Thất bại hẳn: xóa mã chưa gửi được để không bị chặn 60 giây vì một mã chưa từng nhận (CS-49)
        await this.prisma.otp.deleteMany({ where: { id: otp.id, consumedAt: null } }).catch(() => undefined);
      }
      throw permanent ? new PermanentJobError((err as Error).message) : err;
    }
  }

  private async handleNotice(payload: NoticeMailPayload) {
    const content =
      payload.secret !== undefined && payload.content.highlight
        ? { ...payload.content, highlight: { ...payload.content.highlight, value: this.open(payload.secret) } }
        : payload.content;
    try {
      const sent = await this.mail.sendNoticeEmail({ to: payload.to, subject: payload.subject, content });
      return { messageId: sent.messageId ?? null };
    } catch (err) {
      if (err instanceof MailDeliveryError && err.permanent) throw new PermanentJobError(err.message);
      throw err;
    }
  }

  // ───────────────────────── Mã hóa giá trị nhạy cảm trong payload ─────────────────────────

  /** AES-256-GCM: `iv.tag.ciphertext` (base64url) */
  seal(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
  }

  open(sealed: string): string {
    const [iv, tag, data] = sealed.split('.').map((part) => Buffer.from(part, 'base64url'));
    if (!iv || !tag || !data) throw new PermanentJobError('Payload email không hợp lệ');
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      // Khóa đã đổi (đổi MAIL_PAYLOAD_SECRET / JWT_SECRET) → không giải mã được, thử lại vô ích
      throw new PermanentJobError('Không giải mã được nội dung email (khóa đã thay đổi)');
    }
  }
}
