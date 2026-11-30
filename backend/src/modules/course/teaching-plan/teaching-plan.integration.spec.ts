import { randomUUID } from 'node:crypto';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../../database/prisma.service.js';
import { LearningContentService } from '../../learning-content/learning-content.service.js';
import { AssignmentService } from '../../assignment/assignment.service.js';
import { QuizService } from '../../quiz/quiz.service.js';
import type { CloudinaryService } from '../../resource/cloudinary.service.js';
import type { NotificationService } from '../../notification/notification.service.js';
import type { AiService } from '../../ai/ai.service.js';
import type { ResourceUploadService } from '../../resource/resource-upload.service.js';
import { TeachingPlanService } from './teaching-plan.service.js';
import { CacheService } from '../../../common/redis/cache.service.js';
import { readAiConfig } from '../../../config/ai.config.js';

const databaseUrl = process.env.DATABASE_URL;
describe.skipIf(!databaseUrl)('Teaching plan PostgreSQL transactions', () => {
  let db: PrismaService, service: TeachingPlanService, quizzes: QuizService;
  let teacherId: bigint, courseId: bigint;
  const courseIds: bigint[] = [];
  const notifications = {
    notifyCourseStudents: vi.fn().mockResolvedValue(0),
  };
  const input = {
    subjectName: 'Integration',
    learningObjectives: 'Understand and apply the course concepts.',
    mainTopics: 'Introduction\nPractice\nAssessment',
    syllabus: 'Course outline',
    moduleCount: 1,
  };
  const payload = () => ({
    input,
    applyKey: randomUUID(),
    modules: [
      {
        title: 'New week',
        items: [
          {
            clientKey: 'lesson',
            kind: 'LESSON',
            lessonType: 'PAGE',
            content: '<p>Lesson</p>',
            title: 'Lesson',
            summary: 'Outline',
            status: 'DRAFT',
          },
          {
            clientKey: 'assignment',
            kind: 'ASSIGNMENT',
            title: 'Assignment',
            summary: '',
            status: 'DRAFT',
            maxScore: 10,
            openAt: '2028-02-26T00:00:00+07:00',
            dueAt: '2028-03-03T23:59:00+07:00',
          },
          {
            clientKey: 'quiz',
            kind: 'QUIZ',
            title: 'Quiz',
            summary: '',
            status: 'DRAFT',
            scoringEnabled: true,
            openAt: '2028-02-26T00:00:00+07:00',
            dueAt: '2028-03-03T23:59:00+07:00',
          },
        ],
      },
    ],
  });

  beforeAll(async () => {
    db = new PrismaService(new ConfigService({ DATABASE_URL: databaseUrl }));
    await db.$connect();
    const teacher = await db.user.create({
      data: {
        email: `plan-${randomUUID()}@example.test`,
        fullName: 'Plan test',
        passwordHash: 'test-only-not-login',
        role: 'TEACHER',
        status: 'ACTIVE',
      },
    });
    teacherId = teacher.id;
    const learning = new LearningContentService(db, {} as CloudinaryService);
    quizzes = new QuizService(db);
    service = new TeachingPlanService(
      db,
      {} as AiService,
      new ConfigService({ JWT_SECRET: 'test-only' }),
      new JwtService(),
      learning,
      new AssignmentService(db),
      quizzes,
      {
        prepareLessonFiles: async () => [
          {
            storageKey: `raw:classroom-hub/teaching-plan/integration-${randomUUID()}`,
            fileName: 'test.pdf',
            size: 20,
            mimeType: 'application/pdf',
          },
        ],
      } as unknown as ResourceUploadService,
      {
        destroy: vi.fn(),
        destroyMany: vi.fn(),
      } as unknown as CloudinaryService,
      notifications as unknown as NotificationService,
      new CacheService(),
      readAiConfig({}),
      new RedisLockService(),
    );
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    notifications.notifyCourseStudents.mockClear();
    const course = await db.course.create({
      data: {
        ownerId: teacherId,
        courseCode: randomUUID().replaceAll('-', '').slice(0, 8),
        name: 'Plan integration',
        modules: {
          create: { title: 'Existing', orderIndex: 1, isDefault: true },
        },
      },
    });
    courseId = course.id;
    courseIds.push(courseId);
  });
  afterAll(async () => {
    if (!db) return;
    try {
      // Only rows owned by this test run; never truncate/reset a database.
      if (courseIds.length)
        await db.teachingPlanFile.deleteMany({
          where: { courseId: { in: courseIds }, userId: teacherId },
        });
      if (courseIds.length)
        await db.course.deleteMany({
          where: { id: { in: courseIds }, ownerId: teacherId },
        });
      if (teacherId) await db.user.delete({ where: { id: teacherId } });
    } finally {
      await db.$disconnect();
    }
  });

  it('serializes two identical apply requests and stores one complete set of drafts/grades/events', async () => {
    const data = payload();
    const results = await Promise.all([
      service.apply(teacherId, courseId, data),
      service.apply(teacherId, courseId, data),
    ]);
    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(await db.teachingPlan.count({ where: { courseId } })).toBe(1);
    const modules = await db.module.findMany({
      where: { courseId },
      orderBy: { orderIndex: 'asc' },
    });
    expect(modules.map((m) => [m.title, m.plannedWeek])).toEqual([
      ['Existing', null],
      ['New week', null],
    ]);
    expect(
      await db.lesson.count({
        where: { module: { courseId }, status: 'DRAFT' },
      }),
    ).toBe(1);
    expect(
      await db.assignment.count({ where: { courseId, status: 'DRAFT' } }),
    ).toBe(1);
    expect(
      await db.quiz.count({
        where: { courseId, status: 'DRAFT', quizQuestions: { none: {} } },
      }),
    ).toBe(1);
    expect(await db.gradeItem.count({ where: { courseId } })).toBe(2);
    expect(
      await db.calendarEvent.count({ where: { courseId, scope: 'COURSE' } }),
    ).toBe(0);
    await db.course.update({
      where: { id: courseId },
      data: { status: 'ARCHIVED' },
    });
    expect((await service.apply(teacherId, courseId, data)).replayed).toBe(
      true,
    );
  });

  it('rejects a competing different key without creating a second set', async () => {
    const results = await Promise.allSettled([
      service.apply(teacherId, courseId, payload()),
      service.apply(teacherId, courseId, payload()),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(await db.module.count({ where: { courseId } })).toBe(2);
    expect(await db.teachingPlan.count({ where: { courseId } })).toBe(1);
  });
  it('keeps staged files on rollback, attaches them atomically and publishes only selected items', async () => {
    const [file] = await service.stageFile(teacherId, courseId, 'lesson', [{} as Express.Multer.File]);
    const data = payload();
    Object.assign(data.modules[0].items[0], {
      lessonType: 'FILE',
      fileTokens: [file.token],
      status: 'PUBLISHED',
    });
    data.modules[0].items[1].status = 'PUBLISHED';
    vi.spyOn(quizzes, 'create').mockRejectedValueOnce(
      new Error('forced file rollback'),
    );
    await expect(service.apply(teacherId, courseId, data)).rejects.toThrow(
      'forced file rollback',
    );
    expect(
      await db.teachingPlanFile.count({
        where: { courseId, userId: teacherId },
      }),
    ).toBe(1);
    expect(
      await db.resource.count({
        where: { uploadedBy: teacherId, lesson: { module: { courseId } } },
      }),
    ).toBe(0);
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    await service.apply(teacherId, courseId, data);
    expect(
      await db.teachingPlanFile.count({
        where: { courseId, userId: teacherId },
      }),
    ).toBe(0);
    expect(
      await db.resource.count({
        where: {
          uploadedBy: teacherId,
          lesson: { module: { courseId }, type: 'FILE', status: 'PUBLISHED' },
        },
      }),
    ).toBe(1);
    expect(
      await db.assignment.count({ where: { courseId, status: 'PUBLISHED' } }),
    ).toBe(1);
    expect(notifications.notifyCourseStudents).toHaveBeenCalledTimes(1); // CS-33: gộp một thông báo
  });

  it('rolls back modules, drafts, grades, dates and baseline when quiz creation fails', async () => {
    vi.spyOn(quizzes, 'create').mockRejectedValueOnce(
      new Error('forced quiz failure'),
    );
    await expect(service.apply(teacherId, courseId, payload())).rejects.toThrow(
      'forced quiz failure',
    );
    expect(await db.module.count({ where: { courseId } })).toBe(1);
    expect(await db.lesson.count({ where: { module: { courseId } } })).toBe(0);
    expect(await db.assignment.count({ where: { courseId } })).toBe(0);
    expect(await db.quiz.count({ where: { courseId } })).toBe(0);
    expect(await db.gradeItem.count({ where: { courseId } })).toBe(0);
    expect(await db.calendarEvent.count({ where: { courseId } })).toBe(0);
    expect(await db.teachingPlan.count({ where: { courseId } })).toBe(0);
    expect(
      await db.course.findUnique({
        where: { id: courseId },
        select: { startDate: true, endDate: true, weekCount: true },
      }),
    ).toEqual({ startDate: null, endDate: null, weekCount: null });
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
  });
});
