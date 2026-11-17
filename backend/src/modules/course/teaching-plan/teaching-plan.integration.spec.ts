import { randomUUID } from 'node:crypto';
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
import { CalendarService } from '../../calendar/calendar.service.js';
import type { CloudinaryService } from '../../resource/cloudinary.service.js';
import type { NotificationService } from '../../notification/notification.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { TeachingPlanService } from './teaching-plan.service.js';

// Explicit opt-in; never fall back to DATABASE_URL or the repository's shared DB.
const databaseUrl = process.env.TEACHING_PLAN_TEST_DATABASE_URL;
describe.skipIf(!databaseUrl)(
  'Teaching plan isolated PostgreSQL transactions',
  () => {
    let db: PrismaService,
      service: TeachingPlanService,
      calendar: CalendarService;
    let teacherId: bigint, courseId: bigint;
    const courseIds: bigint[] = [];
    const notifications = {
      notifyCourseStudents: vi.fn().mockResolvedValue(0),
    };
    const input = {
      subjectName: 'Integration',
      startDate: '2028-02-26',
      weekCount: 1,
      sessionsPerWeek: 2,
    };
    const payload = () => ({
      input,
      applyKey: randomUUID(),
      createCalendarEvents: true,
      weeks: [
        {
          title: 'New week',
          isReviewWeek: false,
          items: [
            {
              clientKey: 'lesson',
              kind: 'LESSON',
              title: 'Lesson',
              summary: 'Outline',
              sessionNumber: 1,
            },
            {
              clientKey: 'assignment',
              kind: 'ASSIGNMENT',
              title: 'Assignment',
              summary: '',
              sessionNumber: 1,
              maxScore: 10,
              openAt: '2028-02-26T00:00:00+07:00',
              dueAt: '2028-03-03T23:59:00+07:00',
            },
            {
              clientKey: 'quiz',
              kind: 'QUIZ',
              title: 'Quiz',
              summary: '',
              sessionNumber: 2,
              scoringEnabled: true,
              openAt: '2028-02-26T00:00:00+07:00',
              dueAt: '2028-03-03T23:59:00+07:00',
              milestoneStartAt: '2028-02-28T09:00:00+07:00',
              milestoneEndAt: '2028-02-28T10:00:00+07:00',
            },
          ],
        },
      ],
    });

    beforeAll(async () => {
      const url = new URL(databaseUrl!);
      if (
        !url.pathname.endsWith('_teaching_plan_test') ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )
        throw new Error(
          'Use an isolated localhost database named *_teaching_plan_test, migrated separately.',
        );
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
      calendar = new CalendarService(
        db,
        notifications as unknown as NotificationService,
      );
      service = new TeachingPlanService(
        db,
        {} as AiService,
        new ConfigService({ JWT_SECRET: 'test-only' }),
        new JwtService(),
        learning,
        new AssignmentService(db),
        new QuizService(db),
        calendar,
        notifications as unknown as NotificationService,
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
        ['New week', 1],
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
      ).toBe(1);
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

    it('rolls back modules, drafts, grades, dates and baseline when event insertion fails', async () => {
      vi.spyOn(calendar, 'createEvent').mockRejectedValueOnce(
        new Error('forced event failure'),
      );
      await expect(
        service.apply(teacherId, courseId, payload()),
      ).rejects.toThrow('forced event failure');
      expect(await db.module.count({ where: { courseId } })).toBe(1);
      expect(await db.lesson.count({ where: { module: { courseId } } })).toBe(
        0,
      );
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
  },
);
