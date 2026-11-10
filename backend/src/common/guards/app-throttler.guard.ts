import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard } from '@nestjs/throttler';

interface TrackedRequest {
  ip?: string;
  headers?: { authorization?: string };
  cookies?: Record<string, string | undefined>;
}

/**
 * Bộ đếm rate-limit toàn cục. Mặc định @nestjs/throttler đếm theo IP: cả một phòng máy / ký túc xá đi chung
 * một IP (NAT) sẽ dùng chung hạn mức và chặn lẫn nhau, còn một tài khoản đổi IP thì né được.
 * Ở đây: request mang access token HỢP LỆ (đã kiểm chữ ký) được đếm theo người dùng; còn lại đếm theo IP.
 * Token giả không qua được bước kiểm chữ ký nên không thể dùng để tách bộ đếm.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  @Inject(JwtService) private readonly jwt!: JwtService;
  @Inject(ConfigService) private readonly config!: ConfigService;

  protected async getTracker(req: TrackedRequest): Promise<string> {
    const userId = await this.verifiedUserId(req);
    return userId ? `user:${userId}` : (req.ip ?? 'unknown');
  }

  private async verifiedUserId(req: TrackedRequest): Promise<string | null> {
    const header = req.headers?.authorization;
    const token = header?.startsWith('Bearer ')
      ? header.substring(7).trim()
      : (req.cookies?.['auth_token'] || req.cookies?.['access_token'])?.trim();
    if (!token) return null;
    const secret = this.config.get<string>('JWT_SECRET') || this.config.get<string>('JWT_ACCESS_SECRET');
    if (!secret) return null;
    try {
      const payload = await this.jwt.verifyAsync<{ sub?: unknown; id?: unknown }>(token, { secret });
      const id = payload.sub ?? payload.id;
      return typeof id === 'string' || typeof id === 'number' ? String(id) : null;
    } catch {
      return null; // token hỏng / hết hạn → đếm theo IP như khách
    }
  }
}
