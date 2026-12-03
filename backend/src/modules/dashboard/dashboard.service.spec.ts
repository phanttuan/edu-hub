import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { CourseStatus, UserRole } from '../../generated/prisma/enums.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { DashboardService } from './dashboard.service.js';

const now = new Date('2026-11-10T03:00:00.000Z');
const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000);
const course = (id: bigint, code: string) => ({ id, courseCode: code, name: `Khóa ${code}` });
const dec = (n: number) => new Prisma.Decimal(n);

/** Bài tập chưa nộp (dạng select của studentWork) */
const assignment = (over: Record<string, unknown>) => ({
  id: 10n,
  title: 'BT',
  dueAt: inDays(5),
  openAt: inDays(-1),
  cutoffAt: null,
  allowLateSubmission: false,
  status: 'PUBLISHED',
  course: course(1n, 'A'),
  overrides: [],
  ...over,
});

describe('DashboardService', () => {
  let prisma: Record<string, Record<string, ReturnType<typeof vi.fn>>>;
  let service: DashboardService;

  beforeEach(() => {
    prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      assignment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      quiz: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      grade: { findMany: vi.fn().mockResolvedValue([]) },
      gradeItem: { findMany: vi.fn().mockResolvedValue([]) },
      gradeConfig: { findMany: vi.fn().mockResolvedValue([]) },
      assignmentOverride: { findMany: vi.fn().mockResolvedValue([]) },
      quizOverride: { findMany: vi.fn().mockResolvedValue([]) },
      lesson: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      submission: { findMany: vi.fn().mockResolvedValue([]), groupBy: vi.fn().mockResolvedValue([]) },
      calendarEvent: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      course: { findMany: vi.fn().mockResolvedValue([]), groupBy: vi.fn().mockResolvedValue([]) },
      user: { groupBy: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    };
    service = new DashboardService(prisma as unknown as PrismaService);
  });

  const enroll = (...list: [bigint, CourseStatus][]) =>
    prisma.enrollment.findMany.mockResolvedValue(
      list.map(([id, status]) => ({ courseId: id, course: { ...course(id, `C${id}`), status } })),
    );

  describe('học viên', () => {
    it('việc cần làm theo hạn gần nhất; chỉ hỏi khóa học đang mở (bỏ khóa đã kết thúc / lưu trữ)', async () => {
      enroll([1n, CourseStatus.ACTIVE], [2n, CourseStatus.ARCHIVED], [3n, CourseStatus.CLOSED]);
      prisma.assignment.findMany.mockResolvedValue([
        assignment({ id: 10n, title: 'BT sau', dueAt: inDays(5) }),
        assignment({ id: 11n, title: 'BT quá hạn còn nộp trễ', dueAt: inDays(-2), allowLateSubmission: true }),
      ]);
      prisma.quiz.findMany.mockResolvedValue([
        { id: 20n, title: 'Đề gần', dueAt: inDays(1), openAt: inDays(-1), status: 'PUBLISHED', course: course(1n, 'A'), attempts: [{ id: 1n }], overrides: [] },
      ]);

      const result = await service.getStudentDashboard(7n, now);

      expect(result.role).toBe(UserRole.STUDENT);
      expect(result.stats.courses).toBe(3);
      expect(result.stats.todo).toBe(3);
      expect(result.todo.map((t) => t.title)).toEqual(['BT quá hạn còn nộp trễ', 'Đề gần', 'BT sau']);
      expect(result.todo[0]).toMatchObject({ kind: 'ASSIGNMENT', overdue: true });
      expect(result.todo[1]).toMatchObject({ kind: 'QUIZ', inProgress: true, overdue: false });
      expect(prisma.assignment.findMany.mock.calls[0][0].where.courseId).toEqual({ in: [1n] });
      expect(prisma.assignment.findMany.mock.calls[0][0].where.submissions).toEqual({ none: { studentId: 7n } });
    });

    it('CS-35 "Thiếu bài": quá hạn không nhận nộp trễ, qua hạn chót nộp trễ, đã đóng; gia hạn riêng thì vẫn là việc cần làm', async () => {
      enroll([1n, CourseStatus.ACTIVE]);
      prisma.assignment.findMany.mockResolvedValue([
        assignment({ id: 1n, title: 'Không nộp trễ', dueAt: inDays(-1) }),
        assignment({ id: 2n, title: 'Qua hạn chót', dueAt: inDays(-5), allowLateSubmission: true, cutoffAt: inDays(-1) }),
        assignment({ id: 3n, title: 'Đã đóng', dueAt: inDays(3), status: 'CLOSED' }),
        assignment({ id: 4n, title: 'Được gia hạn', dueAt: inDays(-1), overrides: [{ dueAt: inDays(2), cutoffAt: null }] }),
      ]);
      prisma.quiz.findMany.mockResolvedValue([
        { id: 5n, title: 'Đề quá hạn', dueAt: inDays(-3), openAt: inDays(-9), status: 'PUBLISHED', course: course(1n, 'A'), attempts: [], overrides: [] },
      ]);

      const result = await service.getStudentDashboard(7n, now);

      expect(result.todo.map((t) => t.title)).toEqual(['Được gia hạn']);
      expect(result.todo[0].dueAt).toEqual(inDays(2));
      expect(result.stats.missing).toBe(4);
      expect(result.missing.map((m) => [m.title, m.reason])).toEqual([
        ['Đã đóng', 'CLOSED'],
        ['Không nộp trễ', 'PAST_DUE'],
        ['Đề quá hạn', 'PAST_DUE'],
        ['Qua hạn chót', 'PAST_DUE'],
      ]);
    });

    it('CS-35: điểm TB = trung bình điểm tổng kết từng khóa theo đúng hàm sổ điểm; bỏ khóa đã lưu trữ; ẩn điểm chưa công bố', async () => {
      enroll([1n, CourseStatus.ACTIVE], [2n, CourseStatus.ACTIVE], [3n, CourseStatus.ARCHIVED]);
      expect((await service.getStudentDashboard(7n, now)).stats.averageScore).toBeNull();

      const item = (id: bigint, courseId: bigint, max: number, over: Record<string, unknown> = {}) => ({
        id,
        courseId,
        category: 'ASSIGNMENT',
        maxScore: dec(max),
        assignment: { id, title: `BT ${id}`, status: 'PUBLISHED', dueAt: inDays(-1), manualGradeRelease: false, gradesReleasedAt: null, ...over },
        quiz: null,
      });
      prisma.gradeItem.findMany.mockResolvedValue([
        item(1n, 1n, 10),
        item(2n, 1n, 50),
        item(3n, 2n, 10),
        // Chưa công bố điểm → không tính
        item(4n, 2n, 10, { manualGradeRelease: true }),
      ]);
      prisma.grade.findMany.mockImplementation(async (args: { where: { gradeItemId?: unknown } }) =>
        args.where.gradeItemId
          ? [
              { id: 1n, gradeItemId: 1n, score: dec(8), gradingMethod: 'MANUAL', gradedAt: now },
              { id: 2n, gradeItemId: 2n, score: dec(45), gradingMethod: 'MANUAL', gradedAt: now },
              { id: 3n, gradeItemId: 3n, score: dec(6), gradingMethod: 'MANUAL', gradedAt: now },
              { id: 4n, gradeItemId: 4n, score: dec(1), gradingMethod: 'MANUAL', gradedAt: now },
            ]
          : [],
      );

      const result = await service.getStudentDashboard(7n, now);
      // Khóa 1: bài tập (8 + 9)/2 = 8.5, chỉ có nhóm bài tập → tổng kết 8.5 ; khóa 2: 6 (đầu điểm chưa công bố bị loại)
      expect(result.stats.averageScore).toBe(7.25);
      expect(result.stats.averageCourseCount).toBe(2);
      expect(result.stats.gradedItems).toBe(3);
      // Khóa đã lưu trữ không đưa vào phép tính
      expect(prisma.gradeItem.findMany.mock.calls.at(-1)![0].where.courseId).toEqual({ in: [1n, 2n] });
      // Điểm mới nhất cũng loại điểm chưa công bố
      expect(prisma.grade.findMany.mock.calls.find((c) => c[0].take)![0].where.NOT).toEqual({
        gradeItem: { assignment: { is: { manualGradeRelease: true, gradesReleasedAt: null } } },
      });
    });

    it('CS-35: "Sự kiện trong 7 ngày tới" đếm bằng truy vấn riêng, gồm cả hạn bài tập / đề kiểm tra', async () => {
      enroll([1n, CourseStatus.ACTIVE]);
      prisma.calendarEvent.count.mockResolvedValue(9);
      prisma.assignment.count.mockResolvedValue(2);
      prisma.quiz.count.mockResolvedValue(1);

      const result = await service.getStudentDashboard(7n, now);
      expect(result.stats.upcomingEvents).toBe(12);
      const range = { gte: now, lte: inDays(7) };
      const expectedFilter = expect.objectContaining({ OR: [
        { overrides: { some: { studentId: 7n, dueAt: range } } },
        { dueAt: range, overrides: { none: { studentId: 7n, dueAt: { not: null } } } },
      ] });
      expect(prisma.assignment.count).toHaveBeenCalledWith({ where: expectedFilter });
      expect(prisma.quiz.count).toHaveBeenCalledWith({ where: expectedFilter });
    });

    it('trang Điểm số: mọi khóa (kể cả đã lưu trữ), từng đầu điểm, điểm chưa công bố không lộ', async () => {
      enroll([1n, CourseStatus.ARCHIVED]);
      prisma.gradeItem.findMany.mockResolvedValue([
        {
          id: 4n,
          courseId: 1n,
          category: 'ASSIGNMENT',
          maxScore: dec(10),
          assignment: { id: 40n, title: 'BT ẩn', status: 'PUBLISHED', dueAt: inDays(-1), manualGradeRelease: true, gradesReleasedAt: null },
          quiz: null,
        },
      ]);
      prisma.grade.findMany.mockResolvedValue([{ id: 1n, gradeItemId: 4n, score: dec(9), gradingMethod: 'MANUAL', gradedAt: now }]);

      const res = await service.getStudentGrades(7n);
      expect(res.courses).toHaveLength(1);
      expect(res.courses[0].course.status).toBe('ARCHIVED');
      expect(res.courses[0].items[0]).toMatchObject({ title: 'BT ẩn', score: null, pendingRelease: true });
      prisma.assignmentOverride.findMany.mockResolvedValue([{ assignmentId: 40n, dueAt: inDays(2) }]);
      const extended = await service.getStudentGrades(7n);
      expect(extended.courses[0].items[0].dueAt).toEqual(inDays(2));
      expect(res.courses[0].finalScore).toBeNull();
      // Khóa đã lưu trữ không tính vào điểm trung bình chung
      expect(res.averageScore).toBeNull();
    });
  });

  describe('giáo viên', () => {
    const a1 = { id: 10n, title: 'BT 1', courseId: 1n, dueAt: inDays(-1) };
    const a2 = { id: 11n, title: 'BT 2', courseId: 1n, dueAt: inDays(-3) };
    const sub = (id: bigint, studentId: bigint, submittedAt: Date, assignment: typeof a1, isLate = false) => ({
      id,
      studentId,
      submittedAt,
      isLate,
      student: { id: studentId, fullName: `HV ${studentId}` },
      assignment,
    });

    const enrollments = [
      { courseId: 1n, studentId: 100n },
      { courseId: 1n, studentId: 101n },
    ];
    const submissions = [
      sub(1n, 100n, inDays(-1), a1),
      sub(2n, 101n, inDays(-2), a1, true),
      sub(3n, 999n, inDays(-9), a1), // đã bị gỡ khỏi khóa học
      sub(4n, 100n, inDays(-5), a2),
    ];

    beforeEach(() => {
      prisma.course.findMany.mockResolvedValue([course(1n, 'A')]);
      prisma.enrollment.findMany.mockResolvedValue(enrollments);
      prisma.submission.findMany.mockResolvedValue(submissions);
      // Mô phỏng các truy vấn tổng hợp trên cùng bộ dữ liệu (đúng điều kiện where mà service gửi xuống)
      prisma.user.count.mockImplementation(async ({ where }: any) => {
        const ids = where.enrollments.some.courseId.in as bigint[];
        return new Set(enrollments.filter((e) => ids.includes(e.courseId)).map((e) => e.studentId)).size;
      });
      prisma.submission.groupBy.mockImplementation(async ({ where }: any) => {
        const groups = new Map<bigint, { assignmentId: bigint; _count: { _all: number }; _min: { submittedAt: Date } }>();
        for (const s of submissions) {
          const ok = where.OR.some(
            (b: any) =>
              b.assignment.courseId === s.assignment.courseId &&
              enrollments.some((e) => e.courseId === b.student.enrollments.some.courseId && e.studentId === s.studentId),
          );
          if (!ok) continue;
          const g = groups.get(s.assignment.id) ?? { assignmentId: s.assignment.id, _count: { _all: 0 }, _min: { submittedAt: s.submittedAt } };
          g._count._all += 1;
          if (s.submittedAt < g._min.submittedAt) g._min.submittedAt = s.submittedAt;
          groups.set(s.assignment.id, g);
        }
        return [...groups.values()];
      });
      prisma.assignment.findMany.mockImplementation(async ({ where }: any) =>
        where?.id?.in ? [a1, a2].filter((a) => where.id.in.includes(a.id)) : [],
      );
    });

    it('NC-A2: đếm bài chờ chấm bằng groupBy — bỏ bài của học viên đã bị gỡ; bài chờ lâu nhất lên đầu', async () => {
      const result = await service.getTeacherDashboard(5n, now);
      expect(result.stats).toMatchObject({ courses: 1, students: 2, toGrade: 3 });
      expect(result.toGrade.map((a) => [a.title, a.pending])).toEqual([
        ['BT 2', 1],
        ['BT 1', 2],
      ]);
      // Không còn tải toàn bộ bài nộp / ghi danh về để đếm
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
      expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
      const where = prisma.submission.groupBy.mock.calls[0][0].where;
      expect(where).toMatchObject({ status: 'SUBMITTED', assignment: { courseId: { in: [1n] }, deletedAt: null, module: { deletedAt: null } } });
    });

    it('NC-A2: kết quả trên trang tổng quan y hệt cách tính đầy đủ của trang "Cần chấm" (cùng dữ liệu)', async () => {
      const [dash, queue] = [await service.getTeacherDashboard(5n, now), await service.getTeacherGradingQueue(5n)];
      expect(dash.stats.toGrade).toBe(queue.total);
      expect(dash.toGrade).toEqual(
        queue.assignments.map((a) => ({
          id: a.id,
          title: a.title,
          course: a.course,
          dueAt: a.dueAt,
          pending: a.pending,
          oldestSubmittedAt: a.oldestSubmittedAt,
        })),
      );
    });

    it('trang Cần chấm: đầy đủ bài nộp chờ chấm theo bài tập, kèm học viên và nộp trễ', async () => {
      const res = await service.getTeacherGradingQueue(5n);
      expect(res.total).toBe(3);
      expect(res.assignments[1]).toMatchObject({ title: 'BT 1', pending: 2, late: 1, course: { id: '1', courseCode: 'A' } });
      expect(res.assignments[1].submissions.map((s) => s.student.fullName)).toEqual(['HV 100', 'HV 101']);
    });

    it('bản nháp: gộp bài học / bài tập / đề kiểm tra chưa xuất bản, cái vừa sửa gần nhất lên đầu', async () => {
      prisma.lesson.findMany.mockResolvedValue([
        { id: 30n, title: 'Bài học nháp', updatedAt: inDays(-3), module: { courseId: 1n } },
      ]);
      prisma.assignment.findMany.mockImplementation(async ({ where }: any) =>
        where?.status === 'DRAFT' ? [{ id: 10n, title: 'BT nháp', updatedAt: inDays(-1), courseId: 1n }] : [],
      );
      prisma.quiz.findMany.mockResolvedValue([{ id: 20n, title: 'Đề nháp', updatedAt: inDays(-2), courseId: 1n }]);
      // Tổng số bản nháp đếm riêng (danh sách chỉ nạp vài bản mới nhất)
      prisma.lesson.count.mockResolvedValue(4);
      prisma.assignment.count.mockImplementation(async ({ where }: any) => (where?.status === 'DRAFT' ? 2 : 0));
      prisma.quiz.count.mockImplementation(async ({ where }: any) => (where?.status === 'DRAFT' ? 1 : 0));

      const result = await service.getTeacherDashboard(5n, now);

      expect(result.stats.drafts).toBe(7);
      expect(result.drafts.map((d) => [d.kind, d.title])).toEqual([
        ['ASSIGNMENT', 'BT nháp'],
        ['QUIZ', 'Đề nháp'],
        ['LESSON', 'Bài học nháp'],
      ]);
      expect(prisma.lesson.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          // NC-A5: bỏ bài học / chủ đề trong thùng rác
          where: expect.objectContaining({ status: 'DRAFT', type: { not: 'LABEL' }, deletedAt: null }),
          orderBy: { updatedAt: 'desc' },
          take: 6,
        }),
      );
    });
  });

  describe('NC-B23: đệm theo người dùng', () => {
    it('khóa đệm riêng từng người + vai trò; TTL ngắn', async () => {
      const cache = { wrapVersioned: vi.fn(async (_ns: string, _k: string, _ttl: number, loader: () => Promise<unknown>) => loader()) };
      const cached = new DashboardService(prisma as unknown as PrismaService, cache as never);
      await cached.getStudentDashboardCached(7n);
      await cached.getTeacherDashboardCached(8n);
      expect(cache.wrapVersioned.mock.calls.map((c) => [c[0], c[1]])).toEqual([
        ['dashboard:user:7', 'STUDENT'],
        ['dashboard:user:8', 'TEACHER'],
      ]);
      for (const call of cache.wrapVersioned.mock.calls) {
        expect(call[2]).toBeGreaterThanOrEqual(30_000);
        expect(call[2]).toBeLessThanOrEqual(60_000);
      }
    });
  });

  describe('NC-A5: bỏ mục trong thùng rác', () => {
    it('việc cần làm / tiến độ / đầu điểm của học viên lọc deletedAt', async () => {
      enroll([1n, CourseStatus.ACTIVE]);
      await service.getStudentDashboard(7n, now);
      const todoWhere = prisma.assignment.findMany.mock.calls[0][0].where;
      expect(todoWhere).toMatchObject({ deletedAt: null, hiddenFromCourse: false, module: { hiddenFromCourse: false, deletedAt: null } });
      expect(prisma.quiz.findMany.mock.calls[0][0].where).toMatchObject({ deletedAt: null, module: { deletedAt: null } });
      expect(prisma.assignment.count.mock.calls[0][0].where).toMatchObject({ deletedAt: null });
      expect(prisma.gradeItem.findMany.mock.calls[0][0].where.NOT).toEqual([
        { assignment: { is: { deletedAt: { not: null } } } },
        { quiz: { is: { deletedAt: { not: null } } } },
      ]);
    });
  });

  it('quản trị: tổng hợp người dùng theo vai trò và khóa học theo trạng thái', async () => {
    prisma.user.groupBy.mockResolvedValue([
      { role: UserRole.STUDENT, _count: { _all: 40 } },
      { role: UserRole.TEACHER, _count: { _all: 5 } },
      { role: UserRole.ADMIN, _count: { _all: 1 } },
    ]);
    prisma.user.count.mockResolvedValueOnce(2).mockResolvedValueOnce(6);
    prisma.course.groupBy.mockResolvedValue([
      { status: CourseStatus.ACTIVE, _count: { _all: 7 } },
      { status: CourseStatus.ARCHIVED, _count: { _all: 3 } },
    ]);
    prisma.enrollment.count.mockResolvedValue(120);

    const result = await service.getAdminDashboard(now);

    expect(result.stats).toMatchObject({
      users: 46,
      students: 40,
      teachers: 5,
      admins: 1,
      lockedUsers: 2,
      newUsersLast7Days: 6,
      courses: 10,
      activeCourses: 7,
      closedCourses: 0,
      archivedCourses: 3,
      activeEnrollments: 120,
    });
  });
});
