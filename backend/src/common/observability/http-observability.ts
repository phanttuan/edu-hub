import type { NextFunction, Request, Response } from 'express';
import { UNMATCHED_ROUTE, type PromMetricsService } from './prom-metrics.service.js';

/** Đường dẫn vận hành: không ghi log từng lượt gọi (bộ cân bằng tải gọi vài giây một lần) */
export const OPS_PATHS = new Set(['/health', '/ready', '/metrics']);

export function requestPath(req: { originalUrl?: string; url?: string }): string {
  return (req.originalUrl || req.url || '').split('?')[0] || '/';
}

/**
 * Route mẫu của yêu cầu (vd. `/api/v1/courses/:courseId`) — dùng làm nhãn chỉ số thay cho URL thật,
 * tránh mỗi id sinh một chuỗi nhãn mới. Chỉ có sau khi router đã khớp route; không khớp → `unmatched`.
 */
export function routeTemplate(req: Pick<Request, 'baseUrl' | 'route'>): string {
  const path = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof path !== 'string') return UNMATCHED_ROUTE;
  return `${req.baseUrl ?? ''}${path}` || UNMATCHED_ROUTE;
}

/** Middleware Express: đo thời gian xử lý + đếm lỗi theo route mẫu khi phản hồi kết thúc */
export function createHttpMetricsMiddleware(metrics: PromMetricsService) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();
    res.once('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      metrics.observeHttp(req.method, routeTemplate(req), res.statusCode, ms);
    });
    next();
  };
}
