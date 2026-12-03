/**
 * NC-A9: ma trận quyền tự động — duyệt MỌI route HTTP đã đăng ký trong AppModule (không liệt kê tay) và khẳng định:
 *  1. Route không gắn @Public() → 401 khi không có token.
 *  2. Route gắn @Roles(...) → 403 với vai trò không nằm trong danh sách.
 *  3. Route ghi (POST/PUT/PATCH/DELETE) không gắn @AdminWritable() → 403 với quản trị viên (chỉ được xem nội dung).
 *  4. Danh sách route công khai khớp ảnh chụp (snapshot): thêm route @Public mới phải được duyệt có chủ đích
 *     và cập nhật bằng `npx vitest run --config ./vitest.config.e2e.ts test/permission-matrix.e2e-spec.ts -u`.
 *
 * Quyền theo tài nguyên (thành viên / chủ khóa học) kiểm ở service và guard riêng của từng controller — đã có
 * kiểm thử e2e theo miền; ở đây chỉ kiểm lớp xác thực + vai trò toàn cục. Tham số đường dẫn dùng id giả:
 * guard toàn cục chạy trước pipe / service nên id không tồn tại không ảnh hưởng kết quả 401 / 403.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication, Type } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { getStorageToken } from '@nestjs/throttler';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { UserRole, UserStatus } from '../src/generated/prisma/enums.js';
import { collectHttpRoutes, routesOfController, type HttpRouteInfo } from '../src/openapi.js';

const FAKE_ID = '999999999';
const ROLES = [UserRole.ADMIN, UserRole.TEACHER, UserRole.STUDENT] as const;
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Bỏ giới hạn tần suất: ma trận gửi vài trăm yêu cầu từ cùng một IP / người dùng */
const unlimitedThrottlerStorage = {
  increment: async () => ({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
};

/**
 * Duyệt cây module tĩnh (imports / controllers metadata) để có danh sách route NGAY lúc nạp file — test được sinh
 * theo từng route mà không cần dựng ứng dụng trước. beforeAll đối chiếu với route của ứng dụng thật để không sót.
 */
function controllersOf(root: unknown): Type[] {
  const found = new Set<Type>();
  const visited = new Set<unknown>();
  const visit = (entry: unknown) => {
    if (!entry || visited.has(entry)) return;
    visited.add(entry);
    // Module động (forRoot / forFeature): { module, imports?, controllers? }
    if (typeof entry === 'object' && 'module' in entry) {
      const dyn = entry as { module: unknown; imports?: unknown[]; controllers?: Type[] };
      dyn.controllers?.forEach((c) => found.add(c));
      dyn.imports?.forEach(visit);
      visit(dyn.module);
      return;
    }
    if (typeof entry !== 'function') return; // forwardRef / Promise: không dùng trong dự án
    ((Reflect.getMetadata('controllers', entry) as Type[] | undefined) ?? []).forEach((c) => found.add(c));
    ((Reflect.getMetadata('imports', entry) as unknown[] | undefined) ?? []).forEach(visit);
  };
  visit(root);
  return [...found];
}

const routes = controllersOf(AppModule)
  .flatMap(routesOfController)
  .filter((r) => r.method !== 'ALL' && r.method !== 'OPTIONS');
const label = (r: HttpRouteInfo) => `${r.method} ${r.path}`;
let app: INestApplication;

/** `/courses/:courseId/files/*path` → `/courses/999999999/files/x` (cú pháp path-to-regexp của Express 5) */
function concretePath(path: string): string {
  return path
    .replace(/[{}]/g, '')
    .replace(/:[A-Za-z0-9_]+/g, FAKE_ID)
    .replace(/\*[A-Za-z0-9_]*/g, 'x');
}

/** Vai trò phải bị từ chối (403) ở route này */
function forbiddenRoles(r: HttpRouteInfo): UserRole[] {
  const denied = new Set<UserRole>();
  if (r.roles.length > 0) {
    for (const role of ROLES) if (!r.roles.includes(role)) denied.add(role);
  }
  if (MUTATING.has(r.method) && !r.adminWritable) denied.add(UserRole.ADMIN);
  return [...denied];
}

const protectedRoutes = routes.filter((r) => !r.isPublic);
const roleCases = protectedRoutes.flatMap((r) => forbiddenRoles(r).map((role) => ({ route: r, role })));

function send(r: HttpRouteInfo, token?: string) {
  const server = app.getHttpServer();
  const method = r.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete' | 'head';
  let req = request(server)[method](concretePath(r.path));
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  return MUTATING.has(r.method) ? req.send({}) : req;
}

describe('Ma trận quyền toàn bộ API (E2E)', () => {
  let prisma: PrismaService;
  const tokens = {} as Record<UserRole, string>;
  const userIds: bigint[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getStorageToken())
      .useValue(unlimitedThrottlerStorage)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);
    const secret = app.get(ConfigService).get<string>('JWT_SECRET');
    const passwordHash = await bcrypt.hash('MatrixPass123@', 4);
    const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

    for (const role of ROLES) {
      const user = await prisma.user.create({
        data: {
          email: `matrix_${role.toLowerCase()}_${stamp}@eduhub.test`,
          fullName: `Ma trận quyền ${role}`,
          passwordHash,
          role,
          status: UserStatus.ACTIVE,
        },
      });
      userIds.push(user.id);
      tokens[role] = jwt.sign({ sub: user.id.toString(), role, email: user.email }, { secret, expiresIn: '1h' });
    }

    const publicCount = routes.length - protectedRoutes.length;
    const restricted = protectedRoutes.filter((r) => r.roles.length > 0).length;
    console.info(
      `Ma trận quyền: ${routes.length} route (${publicCount} công khai, ${protectedRoutes.length} cần đăng nhập, ` +
        `${restricted} giới hạn vai trò), ${roleCases.length} cặp route × vai trò phải bị từ chối.`,
    );
  });

  afterAll(async () => {
    if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app.close();
  });

  it('phát hiện đủ route từ metadata controller', () => {
    expect(routes.length).toBeGreaterThan(100);
    // Cây module tĩnh phải khớp các controller ứng dụng thật đã đăng ký
    const registered = collectHttpRoutes(app)
      .filter((r) => r.method !== 'ALL' && r.method !== 'OPTIONS')
      .map(label)
      .sort();
    expect(routes.map(label).sort()).toEqual(registered);
    // Mỗi route có đủ phương thức + đường dẫn; không có cặp trùng (route trùng thì route sau không bao giờ chạy)
    const keys = routes.map(label);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });

  it('danh sách route công khai (@Public) khớp ảnh chụp đã duyệt', () => {
    expect(routes.filter((r) => r.isPublic).map(label).sort()).toMatchSnapshot();
  });

  it('token của từng vai trò hợp lệ (đối chứng: GET /users/me → 200)', async () => {
    for (const role of ROLES) {
      const res = await request(app.getHttpServer()).get('/users/me').set('Authorization', `Bearer ${tokens[role]}`);
      expect(res.status, `vai trò ${role}`).toBe(200);
    }
  });

  describe('401 khi không có token', () => {
    it.each(protectedRoutes.map((r) => [label(r), r] as const))('%s', async (_name, route) => {
      const res = await send(route);
      expect(res.status).toBe(401);
    });
  });

  describe('403 với vai trò không được phép', () => {
    it.each(roleCases.map(({ route, role }) => [`${label(route)} — ${role}`, route, role] as const))(
      '%s',
      async (_name, route, role) => {
        const res = await send(route, tokens[role]);
        expect(res.status).toBe(403);
      },
    );
  });
});
