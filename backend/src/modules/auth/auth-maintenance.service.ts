import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';

const HOUR_MS = 60 * 60_000;
/** Giữ OTP đã hết hạn thêm 1 ngày (đủ cho kiểm tra thời gian chờ / khóa 15 phút), sau đó xóa */
const OTP_RETENTION_MS = 24 * HOUR_MS;

/**
 * Dọn bảng xác thực định kỳ (CS-49, CS-66):
 * - refresh_tokens: xóa bản ghi đã hết hạn (bản ghi đã thu hồi được giữ tới khi hết hạn để phát hiện token
 *   bị dùng lại — CS-44; sau khi hết hạn thì JWT cũng không còn hợp lệ nên không cần nữa).
 * - otps: xóa mã đã hết hạn quá 1 ngày và không còn trong thời gian khóa.
 * Chạy mỗi giờ; có Redis thì chỉ một instance chạy mỗi lượt (xóa vốn idempotent, khóa chỉ để đỡ việc thừa).
 */
@Injectable()
export class AuthMaintenanceService {
  private readonly logger = new Logger(AuthMaintenanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly locks: RedisLockService,
  ) {}

  @Cron('23 * * * *', { waitForCompletion: true })
  async run(now = new Date()): Promise<{ refreshTokens: number; otps: number }> {
    const token = await this.locks.tryAcquire('auth-maintenance', 10 * 60_000);
    if (!token) return { refreshTokens: 0, otps: 0 };
    try {
      return await this.cleanup(now);
    } finally {
      await this.locks.release('auth-maintenance', token);
    }
  }

  async cleanup(now = new Date()): Promise<{ refreshTokens: number; otps: number }> {
    let refreshTokens = 0;
    let otps = 0;
    try {
      ({ count: refreshTokens } = await this.prisma.refreshToken.deleteMany({
        where: { expiresAt: { lt: now } },
      }));
    } catch (err) {
      this.logger.warn(`Không dọn được refresh token hết hạn: ${(err as Error).message}`);
    }
    try {
      ({ count: otps } = await this.prisma.otp.deleteMany({
        where: {
          expiresAt: { lt: new Date(now.getTime() - OTP_RETENTION_MS) },
          OR: [{ blockedUntil: null }, { blockedUntil: { lt: now } }],
        },
      }));
    } catch (err) {
      this.logger.warn(`Không dọn được mã OTP hết hạn: ${(err as Error).message}`);
    }
    if (refreshTokens || otps) {
      this.logger.log(`AUTH_MAINTENANCE refreshTokens=${refreshTokens} otps=${otps}`);
    }
    return { refreshTokens, otps };
  }
}
