import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/** Thông tin của yêu cầu HTTP hiện tại, dùng để ghi nhật ký mà không phải truyền `req` qua mọi tầng (CS-47) */
export interface RequestContext {
  requestId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

const storage = new AsyncLocalStorage<RequestContext>();

const CONTEXT_KEY = Symbol('requestContext');
type RequestWithContext = Request & { [CONTEXT_KEY]?: RequestContext };

const UUID_RE =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ngữ cảnh của yêu cầu đang chạy; null khi gọi ngoài một yêu cầu HTTP (tác vụ định kỳ, kiểm thử) */
export function currentRequestContext(): RequestContext | null {
  return storage.getStore() ?? null;
}

/**
 * Middleware Express: gán mã yêu cầu (nhận `x-request-id` hợp lệ từ client hoặc tự sinh), IP và trình duyệt,
 * trả lại mã qua header `x-request-id` để đối chiếu log với nhật ký hệ thống.
 */
export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  // main.ts gắn middleware này sớm nhất (nhật ký HTTP dùng chung mã yêu cầu — NC-A6), AuditModule gắn lại sau
  // các bộ đọc body. Lần sau dùng lại đúng ngữ cảnh đã gán: bộ đọc body gọi tiếp qua sự kiện của luồng mạng
  // nên AsyncLocalStorage có thể đã mất ngữ cảnh → khôi phục thay vì sinh mã mới.
  const existing = (req as RequestWithContext)[CONTEXT_KEY];
  if (existing) {
    if (storage.getStore() === existing) return next();
    storage.run(existing, () => next());
    return;
  }
  const incoming = req.header('x-request-id');
  const requestId = incoming && UUID_RE.test(incoming) ? incoming : randomUUID();
  const userAgent = req.header('user-agent');
  const context: RequestContext = {
    requestId,
    ipAddress: (req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null,
    userAgent: userAgent ? userAgent.slice(0, 500) : null,
  };
  (req as RequestWithContext)[CONTEXT_KEY] = context;
  res.setHeader('x-request-id', requestId);
  storage.run(context, () => next());
}
