import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminWritable } from '../decorators/admin-writable.decorator.js';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { JwtAuthGuard, invalidateUserStateCache, PASSWORD_CHANGE_REQUIRED_CODE } from './jwt-auth.guard.js';
import { AllowPendingPasswordChange } from '../decorators/password-change.decorator.js';
import { UserRole, UserStatus } from '../../generated/prisma/enums.js';
import type { PrismaService } from '../../database/prisma.service.js';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let jwtService: {
    verifyAsync: ReturnType<typeof vi.fn>;
  };
  let configService: {
    get: ReturnType<typeof vi.fn>;
  };

  const createMockContext = (req: any): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({}),
        getNext: () => ({}),
      }),
      getClass: () => vi.fn() as any,
      getHandler: () => vi.fn() as any,
      getArgs: () => [] as any,
      getArgByIndex: () => ({}) as any,
      switchToRpc: () => ({}) as any,
      switchToWs: () => ({}) as any,
      getType: () => 'http' as any,
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    jwtService = {
      verifyAsync: vi.fn(),
    };
    configService = {
      get: vi.fn().mockReturnValue('test-jwt-secret'),
    };
    guard = new JwtAuthGuard(
      jwtService as unknown as JwtService,
      configService as unknown as ConfigService
    );
  });

  it('should throw UnauthorizedException when Authorization header is missing', async () => {
    const context = createMockContext({ headers: {} });
    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Vui lòng đăng nhập để tiếp tục')
    );
  });

  it('should throw UnauthorizedException when Authorization header format is not Bearer', async () => {
    const context = createMockContext({ headers: { authorization: 'Basic 12345' } });
    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Vui lòng đăng nhập để tiếp tục')
    );
  });

  it('should throw UnauthorizedException when JWT verification fails or expires', async () => {
    jwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const context = createMockContext({ headers: { authorization: 'Bearer expired-token' } });
    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Phiên đăng nhập không hợp lệ hoặc đã hết hạn')
    );
  });

  it('should verify token, attach user to req, and return true when token is valid', async () => {
    const mockPayload = {
      sub: '10',
      email: 'teacher@eduhub.vn',
      role: UserRole.TEACHER,
      fullName: 'Nguyễn Văn A',
    };
    jwtService.verifyAsync.mockResolvedValue(mockPayload);

    const req: any = { headers: { authorization: 'Bearer valid-jwt-token' } };
    const context = createMockContext(req);

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(req.user).toEqual({
      id: '10',
      email: 'teacher@eduhub.vn',
      role: UserRole.TEACHER,
      fullName: 'Nguyễn Văn A',
    });
  });

  it('should throw UnauthorizedException when JWT_SECRET is not configured', async () => {
    configService.get.mockReturnValue(undefined);
    const req: any = { headers: { authorization: 'Bearer some-token' } };
    const context = createMockContext(req);

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Cấu hình bảo mật JWT_SECRET không hợp lệ hoặc bị thiếu')
    );
  });

  it('should throw UnauthorizedException when JWT payload is missing sub/id', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      email: 'teacher@eduhub.vn',
      role: UserRole.TEACHER,
    });
    const req: any = { headers: { authorization: 'Bearer some-token' } };
    const context = createMockContext(req);

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Dữ liệu xác thực trong token không hợp lệ')
    );
  });

  it('should throw UnauthorizedException when JWT payload has invalid role', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: '10',
      email: 'teacher@eduhub.vn',
      role: 'INVALID_ROLE',
    });
    const req: any = { headers: { authorization: 'Bearer some-token' } };
    const context = createMockContext(req);

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Dữ liệu xác thực trong token không hợp lệ')
    );
  });

  it('should throw UnauthorizedException when JWT payload has empty or non-string email', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: '10',
      email: '   ',
      role: UserRole.STUDENT,
    });
    const req: any = { headers: { authorization: 'Bearer some-token' } };
    const context = createMockContext(req);

    await expect(guard.canActivate(context)).rejects.toThrow(
      new UnauthorizedException('Dữ liệu xác thực trong token không hợp lệ')
    );
  });

  it('should throw UnauthorizedException when sub/id is an object, boolean, negative or non-numeric', async () => {
    const invalidSubCases = [
      { userId: 10 },
      true,
      false,
      'abc',
      '-5',
      '0',
      0,
      -10,
      10.5,
    ];

    for (const invalidSub of invalidSubCases) {
      jwtService.verifyAsync.mockResolvedValue({
        sub: invalidSub,
        email: 'user@eduhub.vn',
        role: UserRole.STUDENT,
      });
      const req: any = { headers: { authorization: 'Bearer some-token' } };
      const context = createMockContext(req);

      await expect(guard.canActivate(context)).rejects.toThrow(
        new UnauthorizedException('Dữ liệu xác thực trong token không hợp lệ')
      );
    }
  });

  it('should accept valid numeric number sub and attach as id', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: 25,
      email: 'student@eduhub.vn',
      role: UserRole.STUDENT,
    });
    const req: any = { headers: { authorization: 'Bearer valid-token' } };
    const context = createMockContext(req);

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(req.user.id).toBe(25);
  });

  it('should authenticate successfully with HttpOnly cookie auth_token when header is absent', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: '50',
      email: 'cookie_user@eduhub.vn',
      role: UserRole.TEACHER,
      fullName: 'Teacher Cookie',
    });
    const req: any = { headers: {}, cookies: { auth_token: 'valid-cookie-token' } };
    const context = createMockContext(req);

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(req.user).toEqual({
      id: '50',
      email: 'cookie_user@eduhub.vn',
      role: UserRole.TEACHER,
      fullName: 'Teacher Cookie',
    });
  });

  it('should authenticate successfully with cookie access_token as fallback', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: '60',
      email: 'fallback@eduhub.vn',
      role: UserRole.STUDENT,
    });
    const req: any = { headers: {}, cookies: { access_token: 'valid-legacy-token' } };
    const context = createMockContext(req);

    const result = await guard.canActivate(context);
    expect(result).toBe(true);
    expect(req.user.id).toBe('60');
  });

  describe('XT-3: kiểm tra trạng thái tài khoản trong DB (có cache)', () => {
    let prisma: { user: { findUnique: ReturnType<typeof vi.fn> } };

    const validPayload = (sub: string) => ({
      sub,
      email: 'db_user@eduhub.vn',
      role: UserRole.STUDENT,
    });

    beforeEach(() => {
      prisma = { user: { findUnique: vi.fn() } };
      guard = new JwtAuthGuard(
        jwtService as unknown as JwtService,
        configService as unknown as ConfigService,
        undefined,
        prisma as unknown as PrismaService,
      );
    });

    it('should reject when the user no longer exists in DB', async () => {
      invalidateUserStateCache('700');
      jwtService.verifyAsync.mockResolvedValue(validPayload('700'));
      prisma.user.findUnique.mockResolvedValue(null);
      const context = createMockContext({ headers: { authorization: 'Bearer t' } });

      await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: BigInt(700) },
        select: { role: true, status: true, mustChangePassword: true },
      });
    });

    it('should reject LOCKED accounts even when the token is still valid', async () => {
      invalidateUserStateCache('701');
      jwtService.verifyAsync.mockResolvedValue(validPayload('701'));
      prisma.user.findUnique.mockResolvedValue({ role: UserRole.STUDENT, status: UserStatus.LOCKED });
      const context = createMockContext({ headers: { authorization: 'Bearer t' } });

      await expect(guard.canActivate(context)).rejects.toThrow(/bị khóa/);
    });

    it('should use DB role, cache the lookup, and re-query after invalidation', async () => {
      invalidateUserStateCache('702');
      jwtService.verifyAsync.mockResolvedValue(validPayload('702'));
      prisma.user.findUnique.mockResolvedValue({ role: UserRole.TEACHER, status: UserStatus.ACTIVE });

      const req1: any = { headers: { authorization: 'Bearer t' } };
      await guard.canActivate(createMockContext(req1));
      expect(req1.user.role).toBe(UserRole.TEACHER);

      const req2: any = { headers: { authorization: 'Bearer t' } };
      await guard.canActivate(createMockContext(req2));
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(1);

      invalidateUserStateCache('702');
      prisma.user.findUnique.mockResolvedValue({ role: UserRole.TEACHER, status: UserStatus.LOCKED });
      await expect(guard.canActivate(createMockContext({ headers: { authorization: 'Bearer t' } }))).rejects.toThrow(
        UnauthorizedException,
      );
      expect(prisma.user.findUnique).toHaveBeenCalledTimes(2);
    });
  });
});


