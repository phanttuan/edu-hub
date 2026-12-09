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
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AnnouncementController } from './announcement.controller.js';
import {
  AnnouncementService,
  buildAnnouncementEventKey,
} from './announcement.service.js';
import { ANNOUNCEMENT_NOTIFICATION_SERVICE } from './announcement-notification.js';
import { PrismaService } from '../../database/prisma.service.js';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor.js';
import { UserRole } from '../../generated/prisma/enums.js';

describe('Announcement HTTP integration (mock Prisma, no database writes)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  let status: string;
  let courseStatus: string;
  const secret = 'announcement-integration-test-secret';
  const date = new Date('2026-11-03T04:00:00Z');
  const roles: Record<string, UserRole> = {
    '10': UserRole.TEACHER,
    '11': UserRole.TEACHER,
    '20': UserRole.STUDENT,
    '21': UserRole.STUDENT,
    '22': UserRole.STUDENT,
    '30': UserRole.ADMIN,
  };
  const notifications = { notifyCourseStudents: vi.fn().mockResolvedValue(0) };
  const row = () => ({
    id: 100n,
    courseId: 1n,
    authorId: 10n,
    title: 'Thông báo',
    content: '<p>Lịch học</p>',
    status,
    createdAt: date,
    updatedAt: date,
    author: { id: 10n, fullName: 'Giáo viên', avatarUrl: null },
  });
  const prisma = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: bigint } }) => ({
        role: roles[String(where.id)],
        status: 'ACTIVE',
      })),
    },
    course: {
      findUnique: vi.fn(async ({ where }: { where: { id: bigint } }) =>
        where.id === 1n ? { id: 1n, ownerId: 10n, status: courseStatus } : null,
      ),
    },
    enrollment: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { uk_enrollments_course_student: { studentId: bigint } };
        }) => {
          const id = where.uk_enrollments_course_student.studentId;
          return id === 20n
            ? { status: 'ACTIVE' }
            : id === 21n
              ? { status: 'REMOVED' }
              : null;
        },
      ),
      findMany: vi.fn(async ({ where }: { where: { status: string } }) =>
        [
          { studentId: 20n, status: 'ACTIVE' },
          { studentId: 21n, status: 'REMOVED' },
        ].filter((item) => item.status === where.status),
      ),
    },
    announcement: {
      create: vi.fn(async ({ data }: { data: object }) => ({
        ...row(),
        ...data,
      })),
      findMany: vi.fn(async ({ where }: { where: { status: string } }) =>
        status === where.status ? [row()] : [],
      ),
      count: vi.fn(async ({ where }: { where: { status: string } }) => (status === where.status ? 1 : 0)),
      findFirst: vi.fn(
        async ({ where }: { where: { id: bigint; courseId: bigint } }) =>
          where.id === 100n && where.courseId === 1n ? row() : null,
      ),
      update: vi.fn(async ({ data }: { data: { status?: string } }) => {
        if (data.status) status = data.status;
        return { ...row(), ...data };
      }),
    },
    // Giao dịch giả: tx chính là prisma giả
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };

  function auth(id = '10') {
    return `Bearer ${jwt.sign({ sub: id, email: `${id}@test.local`, role: roles[id] })}`;
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [JwtModule.register({ secret })],
      controllers: [AnnouncementController],
      providers: [
        AnnouncementService,
        { provide: PrismaService, useValue: prisma },
        {
          provide: ConfigService,
          useValue: {
            get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
          },
        },
        { provide: ANNOUNCEMENT_NOTIFICATION_SERVICE, useValue: notifications },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalInterceptors(new TransformInterceptor());
    await app.init();
    jwt = module.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    status = 'ACTIVE';
    courseStatus = 'ACTIVE';
  });

  const path = '/courses/1/announcements';
  const payload = { title: 'Thông báo', content: '<p>Lịch học</p>' };

  it('creates, serializes bigint/author and queues the class notification in the same transaction', async () => {
    const response = await request(app.getHttpServer())
      .post(path)
      .set('Authorization', auth())
      .send(payload)
      .expect(201);
    expect(response.body.data).toMatchObject({
      id: '100',
      authorId: '10',
      courseId: '1',
      status: 'ACTIVE',
      author: { id: '10', fullName: 'Giáo viên' },
    });
    expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(
      1n,
      expect.objectContaining({
        eventKey: buildAnnouncementEventKey(100n),
        type: 'ANNOUNCEMENT_NEW',
        targetType: 'ANNOUNCEMENT',
        targetId: 100n,
      }),
      prisma,
    );
  });

  it('edits, cancels, hides cancelled items and rejects repeat changes', async () => {
    await request(app.getHttpServer())
      .patch(`${path}/100`)
      .set('Authorization', auth())
      .send({ title: 'Mới' })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`${path}/100`)
      .set('Authorization', auth())
      .expect(200);
    const response = await request(app.getHttpServer())
      .get(path)
      .set('Authorization', auth('20'))
      .expect(200);
    expect(response.body.data).toEqual({
      items: [],
      meta: { total: 0, page: 1, limit: 10, totalPages: 0, nextCursor: null },
    });
    await request(app.getHttpServer())
      .patch(`${path}/100`)
      .set('Authorization', auth())
      .send(payload)
      .expect(409);
    await request(app.getHttpServer())
      .delete(`${path}/100`)
      .set('Authorization', auth())
      .expect(409);
  });

  it('allows active students and the owner to read, including archived courses', async () => {
    courseStatus = 'ARCHIVED';
    for (const id of ['10', '20']) {
      const response = await request(app.getHttpServer())
        .get(path)
        .set('Authorization', auth(id))
        .expect(200);
      expect(response.body.data.items).toHaveLength(1);
      expect(response.body.data.items[0]).toMatchObject({ id: '100', author: { fullName: 'Giáo viên' } });
    }
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', auth())
      .send(payload)
      .expect(409);
    await request(app.getHttpServer())
      .patch(`${path}/100`)
      .set('Authorization', auth())
      .send(payload)
      .expect(409);
    await request(app.getHttpServer())
      .delete(`${path}/100`)
      .set('Authorization', auth())
      .expect(409);
  });

  it.each(['11', '21', '22', '30'])(
    'rejects writes for outsider or admin %s (admin is read-only), and reads for outsiders',
    async (id) => {
      // Quản trị viên chỉ được xem: đọc được thông báo, mọi thao tác ghi đều 403
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', auth(id))
        .expect(id === '30' ? 200 : 403);
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', auth(id))
        .send(payload)
        .expect(403);
      await request(app.getHttpServer())
        .patch(`${path}/100`)
        .set('Authorization', auth(id))
        .send(payload)
        .expect(403);
      await request(app.getHttpServer())
        .delete(`${path}/100`)
        .set('Authorization', auth(id))
        .expect(403);
    },
  );

  it('rejects student mutations, invalid content and invalid IDs', async () => {
    await request(app.getHttpServer())
      .post(path)
      .set('Authorization', auth('20'))
      .send(payload)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`${path}/100`)
      .set('Authorization', auth('20'))
      .send(payload)
      .expect(403);
    await request(app.getHttpServer())
      .delete(`${path}/100`)
      .set('Authorization', auth('20'))
      .expect(403);
    for (const body of [
      { ...payload, title: '  ' },
      { ...payload, content: '<script>alert(1)</script>' },
      { title: null },
      { ...payload, unexpected: true },
    ]) {
      await request(app.getHttpServer())
        .post(path)
        .set('Authorization', auth())
        .send(body)
        .expect(400);
    }
    await request(app.getHttpServer())
      .patch(`${path}/100`)
      .set('Authorization', auth())
      .send({ content: null })
      .expect(400);
    await request(app.getHttpServer())
      .delete(`${path}/invalid`)
      .set('Authorization', auth())
      .expect(400);
    await request(app.getHttpServer())
      .delete(`${path}/999`)
      .set('Authorization', auth())
      .expect(404);
    await request(app.getHttpServer())
      .get('/courses/999/announcements')
      .set('Authorization', auth())
      .expect(404);
    await request(app.getHttpServer()).get(path).expect(401);
    // CS-37: phân trang — tham số sai bị chặn bởi DTO
    await request(app.getHttpServer()).get(`${path}?limit=0`).set('Authorization', auth('20')).expect(400);
    await request(app.getHttpServer()).get(`${path}?before=abc`).set('Authorization', auth('20')).expect(400);
  });

  it('CS-37: mở đúng một bài đăng theo id (đích của thông báo)', async () => {
    const res = await request(app.getHttpServer()).get(`${path}/100`).set('Authorization', auth('20')).expect(200);
    expect(res.body.data).toMatchObject({ id: '100', title: 'Thông báo' });
    await request(app.getHttpServer()).get(`${path}/999`).set('Authorization', auth('20')).expect(404);
    await request(app.getHttpServer()).get(`${path}/100`).set('Authorization', auth('22')).expect(403);
  });
});
