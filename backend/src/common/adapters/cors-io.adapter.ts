import { Logger, type INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Chỉ nhận kết nối Socket.IO từ origin được phép.
 * Tùy chọn `cors` của Socket.IO chỉ áp dụng cho HTTP long-polling, bước nâng cấp WebSocket thì không,
 * nên phải tự kiểm tra Origin; nếu không, một trang web lạ có thể mở WebSocket bằng cookie đăng nhập
 * của người dùng (Cross-Site WebSocket Hijacking) và đọc thông báo của họ.
 * Không có Origin = client không phải trình duyệt (không mượn được cookie của ai) → cho qua.
 */
export function isAllowedSocketOrigin(origin: string | undefined, allowed: string[]): boolean {
  return !origin || allowed.includes(origin);
}

/**
 * Socket.IO dùng chung danh sách origin CORS với REST (CORS_ORIGINS) và cho gửi cookie,
 * để kết nối WebSocket xác thực được bằng cookie HttpOnly auth_token.
 */
export class CorsIoAdapter extends IoAdapter {
  // IoAdapter đã có thuộc tính `logger` riêng → đặt tên khác để không đụng
  private readonly wsLogger = new Logger(CorsIoAdapter.name);

  constructor(
    app: INestApplicationContext,
    private readonly corsOrigins: string[],
    /**
     * Có Redis → gắn Redis adapter: chạy nhiều instance thì thông báo phát ở instance A vẫn tới socket
     * đang nối vào instance B (pub/sub). Một instance thì adapter mặc định (trong bộ nhớ) là đủ.
     */
    private readonly redis: Redis | null = null,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>) {
    const merged: Partial<ServerOptions> = {
      ...options,
      cors: { origin: this.corsOrigins, credentials: true },
      allowRequest: (req, callback) => callback(null, isAllowedSocketOrigin(req.headers.origin, this.corsOrigins)),
    };
    const server = super.createIOServer(port, merged as ServerOptions) as Server;

    if (this.redis) {
      // Adapter cần 2 kết nối riêng (publish / subscribe); kết nối subscribe không dùng được cho lệnh khác.
      // Khác client cache (trả lỗi ngay khi mất mạng), hai kết nối này phải XẾP HÀNG lệnh chờ kết nối lại và
      // không bao giờ reject: adapter gọi psubscribe / publish mà không bắt lỗi → một promise bị từ chối
      // (vd. Redis chưa kịp nối lúc khởi động) sẽ làm tiến trình văng vì unhandled rejection.
      const pub = this.redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null });
      const sub = this.redis.duplicate({ enableOfflineQueue: true, maxRetriesPerRequest: null });
      // Bắt buộc có listener 'error' (không thì tiến trình văng); ioredis thử nối lại liên tục nên chỉ cảnh báo 1 lần / phút
      let warned = false;
      const onError = (err: Error & { code?: string }) => {
        if (warned) return;
        warned = true;
        this.wsLogger.warn(`Redis adapter lỗi: ${err.code || err.message || String(err)}`);
        setTimeout(() => (warned = false), 60_000).unref();
      };
      for (const client of [pub, sub]) {
        client.on('error', onError);
        client.on('ready', () => (warned = false));
      }
      server.adapter(createAdapter(pub, sub));
      this.wsLogger.log('Socket.IO dùng Redis adapter (đồng bộ thông báo realtime giữa các instance)');
    }
    return server;
  }
}
