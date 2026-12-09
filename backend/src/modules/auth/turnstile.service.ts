import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const TURNSTILE_VERIFY_URL =
  'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_TIMEOUT_MS = 8_000;

interface TurnstileVerifyResponse {
  success?: boolean;
  'error-codes'?: string[];
}

/**
 * Xác thực token Cloudflare Turnstile phía máy chủ.
 * Nếu chưa cấu hình TURNSTILE_SECRET_KEY (môi trường phát triển / kiểm thử), tự động bỏ qua.
 */
@Injectable()
export class TurnstileService {
  private readonly logger = new Logger(TurnstileService.name);
  private readonly secretKey: string;

  constructor(private readonly configService: ConfigService) {
    this.secretKey = (
      this.configService.get<string>('TURNSTILE_SECRET_KEY') || ''
    ).trim();
  }

  isEnabled(): boolean {
    return this.secretKey.length > 0;
  }

  async verify(token?: string, remoteIp?: string): Promise<void> {
    if (!this.isEnabled()) {
      return;
    }

    const trimmedToken = typeof token === 'string' ? token.trim() : '';
    if (!trimmedToken) {
      throw new BadRequestException('Vui lòng hoàn tất xác minh bảo mật.');
    }

    const params = new URLSearchParams({
      secret: this.secretKey,
      response: trimmedToken,
    });
    if (remoteIp && remoteIp.trim()) {
      params.set('remoteip', remoteIp.trim());
    }

    let response: Response;
    try {
      response = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(
        `Không kết nối được Cloudflare Turnstile: ${(error as Error)?.message || 'unknown'}`,
      );
      throw new BadRequestException(
        'Không thể xác minh bảo mật lúc này. Vui lòng thử lại.',
      );
    }

    if (!response.ok) {
      this.logger.warn(
        `Cloudflare Turnstile trả mã HTTP ${response.status}`,
      );
      throw new BadRequestException(
        'Không thể xác minh bảo mật lúc này. Vui lòng thử lại.',
      );
    }

    let payload: TurnstileVerifyResponse;
    try {
      payload = (await response.json()) as TurnstileVerifyResponse;
    } catch {
      this.logger.warn('Phản hồi Cloudflare Turnstile không phải JSON hợp lệ');
      throw new BadRequestException(
        'Không thể xác minh bảo mật lúc này. Vui lòng thử lại.',
      );
    }

    if (!payload.success) {
      const codes = Array.isArray(payload['error-codes'])
        ? payload['error-codes'].join(', ')
        : 'unknown';
      this.logger.warn(`Xác minh Cloudflare Turnstile thất bại: ${codes}`);
      throw new BadRequestException(
        'Xác minh bảo mật thất bại hoặc đã hết hạn. Vui lòng thử lại.',
      );
    }
  }
}
