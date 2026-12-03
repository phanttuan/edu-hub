import { describe, expect, it } from 'vitest';
import { captureServerError, initSentry, isSentryEnabled, scrubEvent } from './sentry.js';

describe('Sentry (NC-A6)', () => {
  it('stays disabled without SENTRY_DSN and capture is a no-op', () => {
    expect(initSentry({ dsn: '  ' })).toBe(false);
    expect(isSentryEnabled()).toBe(false);
    expect(() => captureServerError(new Error('x'), { requestId: 'r', userId: 1n })).not.toThrow();
  });

  it('strips headers, cookies, body, query string and every user field except id', () => {
    const event = scrubEvent({
      type: undefined,
      request: {
        url: 'https://api.example.com/api/v1/auth/reset?token=abc',
        headers: { authorization: 'Bearer x', cookie: 'auth_token=y' },
        cookies: { auth_token: 'y' },
        data: { password: 'Secret123' },
        query_string: 'token=abc',
      },
      user: { id: '42', email: 'gv@truong.edu.vn', ip_address: '1.2.3.4' },
    });
    expect(event.request).toEqual({ url: 'https://api.example.com/api/v1/auth/reset' });
    expect(event.user).toEqual({ id: '42' });
  });
});
