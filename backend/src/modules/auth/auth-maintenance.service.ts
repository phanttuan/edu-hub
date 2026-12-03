import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { deleteInBatches } from '../notification/batch-delete.js';

const HOUR_MS = 60 * 60_000;
/** Giữ OTP đã hết hạn thêm 1 ngày (đủ cho kiểm tra thời gian chờ / khóa 15 phút), sau đó xóa */
const OTP_RETENTION_MS = 24 * HOUR_MS;
/** Khóa tác vụ định kỳ: đủ dài cho lượt dọn lớn nhất */
const LOCK_TTL_MS = 10 * 60_000;

/**
 * Dọn bảng xác thực định kỳ (CS-49, CS-66, NC-A5):
 * - refresh_tokens: xóa bản ghi đã hết hạn — gồm cả bản đã thu hồi: bản thu hồi được giữ tới khi hết hạn để phát hiện
 *   token bị dùng lại (CS-44); sau khi hết hạn thì JWT cũng không còn hợp lệ nên không cần nữa.
 * - otps: xóa mã đã hết hạn quá 1 ngày và không còn trong thời gian khóa.
 * Chạy mỗi giờ, chỉ một máy chủ chạy mỗi lượt (NC-A4); xóa theo lô 5.000 dòng để không khóa bảng lâu.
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
    const result = await this.locks.runExclusive('auth-maintenance', LOCK_TTL_MS, () => this.cleanup(now));
    return result ?? { refreshTokens: 0, otps: 0 };
  }

  async cleanup(now = new Date()): Promise<{ refreshTokens: number; otps: number }> {
    let refreshTokens = 0;
    let otps = 0;
    try {
      const where = { expiresAt: { lt: now } };
      refreshTokens = await deleteInBatches(
        async (take) => (await this.prisma.refreshToken.findMany({ where, select: { id: true }, take })).map((r) => r.id),
        async (ids) => (await this.prisma.refreshToken.deleteMany({ where: { id: { in: ids } } })).count,
      );
    } catch (err) {
      this.logger.warn(`Không dọn được refresh token hết hạn: ${(err as Error).message}`);
    }
    try {
      const where = {
        expiresAt: { lt: new Date(now.getTime() - OTP_RETENTION_MS) },
        OR: [{ blockedUntil: null }, { blockedUntil: { lt: now } }],
      };
      otps = await deleteInBatches(
        async (take) => (await this.prisma.otp.findMany({ where, select: { id: true }, take })).map((r) => r.id),
        async (ids) => (await this.prisma.otp.deleteMany({ where: { id: { in: ids } } })).count,
      );
    } catch (err) {
      this.logger.warn(`Không dọn được mã OTP hết hạn: ${(err as Error).message}`);
    }
    if (refreshTokens || otps) {
      this.logger.log(`AUTH_MAINTENANCE refreshTokens=${refreshTokens} otps=${otps}`);
    }
    return { refreshTokens, otps };
  }
}
