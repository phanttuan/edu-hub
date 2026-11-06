import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { JwtService } from '@nestjs/jwt';
import type { Namespace, Socket } from 'socket.io';
import { NotificationGateway, readCookie, SOCKET_UNAUTHORIZED } from './notification.gateway.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { UserStatus } from '../../generated/prisma/enums.js';

describe('readCookie', () => {
  it('đọc đúng cookie theo tên, giải mã URL', () => {
    expect(readCookie('a=1; auth_token=abc%2Edef; refresh_token=r', 'auth_token')).toBe('abc.def');
    expect(readCookie('a=1', 'auth_token')).toBeNull();
    expect(readCookie(undefined, 'auth_token')).toBeNull();
  });
});

describe('NotificationGateway', () => {
  let jwt: { verifyAsync: ReturnType<typeof vi.fn> };
  let prisma: { user: { findUnique: ReturnType<typeof vi.fn> } };
  let gateway: NotificationGateway;
  let middleware: (socket: Socket, next: (err?: Error) => void) => void;
  const emit = vi.fn();
  const to = vi.fn(() => ({ emit }));
  const disconnectSockets = vi.fn();
  const inRoom = vi.fn(() => ({ disconnectSockets }));

  function fakeSocket(cookie?: string) {
    return {
      handshake: { headers: { cookie } },
      data: {} as Record<string, unknown>,
      join: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as Socket & { join: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> };
  }

  function runMiddleware(socket: Socket) {
    return new Promise<Error | undefined>((resolve) => middleware(socket, resolve));
  }

  beforeEach(() => {
    jwt = { verifyAsync: vi.fn().mockResolvedValue({ sub: '20', exp: Math.floor(Date.now() / 1000) + 600 }) };
    prisma = { user: { findUnique: vi.fn().mockResolvedValue({ id: 20n, status: UserStatus.ACTIVE }) } };
    const config = { get: vi.fn().mockReturnValue('secret'), getOrThrow: vi.fn() };
    gateway = new NotificationGateway(
      jwt as unknown as JwtService,
      config as unknown as ConfigService,
      prisma as unknown as PrismaService,
    );
    const namespace = { use: vi.fn((fn) => (middleware = fn)), to, in: inRoom } as unknown as Namespace;
    gateway.afterInit(namespace);
    (gateway as unknown as { server: Namespace }).server = namespace;
  });

  afterEach(() => vi.useRealTimers());

  it('cookie auth_token hợp lệ → vào room riêng user:<id>', async () => {
    const socket = fakeSocket('auth_token=tok');
    expect(await runMiddleware(socket)).toBeUndefined();
    expect(jwt.verifyAsync).toHaveBeenCalledWith('tok', { secret: 'secret' });

    await gateway.handleConnection(socket);
    expect(socket.join).toHaveBeenCalledWith('user:20');
    gateway.handleDisconnect(socket);
  });

  it('không có cookie / token sai / tài khoản bị khóa → từ chối bắt tay', async () => {
    expect((await runMiddleware(fakeSocket()))?.message).toBe(SOCKET_UNAUTHORIZED);

    jwt.verifyAsync.mockRejectedValueOnce(new Error('jwt expired'));
    expect((await runMiddleware(fakeSocket('auth_token=old')))?.message).toBe(SOCKET_UNAUTHORIZED);

    prisma.user.findUnique.mockResolvedValueOnce({ id: 20n, status: UserStatus.LOCKED });
    expect((await runMiddleware(fakeSocket('auth_token=tok')))?.message).toBe(SOCKET_UNAUTHORIZED);
  });

  it('access token hết hạn → server tự ngắt kết nối để client làm mới phiên', async () => {
    vi.useFakeTimers();
    jwt.verifyAsync.mockResolvedValueOnce({ sub: '20', exp: Math.floor(Date.now() / 1000) + 5 });
    const socket = fakeSocket('auth_token=tok');
    await runMiddleware(socket);

    vi.advanceTimersByTime(4000);
    expect(socket.disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('disconnectUser ngắt mọi socket trong room của người dùng', () => {
    gateway.disconnectUser(20n);
    expect(inRoom).toHaveBeenCalledWith('user:20');
    expect(disconnectSockets).toHaveBeenCalledWith(true);
  });

  it('emitToUser chỉ phát vào room của đúng người nhận', () => {
    gateway.emitToUser(21n, 'notification:new', { id: '1' });
    expect(to).toHaveBeenCalledWith('user:21');
    expect(emit).toHaveBeenCalledWith('notification:new', { id: '1' });
  });
});