describe('JwtAuthGuard — quản trị viên chỉ được xem', () => {
  const ADMIN_PAYLOAD = { sub: '1', email: 'admin@test.local', role: UserRole.ADMIN };

  class CourseLikeController {
    write() {}
  }
  @AdminWritable()
  class AdminPanelController {
    write() {}
  }

  const run = async (method: string, controller: new () => { write(): void }, role: UserRole = UserRole.ADMIN) => {
    const guard = new JwtAuthGuard(
      { verifyAsync: vi.fn().mockResolvedValue({ ...ADMIN_PAYLOAD, role }) } as unknown as JwtService,
      { get: vi.fn().mockReturnValue('test-jwt-secret') } as unknown as ConfigService,
      new Reflector(),
    );
    const req = { method, headers: { authorization: 'Bearer token' } };
    const context = {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => controller.prototype.write,
      getClass: () => controller,
    } as unknown as ExecutionContext;
    return guard.canActivate(context);
  };

  it('admin được xem (GET) ở mọi route', async () => {
    await expect(run('GET', CourseLikeController)).resolves.toBe(true);
  });

  it('admin bị chặn thao tác ghi ở route khóa học (POST / PATCH / PUT / DELETE)', async () => {
    for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
      await expect(run(method, CourseLikeController)).rejects.toThrow(ForbiddenException);
    }
  });

  it('admin vẫn ghi được ở controller @AdminWritable (trang quản trị, hồ sơ, thông báo)', async () => {
    await expect(run('PATCH', AdminPanelController)).resolves.toBe(true);
  });

  it('giáo viên không bị ảnh hưởng', async () => {
    await expect(run('POST', CourseLikeController, UserRole.TEACHER)).resolves.toBe(true);
  });
});

