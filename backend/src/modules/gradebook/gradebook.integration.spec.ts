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
import { GradebookController } from './gradebook.controller.js';
import { GradebookService } from './gradebook.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { TransformInterceptor } from '../../common/interceptors/transform.interceptor.js';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  CourseStatus,
  GradeCategory,
  GradingMethod,
  UserRole,
} from '../../generated/prisma/enums.js';

const TEST_JWT_SECRET = 'test-gradebook-secret-32chars-minimum!!';

/**
 * Supertest yêu cầu mở TCP socket kết nối loopback (127.0.0.1).
 * Trong môi trường sandbox Windows chặn loopback connection (connect EACCES),
 * tự động skip suite này để không làm đỏ test runner.
 */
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
  'Gradebook Integration (Controller + Guard + Service)',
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
      course: { findUnique: vi.fn() },
      gradeConfig: { findUnique: vi.fn(), upsert: vi.fn() },
      enrollment: { findMany: vi.fn() },
      gradeItem: { findMany: vi.fn() },
      grade: { findMany: vi.fn() },
      assignmentOverride: { findMany: vi.fn().mockResolvedValue([]) },
      quizOverride: { findMany: vi.fn().mockResolvedValue([]) },
      submission: { findMany: vi.fn().mockResolvedValue([]) },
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
        controllers: [GradebookController],
        providers: [
          GradebookService,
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

    it('returns 404 when a different teacher (IDOR) or student requests GET /courses/:courseId/gradebook', async () => {
      mockPrisma.course.findUnique.mockResolvedValue({
        id: 10n,
        ownerId: 1n,
        name: 'Khóa học Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });

      const otherTeacherToken = makeToken({
        sub: '2',
        email: 'teacher2@test.com',
        role: UserRole.TEACHER,
      });
      const studentToken = makeToken({
        sub: '3',
        email: 'student@test.com',
        role: UserRole.STUDENT,
      });

      await request(app.getHttpServer())
        .get('/courses/10/gradebook')
        .set('Authorization', `Bearer ${otherTeacherToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .get('/courses/10/gradebook')
        .set('Authorization', `Bearer ${studentToken}`)
        .expect(404);
    });

    it('returns 200 with Decimal-as-string matrix for course owner', async () => {
      mockPrisma.course.findUnique.mockResolvedValue({
        id: 10n,
        ownerId: 1n,
        name: 'Khóa học Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      mockPrisma.gradeConfig.findUnique.mockResolvedValue(null);
      mockPrisma.enrollment.findMany.mockResolvedValue([
        {
          joinedAt: new Date('2026-10-01T00:00:00Z'),
          student: {
            id: 101n,
            fullName: 'Sam Student',
            email: 'student@moodle.a',
            avatarUrl: null,
          },
        },
      ]);
      mockPrisma.gradeItem.findMany.mockResolvedValue([
        {
          id: 500n,
          courseId: 10n,
          category: GradeCategory.ASSIGNMENT,
          assignmentId: 20n,
          quizId: null,
          maxScore: new Prisma.Decimal('10.00'),
          createdAt: new Date('2026-10-05T00:00:00Z'),
          assignment: {
            id: 20n,
            title: 'Bài tập 1',
            status: ActivityStatus.PUBLISHED,
            dueAt: new Date('2026-10-20T00:00:00Z'),
          },
          quiz: null,
        },
      ]);
      mockPrisma.grade.findMany.mockResolvedValue([
        {
          gradeItemId: 500n,
          studentId: 101n,
          score: new Prisma.Decimal('9.25'),
          gradingMethod: GradingMethod.MANUAL,
          gradedAt: new Date('2026-10-12T00:00:00Z'),
        },
      ]);

      const ownerToken = makeToken({
        sub: '1',
        email: 'owner@test.com',
        role: UserRole.TEACHER,
      });

      const res = await request(app.getHttpServer())
        .get('/courses/10/gradebook')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.config.assignmentWeight).toBe('50.00');
      expect(res.body.data.config.quizWeight).toBe('50.00');
      expect(res.body.data.rows[0].assignmentAvg).toBe('9.25');
      expect(res.body.data.rows[0].finalScore).toBe('9.25');
    });

    it('validates PUT /courses/:courseId/grade-config sum = 100 and returns 200 on valid update', async () => {
      mockPrisma.course.findUnique.mockResolvedValue({
        id: 10n,
        ownerId: 1n,
        name: 'Khóa học Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });

      const ownerToken = makeToken({
        sub: '1',
        email: 'owner@test.com',
        role: UserRole.TEACHER,
      });

      await request(app.getHttpServer())
        .put('/courses/10/grade-config')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ assignmentWeight: 30, quizWeight: 60 })
        .expect(400);

      mockPrisma.gradeConfig.upsert.mockResolvedValue({
        id: 1n,
        courseId: 10n,
        assignmentWeight: new Prisma.Decimal('30.00'),
        quizWeight: new Prisma.Decimal('70.00'),
        updatedAt: new Date('2026-10-26T08:00:00Z'),
      });

      const okRes = await request(app.getHttpServer())
        .put('/courses/10/grade-config')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ assignmentWeight: 30, quizWeight: 70 })
        .expect(200);

      expect(okRes.body.data.assignmentWeight).toBe('30.00');
      expect(okRes.body.data.quizWeight).toBe('70.00');
    });
  },
);
