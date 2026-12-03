import { describe, expect, it, vi } from 'vitest';
import { LearningContentService } from '../../learning-content/learning-content.service.js';
import { AssignmentService } from '../../assignment/assignment.service.js';
import { QuizService } from '../../quiz/quiz.service.js';
import { CalendarService } from '../../calendar/calendar.service.js';

describe('Teaching plan creation helpers use only the supplied transaction', () => {
  it('keeps grade creation, ownership, ordering and calendar linkage inside tx and defers side effects', async () => {
    const globalDb: any = {};
    const notifications: any = { notifyCourseStudents: vi.fn() };
    const cache: any = { delByPrefix: vi.fn() };
    const create = (id: bigint) =>
      vi.fn().mockImplementation(({ data }) => ({
        ...data,
        id,
        createdAt: new Date(),
        updatedAt: new Date(),
        course: null,
        tagCourse: null,
      }));
    const tx: any = {
      course: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: 2n, ownerId: 1n, status: 'ACTIVE' }),
      },
      module: {
        findUnique: vi.fn().mockResolvedValue({ courseId: 2n }),
        findFirst: vi.fn().mockResolvedValue({ orderIndex: 3 }),
        create: create(20n),
      },
      lesson: {
        findFirst: vi.fn().mockResolvedValue({ orderIndex: 4 }),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: 4 } }),
        create: create(21n),
      },
      assignment: {
        findFirst: vi.fn().mockResolvedValue({ orderIndex: 5 }),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: 5 } }),
        create: create(22n),
      },
      quiz: {
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
        create: create(23n),
        findUnique: vi.fn().mockResolvedValue({ courseId: 2n }),
        // Lịch đọc đề còn hoạt động bằng findFirst (bỏ qua đề đã xóa mềm)
        findFirst: vi.fn().mockResolvedValue({ courseId: 2n }),
      },
      gradeItem: { create: create(24n) },
      calendarEvent: { create: create(25n) },
    };
    const learning = new LearningContentService(
      globalDb,
      {} as any,
      notifications,
      cache,
    );
    await learning.createModule(1n, 'TEACHER', 2n, { title: 'Week' }, tx);
    await learning.createLesson(
      1n,
      'TEACHER',
      20n,
      {
        title: 'Lesson',
        type: 'PAGE',
        content: '<p>Outline</p>',
        status: 'DRAFT',
      },
      tx,
    );
    const dates = {
      openAt: '2028-02-26T00:00:00+07:00',
      dueAt: '2028-03-03T23:59:00+07:00',
    };
    await new AssignmentService(globalDb).create(
      1n,
      2n,
      { moduleId: '20', title: 'Assignment', maxScore: 10, ...dates },
      tx,
    );
    await new QuizService(globalDb).create(
      1n,
      2n,
      { moduleId: '20', title: 'Quiz', scoringEnabled: true, ...dates },
      tx,
    );
    await new CalendarService(globalDb, notifications).createEvent(
      { id: 1n, role: 'TEACHER' },
      {
        scope: 'COURSE',
        courseId: '2',
        title: 'Milestone',
        linkedType: 'QUIZ',
        linkedId: '23',
        startAt: dates.openAt,
        endAt: dates.dueAt,
      },
      tx,
    );
    expect(tx.module.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderIndex: 4 }),
      }),
    );
    expect(tx.lesson.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderIndex: 6, status: 'DRAFT' }),
      }),
    );
    expect(tx.assignment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orderIndex: 6, status: 'DRAFT' }),
      }),
    );
    expect(tx.gradeItem.create).toHaveBeenCalledTimes(2);
    expect(
      tx.gradeItem.create.mock.calls.map(([arg]: any) => [
        arg.data.category,
        String(arg.data.maxScore),
      ]),
    ).toEqual([
      ['ASSIGNMENT', '10'],
      ['QUIZ', '0'],
    ]);
    expect(tx.calendarEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ linkedQuizId: 23n }),
      }),
    );
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    expect(cache.delByPrefix).not.toHaveBeenCalled();
    tx.course.findUnique.mockResolvedValue({
      id: 2n,
      ownerId: 9n,
      status: 'ACTIVE',
    });
    await expect(
      learning.createModule(1n, 'TEACHER', 2n, { title: 'Week' }, tx),
    ).rejects.toThrow();
  });
});
