import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { TokenRevocationService } from '../../common/redis/token-revocation.service.js';
import { UserStatus } from '../../generated/prisma/enums.js';
import { userRoom } from './notification.constants.js';

/** Lỗi bắt tay trả cho client — client làm mới phiên rồi kết nối lại */
export const SOCKET_UNAUTHORIZED = 'UNAUTHORIZED';

interface SocketData {
  userId?: string;
  expiryTimer?: ReturnType<typeof setTimeout>;
}

/** Đọc một cookie từ header Cookie của yêu cầu bắt tay WebSocket */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Kênh realtime của thông báo (FR-EDU-107).
 * - Xác thực bằng cookie HttpOnly auth_token như REST; tài khoản bị khóa không kết nối được.
 * - Mỗi người dùng vào room riêng `user:<id>` → chỉ nhận thông báo của chính mình (BR-EDU-209).
 * - Ngắt kết nối khi access token hết hạn; client làm mới phiên rồi kết nối lại bằng token mới.
 * - Chỉ đẩy dữ liệu một chiều server → client; mọi thao tác ghi đi qua REST có kiểm tra quyền.
 */
@WebSocketGateway({ namespace: '/notifications' })
export class NotificationGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(NotificationGateway.name);

  @WebSocketServer()
  private readonly server?: Namespace;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    @Optional() private readonly revocation?: TokenRevocationService,
  ) {}

  afterInit(namespace: Namespace) {
    namespace.use((socket, next) => {
      this.authenticate(socket)
        .then(() => next())
        .catch(() => next(new Error(SOCKET_UNAUTHORIZED)));
    });
  }

  async handleConnection(socket: Socket) {
    const data = socket.data as SocketData;
    if (!data.userId) {
      socket.disconnect(true);
      return;
    }
    await socket.join(userRoom(data.userId));
  }

  handleDisconnect(socket: Socket) {
    const data = socket.data as SocketData;
    if (data.expiryTimer) clearTimeout(data.expiryTimer);
  }

  /** Ngắt mọi kết nối của một người dùng (đăng xuất) — client chỉ nối lại được nếu còn phiên hợp lệ */
  disconnectUser(userId: bigint | string) {
    this.server?.in(userRoom(userId)).disconnectSockets(true);
  }

  /** Đẩy sự kiện tới mọi kết nối (tab / thiết bị) của một người dùng; người đó offline thì bỏ qua */
  emitToUser(userId: bigint | string, event: string, payload: unknown) {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  private async authenticate(socket: Socket) {
    const token =
      readCookie(socket.handshake.headers.cookie, 'auth_token') ??
      readCookie(socket.handshake.headers.cookie, 'access_token');
    if (!token) throw new Error('missing token');

    const secret =
      this.configService.get<string>('JWT_SECRET') || this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const payload = await this.jwtService.verifyAsync<{ sub?: string; exp?: number; iat?: number }>(token, { secret });
    if (!payload?.sub || !/^[1-9]\d*$/.test(payload.sub)) throw new Error('invalid subject');
    // Token đã bị thu hồi khi đăng xuất → không cho nối lại bằng token cũ
    if (this.revocation && (await this.revocation.isRevoked(token, payload))) throw new Error('token revoked');

    const user = await this.prisma.user.findUnique({
      where: { id: BigInt(payload.sub) },
      select: { id: true, status: true },
    });
    if (!user || user.status === UserStatus.LOCKED) throw new Error('user unavailable');

    const data = socket.data as SocketData;
    data.userId = user.id.toString();
    if (payload.exp) {
      const msLeft = payload.exp * 1000 - Date.now();
      // setTimeout tối đa ~24,8 ngày (2^31-1 ms); vượt quá sẽ bị kẹp về ~1 ms → ngắt ngay và lặp vô hạn
      const MAX_TIMEOUT_MS = 2 ** 31 - 1;
      data.expiryTimer = setTimeout(() => socket.disconnect(true), Math.min(Math.max(msLeft, 0), MAX_TIMEOUT_MS));
    }
  }
}
