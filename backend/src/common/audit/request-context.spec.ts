import { describe, expect, it } from 'vitest';
import { currentRequestContext, requestContextMiddleware } from './request-context.js';

function fakeReq(headers: Record<string, string> = {}) {
  return { header: (name: string) => headers[name.toLowerCase()], ip: '10.0.0.1', socket: {} } as never;
}

function fakeRes() {
  const headers: Record<string, string> = {};
  return { headers, setHeader: (k: string, v: string) => (headers[k] = v) } as never as { headers: Record<string, string> };
}

describe('requestContextMiddleware', () => {
  it('generates a request id, exposes it as x-request-id and in the async context', () => {
    const req = fakeReq();
    const res = fakeRes();
    let seen: string | undefined;
    requestContextMiddleware(req, res as never, () => (seen = currentRequestContext()?.requestId));
    expect(seen).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers['x-request-id']).toBe(seen);
  });

  it('reuses the same context when applied twice (main.ts + AuditModule), even after the async context was lost', () => {
    const req = fakeReq();
    const res = fakeRes();
    let first: string | undefined;
    requestContextMiddleware(req, res as never, () => (first = currentRequestContext()?.requestId));
    // Lần thứ hai chạy ngoài ngữ cảnh (như sau bộ đọc body) → khôi phục đúng mã cũ
    let second: string | undefined;
    requestContextMiddleware(req, res as never, () => (second = currentRequestContext()?.requestId));
    expect(second).toBe(first);
    expect(res.headers['x-request-id']).toBe(first);
  });
});
