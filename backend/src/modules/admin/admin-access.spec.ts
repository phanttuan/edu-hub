import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Test } from '@nestjs/testing';
import {
  Controller,
  Get,
  INestApplication,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { CourseService } from '../course/course.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor.js';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter.js';

@Controller('role-probe')
@UseGuards(JwtAuthGuard, RolesGuard)
class RoleProbeController {
  @Get('teacher') @Roles(UserRole.TEACHER) teacher() {
    return {};
  }
  @Get('student') @Roles(UserRole.STUDENT) student() {
    return {};
  }
  @Get('admin') @Roles(UserRole.TEACHER, UserRole.ADMIN) admin() {
    return {};
  }
}

describe('Admin HTTP access (real guards, mocked database)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const secret = 'admin-access-test-secret';
  const row = {
    id: 9007199254740993n,
    email: 'user@test.local',
    fullName: 'User',
    avatarUrl: null,
    role: 'STUDENT',
    status: 'ACTIVE',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const admin = {
    findAuditLogs: vi.fn(),
    findUsers: vi.fn(),
    findUser: vi.fn(),
    changeUserStatus: vi.fn(),
  };
  const courses = {
    findAllCourses: vi.fn(),
    findOne: vi.fn(),
    changeStatus: vi.fn(),
  };
  const calls = [...Object.values(admin), ...Object.values(courses)];
  const prisma = { user: { findUnique: vi.fn() } };
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret })],
      controllers: [AdminController, RoleProbeController],
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: CourseService, useValue: courses },
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
          },
        },
        {
          provide: CacheService,
          useValue: { get: vi.fn(), set: vi.fn(), del: vi.fn() },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    jwt = module.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    for (const call of calls) call.mockResolvedValue(row);
    prisma.user.findUnique.mockResolvedValue({
      role: 'ADMIN',
      status: 'ACTIVE',
    });
  });
  function token(role: string) {
    return jwt.sign({ sub: '1', email: 'admin@test.local', role });
  }
  const endpoints = [
    ['get', '/admin/audit-logs'],
    ['get', '/admin/users'],
    ['get', '/admin/users/9007199254740993'],
    ['patch', '/admin/users/2/status'],
    ['get', '/admin/courses'],
    ['get', '/admin/courses/1'],
    ['patch', '/admin/courses/1/status'],
  ] as const;
  for (const [method, path] of endpoints) {
    it.each(['ADMIN', 'TEACHER', 'STUDENT', 'ANONYMOUS', 'LOCKED'])(
      `${method} ${path}: %s`,
      async (role) => {
        prisma.user.findUnique.mockResolvedValue({
          role: role === 'LOCKED' ? 'ADMIN' : role,
          status: role === 'LOCKED' ? 'LOCKED' : 'ACTIVE',
        });
        let call = request(app.getHttpServer())[method](path);
        if (role !== 'ANONYMOUS')
          call = call.set(
            'Authorization',
            `Bearer ${token(role === 'LOCKED' ? 'ADMIN' : role)}`,
          );
        if (method === 'patch')
          call = call.send({ status: 'ACTIVE', reason: 'Support' });
        const response = await call.expect(
          role === 'ADMIN'
            ? 200
            : ['ANONYMOUS', 'LOCKED'].includes(role)
              ? 401
              : 403,
        );
        if (role === 'ADMIN') {
          expect(response.body.data.id).toBe('9007199254740993');
          expect(calls.reduce((sum, fn) => sum + fn.mock.calls.length, 0)).toBe(
            1,
          );
        } else for (const fn of calls) expect(fn).not.toHaveBeenCalled();
        if (role !== 'ANONYMOUS')
          expect(prisma.user.findUnique).toHaveBeenCalled();
      },
    );
  }
  it.each(['/role-probe/teacher', '/role-probe/student'])(
    'rejects ADMIN on role-only route %s',
    async (path) => {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token('ADMIN')}`)
        .expect(403);
    },
  );
  it('allows explicitly declared ADMIN', async () => {
    await request(app.getHttpServer())
      .get('/role-probe/admin')
      .set('Authorization', `Bearer ${token('ADMIN')}`)
      .expect(200);
  });
  it('uses database role even with forged role claim', async () => {
    prisma.user.findUnique.mockResolvedValue({
      role: 'STUDENT',
      status: 'ACTIVE',
    });
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${token('ADMIN')}`)
      .expect(403);
    expect(admin.findUsers).not.toHaveBeenCalled();
  });
  it('rejects invalid signatures', async () => {
    const invalid = new JwtService({ secret: 'wrong-secret' }).sign({
      sub: '1',
      email: 'admin@test.local',
      role: 'ADMIN',
    });
    await request(app.getHttpServer())
      .get('/admin/users')
      .set('Authorization', `Bearer ${invalid}`)
      .expect(401);
  });
  it.each(['/admin/users/abc', '/admin/courses/0'])(
    'rejects invalid ID %s',
    async (path) => {
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token('ADMIN')}`)
        .expect(400);
      for (const fn of calls) expect(fn).not.toHaveBeenCalled();
    },
  );
  it.each(['/admin/users/2/status', '/admin/courses/1/status'])(
    'requires reason on %s',
    async (path) => {
      await request(app.getHttpServer())
        .patch(path)
        .set('Authorization', `Bearer ${token('ADMIN')}`)
        .send({ status: 'ACTIVE' })
        .expect(400);
      for (const fn of calls) expect(fn).not.toHaveBeenCalled();
    },
  );
  it('forwards actor, reason and request ID to audited mutations', async () => {
    const requestId = 'c1e160ce-61e4-4c28-b1b8-085bf5fb383c';
    await request(app.getHttpServer())
      .patch('/admin/users/2/status')
      .set('Authorization', `Bearer ${token('ADMIN')}`)
      .set('x-request-id', requestId)
      .send({ status: 'LOCKED', reason: '  Support  ' })
      .expect(200);
    expect(admin.changeUserStatus).toHaveBeenCalledWith(
      2n,
      expect.objectContaining({ status: 'LOCKED', reason: 'Support' }),
      1n,
      requestId,
    );
    await request(app.getHttpServer())
      .patch('/admin/courses/3/status')
      .set('Authorization', `Bearer ${token('ADMIN')}`)
      .set('x-request-id', requestId)
      .send({ status: 'ARCHIVED', reason: 'Completed' })
      .expect(200);
    expect(courses.changeStatus).toHaveBeenCalledWith(
      3n,
      expect.objectContaining({ status: 'ARCHIVED' }),
      { actorId: 1n, reason: 'Completed', requestId },
    );
  });
  it.each(['/admin/users', '/admin/courses'])(
    'rejects invalid course/user filters at %s',
    async (path) => {
      await request(app.getHttpServer())
        .get(`${path}?page=0&limit=51&status=BAD`)
        .set('Authorization', `Bearer ${token('ADMIN')}`)
        .expect(400);
      for (const fn of calls) expect(fn).not.toHaveBeenCalled();
    },
  );
  it.each(['page=1.5', 'limit=51', 'status=BAD', 'search=' + 'a'.repeat(256)])(
    'validates query %s before calling service',
    async (query) => {
      await request(app.getHttpServer())
        .get(`/admin/users?${query}`)
        .set('Authorization', `Bearer ${token('ADMIN')}`)
        .expect(400);
      expect(admin.findUsers).not.toHaveBeenCalled();
    },
  );
  it.each(['actorId=abc', 'from=bad-date', 'to=2026-02-30', 'limit=51'])(
    'validates audit filter %s',
    async (query) => {
      await request(app.getHttpServer())
        .get(`/admin/audit-logs?${query}`)
        .set('Authorization', `Bearer ${token('ADMIN')}`)
        .expect(400);
      expect(admin.findAuditLogs).not.toHaveBeenCalled();
    },
  );
  it('serializes audit actor and entity IDs without losing precision', async () => {
    admin.findAuditLogs.mockResolvedValue({
      items: [
        {
          id: 9007199254740993n,
          entityId: 9007199254740994n,
          actor: {
            id: 9007199254740995n,
            fullName: 'Admin',
            email: 'admin@test.local',
          },
        },
      ],
      meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
    });
    const response = await request(app.getHttpServer())
      .get('/admin/audit-logs')
      .set('Authorization', `Bearer ${token('ADMIN')}`)
      .expect(200);
    expect(response.body.data.items[0]).toEqual({
      id: '9007199254740993',
      entityId: '9007199254740994',
      actor: {
        id: '9007199254740995',
        fullName: 'Admin',
        email: 'admin@test.local',
      },
    });
  });
});
