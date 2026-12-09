import { timingSafeEqual } from 'node:crypto';
import { Controller, Get, NotFoundException, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { PromMetricsService } from '../../common/observability/prom-metrics.service.js';

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Quyền đọc `/metrics`: có METRICS_TOKEN → bắt buộc `Authorization: Bearer <token>`;
 * chưa đặt token → mở khi phát triển, ẩn hẳn (404) ở production để không lộ thông tin vận hành.
 */
export function metricsAccess(
  authorization: string | undefined,
  token: string | undefined,
  isProduction: boolean,
): 'ok' | 'unauthorized' | 'hidden' {
  const expected = token?.trim();
  if (!expected) return isProduction ? 'hidden' : 'ok';
  const provided = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : '';
  return provided && sameSecret(provided, expected) ? 'ok' : 'unauthorized';
}

/** Chỉ số Prometheus (NC-A6) — `GET /metrics`, nằm ngoài tiền tố API, không tính rate-limit */
@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('metrics')
export class MetricsController {
  constructor(
    private readonly metrics: PromMetricsService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  async scrape(@Req() req: Request, @Res() res: Response) {
    const access = metricsAccess(
      req.headers.authorization,
      this.config.get<string>('METRICS_TOKEN'),
      this.config.get<string>('NODE_ENV') === 'production',
    );
    if (access === 'hidden') throw new NotFoundException('Không tìm thấy đường dẫn');
    if (access === 'unauthorized') throw new UnauthorizedException('Thiếu hoặc sai mã truy cập chỉ số');
    res.setHeader('Content-Type', this.metrics.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(await this.metrics.render());
  }
}
