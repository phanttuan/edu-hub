import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import { generateOtpEmailHtml } from './templates/otp-email.template.js';
import { generateNoticeEmailHtml, type NoticeEmailParams } from './templates/notice-email.template.js';
import { OtpType } from '../../generated/prisma/enums.js';

const DEFAULT_LOGO_URL = 'https://files.catbox.moe/27b245.png';

const NOT_READY_MESSAGE = 'Hệ thống gửi email tạm thời chưa sẵn sàng. Vui lòng thử lại sau hoặc liên hệ quản trị viên.';
const SEND_FAILED_MESSAGE = 'Không thể gửi email lúc này. Vui lòng kiểm tra lại địa chỉ email hoặc thử lại sau.';

/**
 * Lỗi gửi email. `permanent`: thử lại vô ích (chưa cấu hình, địa chỉ / tham số sai) — hàng đợi `mail` dừng ngay;
 * ngược lại (mạng, giới hạn tần suất, lỗi phía nhà cung cấp) thì thử lại có giãn cách (NC-A3).
 */
export class MailDeliveryError extends BadRequestException {
  constructor(
    message: string,
    readonly permanent: boolean,
  ) {
    super(message);
  }
}

/** Mã lỗi Resend mà gửi lại cũng không thành công */
const PERMANENT_RESEND_ERRORS = /validation|invalid|missing|not_found|restricted|forbidden|unauthorized/i;

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private resend: Resend | null = null;
  private readonly emailFrom: string;

  constructor(private readonly configService: ConfigService) {
    const apiKey = this.configService.get<string>('RESEND_API_KEY');
    this.emailFrom =
      this.configService.get<string>('EMAIL_FROM') ||
      'EduHub <onboarding@resend.dev>';

    if (apiKey && apiKey.trim() !== '') {
      this.resend = new Resend(apiKey.trim());
      this.logger.log('✅ Resend Mail Service đã được khởi tạo thành công.');
    } else {
      this.logger.warn(
        '⚠️ Chưa tìm thấy RESEND_API_KEY hợp lệ trong file .env. Hệ thống sẵn sàng gửi mail ngay khi bạn điền key.',
      );
    }
  }

  /** true khi đã cấu hình nhà cung cấp email (RESEND_API_KEY) */
  get isConfigured(): boolean {
    return this.resend !== null;
  }

  /** Báo lỗi ngay khi chưa cấu hình gửi email — dùng trước khi xếp hàng một email người dùng đang chờ (OTP, mật khẩu tạm) */
  assertConfigured(): void {
    if (!this.resend) throw new MailDeliveryError(NOT_READY_MESSAGE, true);
  }

  private get logoUrl(): string {
    return this.configService.get<string>('APP_LOGO_URL') || DEFAULT_LOGO_URL;
  }

  async sendOtpEmail(params: {
    to: string;
    fullName: string;
    otp: string;
    roleName: string;
    expiresInMinutes?: number;
    type?: OtpType;
  }): Promise<{ success: boolean; messageId?: string }> {
    const {
      to,
      fullName,
      otp,
      roleName,
      expiresInMinutes = 5,
      type = OtpType.REGISTER_VERIFY,
    } = params;

    // Tuyệt đối không ghi log mã OTP hay thông tin nhạy cảm ra console
    this.logger.log(`📧 Đang gửi email mã OTP [${type}] tới địa chỉ: <${to}>...`);

    const { subject, preview } = this.getSubjectAndPreview(type, expiresInMinutes);
    const html = generateOtpEmailHtml({
      fullName,
      email: to,
      otp,
      roleName,
      expiresInMinutes,
      type,
      previewText: preview,
      logoUrl: this.logoUrl,
    });
    return this.deliver(to, subject, html, `OTP [${type}]`);
  }

  /**
   * Email thông báo tài khoản (đổi / đặt lại mật khẩu, bị khóa, được mời...).
   * Ném BadRequestException khi không gửi được — nơi gọi tự quyết định nuốt lỗi hay báo người dùng.
   */
  async sendNoticeEmail(params: {
    to: string;
    subject: string;
    content: Omit<NoticeEmailParams, 'logoUrl'>;
  }): Promise<{ success: boolean; messageId?: string }> {
    const html = generateNoticeEmailHtml({ ...params.content, logoUrl: this.logoUrl });
    return this.deliver(params.to, params.subject, html, 'thông báo');
  }

  private async deliver(
    to: string,
    subject: string,
    html: string,
    kind: string,
  ): Promise<{ success: boolean; messageId?: string }> {
    if (!this.resend) {
      this.logger.error(
        'Hệ thống gửi email chưa được cấu hình khóa RESEND_API_KEY trong file .env. Vui lòng kiểm tra lại cấu hình.',
      );
      throw new MailDeliveryError(NOT_READY_MESSAGE, true);
    }

    try {
      const data = await this.resend.emails.send({ from: this.emailFrom, to, subject, html });

      if (data.error) {
        // Chi tiết lỗi (domain chưa xác thực, API key, ...) chỉ ghi log server, không trả cho client
        this.logger.error(
          `Lỗi từ Resend API khi gửi mail ${kind} tới <${to}>: [${data.error.name}] ${data.error.message}`,
        );
        throw new MailDeliveryError(SEND_FAILED_MESSAGE, PERMANENT_RESEND_ERRORS.test(String(data.error.name)));
      }

      this.logger.log(`✅ Email ${kind} đã được gửi thành công tới: <${to}> (ID: ${data.data?.id})`);
      return { success: true, messageId: data.data?.id };
    } catch (err: any) {
      if (err instanceof BadRequestException) {
        throw err;
      }
      this.logger.error(`Ngoại lệ khi gửi email qua Resend: ${err.message}`, err.stack);
      // Lỗi mạng / ngoại lệ không rõ → thử lại được
      throw new MailDeliveryError(SEND_FAILED_MESSAGE, false);
    }
  }

  /**
   * Tiêu đề và đoạn xem trước của email OTP. KHÔNG chứa mã (CS-49): tiêu đề và đoạn xem trước hiện ngay
   * trên màn hình khóa điện thoại / danh sách hộp thư, ai đứng cạnh cũng đọc được.
   */
  private getSubjectAndPreview(
    type: OtpType,
    expiresInMinutes: number,
  ): { subject: string; preview: string } {
    switch (type) {
      case OtpType.REGISTER_VERIFY:
        return {
          subject: 'Mã xác thực đăng ký tài khoản EduHub',
          preview: `Mã xác thực đăng ký tài khoản EduHub của bạn có hiệu lực trong ${expiresInMinutes} phút. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.`,
        };
      case OtpType.PASSWORD_RESET:
        return {
          subject: 'Mã đặt lại mật khẩu EduHub',
          preview: `Mã đặt lại mật khẩu tài khoản EduHub của bạn có hiệu lực trong ${expiresInMinutes} phút.`,
        };
      case OtpType.CHANGE_EMAIL:
        return {
          subject: 'Mã xác nhận đổi email EduHub',
          preview: `Mã xác nhận thay đổi email tài khoản EduHub có hiệu lực trong ${expiresInMinutes} phút.`,
        };
      case OtpType.TWO_FACTOR_AUTH:
        return {
          subject: 'Mã bảo mật đăng nhập EduHub',
          preview: `Mã xác thực bảo mật hai bước có hiệu lực trong ${expiresInMinutes} phút.`,
        };
      default:
        return {
          subject: 'Mã xác thực EduHub',
          preview: `Mã xác thực EduHub của bạn có hiệu lực trong ${expiresInMinutes} phút.`,
        };
    }
  }
}
