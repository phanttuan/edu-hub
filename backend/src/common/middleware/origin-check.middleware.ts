import type { NextFunction, Request, Response } from 'express';

/** Phương thức chỉ đọc — không cần chặn CSRF */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Request thay đổi dữ liệu có được phép đi tiếp không, dựa trên header Origin.
 * - Không có Origin: client không phải trình duyệt (curl, supertest, server Next.js gọi /auth/refresh)
 *   → không mượn được cookie của ai → cho qua.
 * - Có Origin (kể cả chuỗi "null" của iframe sandbox / data: URL) mà không thuộc CORS_ORIGINS → chặn.
 */
export function isAllowedRequestOrigin(
  method: string,
  origin: string | undefined,
  allowed: string[],
): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  if (origin === undefined || origin === '') return true;
  return allowed.includes(origin);
}

/**
 * Chống CSRF cho xác thực bằng cookie.
 * Ở production cookie đặt SameSite=None (frontend và API khác site), nên trình duyệt vẫn gửi cookie
 * khi một trang lạ submit form / gọi fetch "simple request" (form-urlencoded, multipart, text/plain)
 * tới API — CORS không chặn được vì loại request này không cần preflight. Mọi trình duyệt hiện đại
 * đều gửi Origin với request POST/PUT/PATCH/DELETE, nên chỉ cần đối chiếu Origin với danh sách cho phép.
 */
export function createOriginCheckMiddleware(allowedOrigins: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (isAllowedRequestOrigin(req.method, req.headers.origin, allowedOrigins)) {
      next();
      return;
    }
    res.status(403).json({
      success: false,
      statusCode: 403,
      message: 'Yêu cầu bị từ chối: nguồn gửi (Origin) không được phép.',
      errors: null,
      timestamp: new Date().toISOString(),
      path: req.originalUrl.split('?')[0],
    });
  };
}