describe('JwtAuthGuard — buộc đổi mật khẩu (CS-41/CS-48)', () => {
  class AppController {
    other() {}
    @AllowPendingPasswordChange()
    changePassword() {}
  }

  const run = async (handler: () => void, mustChangePassword: boolean) => {
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ role: UserRole.TEACHER, status: UserStatus.ACTIVE, mustChangePassword }) },
    };
    const guard = new JwtAuthGuard(
      { verifyAsync: vi.fn().mockResolvedValue({ sub: '901', email: 't@test.local', role: UserRole.TEACHER }) } as unknown as JwtService,
      { get: vi.fn().mockReturnValue('test-jwt-secret') } as unknown as ConfigService,
      new Reflector(),
      prisma as never,
    );
    invalidateUserStateCache('901');
    const req = { method: 'GET', headers: { authorization: 'Bearer token' } };
    const context = {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => handler,
      getClass: () => AppController,
    } as unknown as ExecutionContext;
    return guard.canActivate(context);
  };

  it('chặn route thường bằng 403 PASSWORD_CHANGE_REQUIRED, cho phép route đổi mật khẩu', async () => {
    const err = await run(AppController.prototype.other, true).catch((e) => e);
    expect(err).toBeInstanceOf(ForbiddenException);
    expect(err.getResponse().errors.code).toBe(PASSWORD_CHANGE_REQUIRED_CODE);
    await expect(run(AppController.prototype.changePassword, true)).resolves.toBe(true);
    await expect(run(AppController.prototype.other, false)).resolves.toBe(true);
  });

  it('bỏ qua ngữ cảnh không phải HTTP (gateway WebSocket)', async () => {
    const guard = new JwtAuthGuard({} as JwtService, {} as ConfigService, new Reflector());
    await expect(guard.canActivate({ getType: () => 'ws' } as unknown as ExecutionContext)).resolves.toBe(true);
  });
});
