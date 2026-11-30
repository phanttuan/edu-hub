import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { TurnstileService } from './turnstile.service.js';

function makeService(secretKey?: string) {
  const config: any = {
    get: (key: string) => (key === 'TURNSTILE_SECRET_KEY' ? secretKey : undefined),
  };
  return new TurnstileService(config);
}

describe('TurnstileService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('bỏ qua xác minh khi chưa cấu hình TURNSTILE_SECRET_KEY', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const service = makeService(undefined);
    expect(service.isEnabled()).toBe(false);
    await expect(service.verify(undefined, '127.0.0.1')).resolves.toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('từ chối khi đã bật Turnstile nhưng thiếu token', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const service = makeService('secret-key-test');
    expect(service.isEnabled()).toBe(true);
    await expect(service.verify('   ', '127.0.0.1')).rejects.toThrow(
      BadRequestException,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('chấp nhận khi Cloudflare trả success=true và gửi kèm remoteip', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ success: true }), { status: 200 }),
    );
    const service = makeService('secret-key-test');
    await expect(service.verify('valid-token', '203.0.113.10')).resolves.toBeUndefined();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    expect(String(init?.body)).toContain('secret=secret-key-test');
    expect(String(init?.body)).toContain('response=valid-token');
    expect(String(init?.body)).toContain('remoteip=203.0.113.10');
  });

  it('từ chối khi Cloudflare trả success=false', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ success: false, 'error-codes': ['timeout-or-duplicate'] }),
        { status: 200 },
      ),
    );
    const service = makeService('secret-key-test');
    await expect(service.verify('expired-token')).rejects.toThrow(
      'Xác minh bảo mật thất bại hoặc đã hết hạn. Vui lòng thử lại.',
    );
  });

  it('từ chối an toàn (fail-closed) khi lỗi kết nối tới Cloudflare', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network error'));
    const service = makeService('secret-key-test');
    await expect(service.verify('some-token')).rejects.toThrow(
      'Không thể xác minh bảo mật lúc này. Vui lòng thử lại.',
    );
  });
});
