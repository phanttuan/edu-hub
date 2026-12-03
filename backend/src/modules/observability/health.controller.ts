import { Controller, Get, Inject, Optional, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import { Public } from '../../common/decorators/public.decorator.js';
import { REDIS_CLIENT } from '../../common/redis/redis.constants.js';
import { PrismaService } from '../../database/prisma.service.js';

/** Thời gian chờ tối đa mỗi phép kiểm tra — bộ cân bằng tải cần câu trả lời nhanh, không treo theo DB */
export const READY_CHECK_TIMEOUT_MS = 2_000;

export type CheckResult = { status: 'ok' | 'error' | 'skipped'; latencyMs?: number };

/** Chạy một phép kiểm tra có giới hạn thời gian; không bao giờ ném lỗi, không trả chi tiết lỗi ra ngoài */
export async function runCheck(fn: () => Promise<unknown>, timeoutMs = READY_CHECK_TIMEOUT_MS): Promise<CheckResult> {
  const start = Date.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
        timer.unref();
      }),
    ]);
    return { status: 'ok', latencyMs: Date.now() - start };
  } catch {
    return { status: 'error', latencyMs: Date.now() - start };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Điểm kiểm tra sức khỏe (NC-A6) — nằm NGOÀI tiền tố API (`/health`, `/ready`), công khai, không tính rate-limit,
 * không ghi nhật ký từng lượt gọi. Trả JSON thô (không qua TransformInterceptor) để công cụ giám sát đọc trực tiếp.
 * - `/health` (liveness): tiến trình còn phục vụ được → luôn 200.
 * - `/ready` (readiness): cơ sở dữ liệu trả lời `SELECT 1`, và Redis trả lời PING nếu đã cấu hình → 200; lỗi → 503
 *   (bộ cân bằng tải ngừng chuyển yêu cầu tới instance này cho tới khi hồi phục).
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null = null,
  ) {}

  @Get('health')
  health(@Res() res: Response) {
    res.status(200).json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()) });
  }

  @Get('ready')
  async ready(@Res() res: Response) {
    const [database, redis] = await Promise.all([
      runCheck(() => this.prisma.$queryRaw`SELECT 1`),
      this.redis ? runCheck(() => this.redis!.ping()) : Promise.resolve<CheckResult>({ status: 'skipped' }),
    ]);
    const ok = database.status === 'ok' && redis.status !== 'error';
    res
      .status(ok ? 200 : 503)
      .setHeader('Cache-Control', 'no-store')
      .json({ status: ok ? 'ok' : 'error', checks: { database, redis } });
  }
}
