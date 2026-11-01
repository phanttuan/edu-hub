import {
  Injectable,
  CanActivate,
  ExecutionContext,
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
 * Cache trạng thái tài khoản dùng chung cho mọi instance guard (mỗi module dùng @UseGuards tạo instance riêng).
 * Key: userId dạng chuỗi.
 */
const userStateCache = new Map<string, CachedUserState>();

/** Xóa cache của một user (gọi khi khóa/mở khóa hoặc đổi vai trò để có hiệu lực ngay) */
export function invalidateUserStateCache(userId: string | number | bigint): void {
  userStateCache.delete(userId.toString());
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Optional() private readonly reflector?: Reflector,
    @Optional() private readonly prisma?: PrismaService,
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

      // Tra trạng thái tài khoản trong DB (có cache ngắn) để chặn tài khoản bị khóa / đã xóa dù token còn hạn
      const state = await this.resolveUserState(normalizedId.toString(), role as UserRole);

      const user: AuthenticatedUser = {
        id: normalizedId,
        email: email.trim(),
        role: state.role,
        fullName: typeof payload.fullName === 'string' ? payload.fullName : undefined,
      };

      req.user = user;
      return true;
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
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
    const cached = userStateCache.get(userId);
    let state: { role: UserRole; status: UserStatus };

    if (cached && cached.expiresAt > now) {
      state = { role: cached.role, status: cached.status };
    } else {
      const dbUser = await this.prisma.user.findUnique({
        where: { id: BigInt(userId) },
        select: { role: true, status: true },
      });

      if (!dbUser) {
        userStateCache.delete(userId);
        throw new UnauthorizedException('Tài khoản không tồn tại hoặc phiên đăng nhập không còn hiệu lực');
      }

      state = { role: dbUser.role, status: dbUser.status };
      userStateCache.set(userId, { ...state, expiresAt: now + USER_STATUS_CACHE_TTL_MS });
    }

    if (state.status === UserStatus.LOCKED) {
      throw new UnauthorizedException(
        'Tài khoản của bạn hiện đang bị khóa bởi Quản trị viên (BR-EDU-206). Vui lòng liên hệ hỗ trợ.',
      );
    }

    return state;
  }
}
