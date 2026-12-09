import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UserRole } from '../../generated/prisma/enums.js';
import { CalendarService } from './calendar.service.js';

/** NC-A2 / NC-A5: hạn bài tập / đề trên lịch — thống kê lớp bằng truy vấn tổng hợp, bỏ mục trong thùng rác */
describe('CalendarService — hạn hoạt động trên lịch', () => {
  let prisma: any;
  let service: CalendarService;
  const teacher = { id: 10n, role: UserRole.TEACHER };
  const student = { id: 50n, role: UserRole.STUDENT };
  const course = { id: 1n, name: 'Web', courseCode: 'WEB' };
  const due = new Date('2026-12-01T00:00:00.000Z');

  beforeEach(() => {
    prisma = {
      course: { findMany: vi.fn().mockResolvedValue([{ id: 1n }, { id: 2n }]) },
      enrollment: {
        findMany: vi.fn().mockResolvedValue([{ courseId: 1n }]),
        groupBy: vi.fn().mockResolvedValue([
          { courseId: 1n, _count: { _all: 30 } },
          { courseId: 2n, _count: { _all: 12 } },
        ]),
      },
      calendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
      assignment: {
        findMany: vi.fn().mockResolvedValue([
          { id: 7n, title: 'Lab 1', description: null, maxScore: { toFixed: () => '10.00' }, openAt: due, dueAt: due, allowLateSubmission: false, courseId: 1n, status: 'PUBLISHED', course },
          { id: 8n, title: 'Lab 2', description: null, maxScore: { toFixed: () => '10.00' }, openAt: due, dueAt: due, allowLateSubmission: false, courseId: 2n, status: 'PUBLISHED', course: { ...course, id: 2n } },
        ]),
      },
      quiz: {
        findMany: vi.fn().mockResolvedValue([
          { id: 9n, title: 'Quiz', instructions: null, openAt: due, dueAt: due, durationMinutes: null, maxAttempts: 2, courseId: 1n, status: 'PUBLISHED', course, gradeItem: null },
        ]),
      },
      submission: { findMany: vi.fn().mockResolvedValue([]), groupBy: vi.fn().mockResolvedValue([{ assignmentId: 7n, _count: { _all: 25 } }]) },
      quizAttempt: { findMany: vi.fn().mockResolvedValue([]) },
      grade: { findMany: vi.fn().mockResolvedValue([]) },
      $queryRaw: vi.fn().mockResolvedValue([{ quizId: 9n, count: 18 }]),
    };
    service = new CalendarService(prisma);
  });

  it('giáo viên: số đã nộp / đã làm / sĩ số lấy từ groupBy + COUNT(DISTINCT), không tải từng dòng', async () => {
    const events = (await service.listEvents(teacher, {})) as any[];
    const byId = new Map(events.map((e) => [e.id, e]));
    expect(byId.get('assignment-7').activity.stats).toEqual({ done: 25, total: 30 });
    expect(byId.get('assignment-8').activity.stats).toEqual({ done: 0, total: 12 });
    expect(byId.get('quiz-9').activity.stats).toEqual({ done: 18, total: 30 });

    // Bài nộp chỉ tính học viên ĐANG học đúng khóa của bài tập
    const where = prisma.submission.groupBy.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { assignmentId: { in: [7n] }, student: { enrollments: { some: { courseId: 1n, status: 'ACTIVE' } } } },
      { assignmentId: { in: [8n] }, student: { enrollments: { some: { courseId: 2n, status: 'ACTIVE' } } } },
    ]);
    expect(prisma.enrollment.groupBy.mock.calls[0][0]).toMatchObject({
      by: ['courseId'],
      where: { courseId: { in: [1n, 2n] }, status: 'ACTIVE' },
    });
    const sql = prisma.$queryRaw.mock.calls[0][0].join('?');
    expect(sql).toContain('COUNT(DISTINCT qa.student_id)');
    // Không còn tải toàn bộ bài nộp / lượt làm / ghi danh
    expect(prisma.submission.findMany).not.toHaveBeenCalled();
    expect(prisma.quizAttempt.findMany).not.toHaveBeenCalled();
  });

  it('học viên: không chạy thống kê lớp', async () => {
    await service.listEvents(student, {});
    expect(prisma.submission.groupBy).not.toHaveBeenCalled();
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('NC-A5: bỏ bài tập / đề / chủ đề trong thùng rác (giáo viên và học viên)', async () => {
    await service.listEvents(teacher, {});
    expect(prisma.assignment.findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null, module: { deletedAt: null } });
    expect(prisma.quiz.findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null, module: { deletedAt: null } });

    await service.listEvents(student, {});
    expect(prisma.assignment.findMany.mock.calls[1][0].where).toMatchObject({
      deletedAt: null,
      hiddenFromCourse: false,
      module: { deletedAt: null, hiddenFromCourse: false },
    });
  });
});
