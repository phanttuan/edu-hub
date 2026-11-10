import { describe, expect, it, vi } from 'vitest';
import {
  createOriginCheckMiddleware,
  isAllowedRequestOrigin,
} from './origin-check.middleware.js';

const ALLOWED = ['http://localhost:3000', 'https://app.example.com'];

describe('isAllowedRequestOrigin', () => {
  it('luôn cho qua phương thức chỉ đọc', () => {
    expect(isAllowedRequestOrigin('GET', 'https://evil.com', ALLOWED)).toBe(true);
    expect(isAllowedRequestOrigin('head', 'https://evil.com', ALLOWED)).toBe(true);
    expect(isAllowedRequestOrigin('OPTIONS', 'https://evil.com', ALLOWED)).toBe(true);
  });

  it('cho qua request không có Origin (client không phải trình duyệt)', () => {
    expect(isAllowedRequestOrigin('POST', undefined, ALLOWED)).toBe(true);
    expect(isAllowedRequestOrigin('DELETE', '', ALLOWED)).toBe(true);
  });

  it('cho qua origin nằm trong danh sách', () => {
    expect(isAllowedRequestOrigin('POST', 'http://localhost:3000', ALLOWED)).toBe(true);
    expect(isAllowedRequestOrigin('PATCH', 'https://app.example.com', ALLOWED)).toBe(true);
  });

  it('chặn origin lạ và origin "null"', () => {
    expect(isAllowedRequestOrigin('POST', 'https://evil.com', ALLOWED)).toBe(false);
    expect(isAllowedRequestOrigin('PUT', 'null', ALLOWED)).toBe(false);
    expect(isAllowedRequestOrigin('POST', 'http://localhost:3000.evil.com', ALLOWED)).toBe(false);
  });
});

describe('createOriginCheckMiddleware', () => {
  const run = (method: string, origin?: string) => {
    const middleware = createOriginCheckMiddleware(ALLOWED);
    const json = vi.fn();
    const res = { status: vi.fn(() => ({ json })) };
    const next = vi.fn();
    const req = { method, headers: origin ? { origin } : {}, originalUrl: '/api/v1/courses/join?x=1' };
    middleware(req as never, res as never, next);
    return { res, json, next };
  };

  it('gọi next khi hợp lệ', () => {
    const { next, res } = run('POST', 'http://localhost:3000');
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('trả 403 khi origin lạ, không gọi next', () => {
    const { next, res, json } = run('POST', 'https://evil.com');
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, statusCode: 403, path: '/api/v1/courses/join' }),
    );
  });
});
