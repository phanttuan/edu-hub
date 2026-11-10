import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service.js';
import { UserRole, UserStatus } from '../../generated/prisma/enums.js';
import type { RequestWithUser, AuthenticatedUser } from '../interfaces/request-with-user.interface.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { ADMIN_WRITABLE_KEY } from '../decorators/admin-writable.decorator.js';

/** Phương thức chỉ đọc — quản trị viên được phép ở mọi route */
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
import { CacheService } from '../redis/cache.service.js';
import { TokenRevocationService } from '../redis/token-revocation.service.js';

function isValidUserId(id: unknown): boolean {
  if (typeof id === 'number') {
    return Number.isInteger(id) && id > 0;
  }
  if (typeof id === 'string') {
    return /^[1-9]\d*$/.test(id.trim());
  }
  if (typeof id === 'bigint') {
    return id > 0n;
  }
  return false;
}

/** Thời gian cache trạng thái tài khoản (ms) — tránh query DB ở mỗi request nhưng vẫn khóa kịp thời */
export const USER_STATUS_CACHE_TTL_MS = 30_000;

interface CachedUserState {
  role: UserRole;
  status: UserStatus;
  expiresAt: number;
}

/**
 * Cache trạng thái tài khoản trong bộ nhớ tiến trình (dùng khi không có CacheService, vd. unit test).
 * Có CacheService thì trạng thái nằm trên Redis dùng chung: admin khóa tài khoản ở instance này,
 * instance khác cũng chặn ngay thay vì chờ hết 30s cache riêng.
 */
const userStateCache = new Map<string, CachedUserState>();
const userStateKey = (userId: string) => `user-state:${userId}`;

/** Xóa cache của một user (gọi khi khóa/mở khóa hoặc đổi vai trò để có hiệu lực ngay) */
export function invalidateUserStateCache(userId: string | number | bigint): void {
  userStateCache.delete(userId.toString());
  void CacheService.current?.del(userStateKey(userId.toString()));
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Optional() private readonly reflector?: Reflector,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly revocation?: TokenRevocationService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector) {
      const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ]);
      if (isPublic) {
        return true;
      }
    }

    const req = context.switchToHttp().getRequest<
      RequestWithUser & { cookies?: Record<string, string> }
    >();
    const authHeader = req.headers?.authorization;
    let token: string | undefined;

    if (authHeader) {
      if (!authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedException('Vui lòng đăng nhập để tiếp tục');
      }
      token = authHeader.substring(7).trim();
    } else if (req.cookies) {
      token = (req.cookies['auth_token'] || req.cookies['access_token'])?.trim();
    }

    if (!token) {
      throw new UnauthorizedException('Vui lòng đăng nhập để tiếp tục');
    }

    try {
      const secret =
        this.configService.get<string>('JWT_SECRET') ||
        this.configService.get<string>('JWT_ACCESS_SECRET');

      if (!secret) {
        throw new UnauthorizedException('Cấu hình bảo mật JWT_SECRET không hợp lệ hoặc bị thiếu');
      }

      const payload = await this.jwtService.verifyAsync(token, { secret });

      const userId = payload?.sub ?? payload?.id;
      const email = payload?.email;
      const role = payload?.role;

      if (
        !isValidUserId(userId) ||
        typeof email !== 'string' ||
        !email.trim() ||
        !Object.values(UserRole).includes(role)
      ) {
        throw new UnauthorizedException('Dữ liệu xác thực trong token không hợp lệ');
      }

      const normalizedId = typeof userId === 'string' ? userId.trim() : (userId as number | bigint);

      // Token đã bị thu hồi khi đăng xuất (JWT còn hạn nhưng không còn được chấp nhận)
      if (this.revocation && (await this.revocation.isRevoked(token, payload))) {
        throw new UnauthorizedException('Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại');
      }

      // Tra trạng thái tài khoản trong DB (có cache ngắn) để chặn tài khoản bị khóa / đã xóa dù token còn hạn
      const state = await this.resolveUserState(normalizedId.toString(), role as UserRole);

      const user: AuthenticatedUser = {
        id: normalizedId,
        email: email.trim(),
        role: state.role,
        fullName: typeof payload.fullName === 'string' ? payload.fullName : undefined,
      };

      req.user = user;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    }

    this.assertAdminReadOnly(context, req.user.role, req.method);
    return true;
  }

  /**
   * Quản trị viên chỉ được XEM nội dung khóa học: mọi request ghi bị chặn,
   * trừ route / controller gắn @AdminWritable() (trang quản trị, hồ sơ, thông báo, lịch cá nhân).
   * Vai trò lấy từ DB (không phải từ token) nên không lách được bằng token cũ.
   */
  private assertAdminReadOnly(context: ExecutionContext, role: UserRole, method: string | undefined) {
    if (role !== UserRole.ADMIN || READ_ONLY_METHODS.has((method ?? 'GET').toUpperCase())) return;
    if (!this.reflector) return; // unit test dựng guard thủ công
    const writable = this.reflector.getAllAndOverride<boolean>(ADMIN_WRITABLE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!writable) {
      throw new ForbiddenException(
        'Quản trị viên chỉ có quyền xem nội dung khóa học, không thể thực hiện thao tác này.',
      );
    }
  }

  /**
   * Lấy trạng thái + vai trò hiện tại của user từ cache hoặc DB.
   * Ném UnauthorizedException nếu tài khoản không tồn tại hoặc đang bị khóa.
   */
  private async resolveUserState(userId: string, tokenRole: UserRole): Promise<{ role: UserRole; status: UserStatus }> {
    // Không có PrismaService (vd. unit test) -> tin vào token
    if (!this.prisma) {
      return { role: tokenRole, status: UserStatus.ACTIVE };
    }

    const now = Date.now();
    let state: { role: UserRole; status: UserStatus } | undefined;

    if (this.cache) {
      state = await this.cache.get<{ role: UserRole; status: UserStatus }>(userStateKey(userId));
    } else {
      const cached = userStateCache.get(userId);
      if (cached && cached.expiresAt > now) state = { role: cached.role, status: cached.status };
    }

    if (!state) {
      const dbUser = await this.prisma.user.findUnique({
        where: { id: BigInt(userId) },
        select: { role: true, status: true },
      });

      if (!dbUser) {
        userStateCache.delete(userId);
        await this.cache?.del(userStateKey(userId));
        throw new UnauthorizedException('Tài khoản không tồn tại hoặc phiên đăng nhập không còn hiệu lực');
      }

      state = { role: dbUser.role, status: dbUser.status };
      if (this.cache) await this.cache.set(userStateKey(userId), state, USER_STATUS_CACHE_TTL_MS);
      else userStateCache.set(userId, { ...state, expiresAt: now + USER_STATUS_CACHE_TTL_MS });
    }

    if (state.status === UserStatus.LOCKED) {
      throw new UnauthorizedException(
        'Tài khoản của bạn hiện đang bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.',
      );
    }

    return state;
  }
}
