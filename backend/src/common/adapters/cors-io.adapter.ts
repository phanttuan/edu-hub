import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { ServerOptions } from 'socket.io';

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
  constructor(
    app: INestApplicationContext,
    private readonly corsOrigins: string[],
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>) {
    const merged: Partial<ServerOptions> = {
      ...options,
      cors: { origin: this.corsOrigins, credentials: true },
      allowRequest: (req, callback) => callback(null, isAllowedSocketOrigin(req.headers.origin, this.corsOrigins)),
    };
    return super.createIOServer(port, merged as ServerOptions);
  }
}
