import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  beforeEach,
  vi,
} from 'vitest';
import net from 'node:net';
import { Test, TestingModule } from '@nestjs/testing';
import {
  INestApplication,
  ValidationPipe,
  BadRequestException,
} from '@nestjs/common';
import { JwtService, JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { CalendarController } from './calendar.controller.js';
import { CalendarService } from './calendar.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor.js';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter.js';
import {
  CalendarEventScope,
  CalendarItemType,
  CourseStatus,
  EventSource,
  UserRole,
} from '../../generated/prisma/enums.js';

const TEST_JWT_SECRET = 'test-calendar-secret-32chars-minimum!!';

const canConnectLocalSocket = await new Promise<boolean>((resolve) => {
  const server = net.createServer((socket) => socket.end());
  server.listen(0, '127.0.0.1', () => {
    const port = (server.address() as net.AddressInfo).port;
    const client = net.connect({ host: '127.0.0.1', port }, () => {
      client.end();
      server.close(() => resolve(true));
    });
    client.on('error', () => {
      server.close(() => resolve(false));
    });
  });
  server.on('error', () => {
    resolve(false);
  });
});

describe.skipIf(!canConnectLocalSocket)(
  'Calendar Integration (Controller + JwtAuthGuard + Service)',
  () => {
    let app: INestApplication;
    let jwtService: JwtService;

    // JwtAuthGuard tra trạng thái tài khoản trong DB → giả lập theo role đã ký trong token
    const userRoles = new Map<string, UserRole>();
    const mockPrisma = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id: bigint } }) => {
          const role = userRoles.get(where.id.toString());
          return role ? { role, status: 'ACTIVE' } : null;
        }),
      },
      course: { findUnique: vi.fn(), findMany: vi.fn() },
      enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
      calendarEvent: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
    };

    function makeToken(payload: {
      sub: string;
      email: string;
      role: UserRole;
    }) {
      userRoles.set(payload.sub, payload.role);
      return jwtService.sign(payload, { secret: TEST_JWT_SECRET });
    }

    beforeAll(async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [JwtModule.register({ secret: TEST_JWT_SECRET })],
        controllers: [CalendarController],
        providers: [
          CalendarService,
          JwtAuthGuard,
          { provide: PrismaService, useValue: mockPrisma },
          {
            provide: ConfigService,
            useValue: {
              get: (key: string, defaultVal?: unknown) => {
                if (
                  key === 'JWT_SECRET' ||
                  key === 'JWT_ACCESS_SECRET' ||
                  key === 'app.jwt.accessSecret'
                ) {
                  return TEST_JWT_SECRET;
                }
                return defaultVal;
              },
            },
          },
        ],
      }).compile();

      app = moduleFixture.createNestApplication();
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: true,
          transformOptions: { enableImplicitConversion: true },
          exceptionFactory: (validationErrors = []) => {
            const errors: Record<string, string> = {};
            for (const err of validationErrors) {
              if (err.constraints) {
                errors[err.property] = Object.values(err.constraints)[0];
              }
            }
            return new BadRequestException({
              message: 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.',
              errors,
            });
          },
        }),
      );
      app.useGlobalInterceptors(new TransformInterceptor());
      app.useGlobalFilters(new AllExceptionsFilter());
      await app.init();

      jwtService = moduleFixture.get<JwtService>(JwtService);
    });

    afterAll(async () => {
      await app?.close();
    });

    beforeEach(() => {
      vi.clearAllMocks();
    });

    it('POST /calendar-events creates COURSE event for course-owning teacher and sets endAt = startAt when withoutDuration', async () => {
      mockPrisma.course.findUnique.mockResolvedValue({
        id: 10n,
        ownerId: 1n,
        name: 'Khóa học Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      const start = new Date('2026-10-28T09:00:00.000Z');
      mockPrisma.calendarEvent.create.mockResolvedValue({
        id: 500n,
        title: 'Lịch phụ đạo',
        description: null,
        location: 'Phòng B102',
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        isCompleted: false,
        courseId: 10n,
        tagCourseId: null,
        createdBy: 1n,
        startAt: start,
        endAt: start,
        sourceType: EventSource.MANUAL,
        sourceId: null,
        course: { id: 10n, name: 'Khóa học Web', courseCode: 'WEB301' },
        tagCourse: null,
        createdAt: start,
        updatedAt: start,
      });

      const token = makeToken({
        sub: '1',
        email: 'owner@test.com',
        role: UserRole.TEACHER,
      });

      const res = await request(app.getHttpServer())
        .post('/calendar-events')
        .set('Authorization', `Bearer ${token}`)
        .send({
          title: 'Lịch phụ đạo',
          scope: 'COURSE',
          courseId: '10',
          startAt: '2026-10-28T09:00:00.000Z',
          withoutDuration: true,
          location: 'Phòng B102',
        })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data.scope).toBe('COURSE');
      expect(res.body.data.withoutDuration).toBe(true);
    });

    it('returns 404 when another student tries to delete someone else PERSONAL event', async () => {
      mockPrisma.calendarEvent.findUnique.mockResolvedValue({
        id: 600n,
        courseId: null,
        tagCourseId: null,
        createdBy: 50n,
        scope: CalendarEventScope.PERSONAL,
        itemType: CalendarItemType.TASK,
        title: 'Tự học Toán rời rạc',
        startAt: new Date('2026-10-29T19:00:00.000Z'),
        endAt: new Date('2026-10-29T19:00:00.000Z'),
        sourceType: EventSource.MANUAL,
        course: null,
      });

      const intruderToken = makeToken({
        sub: '51',
        email: 'intruder@test.com',
        role: UserRole.STUDENT,
      });

      await request(app.getHttpServer())
        .delete('/calendar-events/600')
        .set('Authorization', `Bearer ${intruderToken}`)
        .expect(404);
    });
  },
);
