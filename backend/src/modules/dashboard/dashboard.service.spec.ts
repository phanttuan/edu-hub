import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { CourseStatus, UserRole } from '../../generated/prisma/enums.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { DashboardService } from './dashboard.service.js';

const now = new Date('2026-11-10T03:00:00.000Z');
const inDays = (n: number) => new Date(now.getTime() + n * 86_400_000);
const course = (id: bigint, code: string) => ({ id, courseCode: code, name: `Khóa ${code}` });
const dec = (n: number) => new Prisma.Decimal(n);

describe('DashboardService', () => {
  let prisma: Record<string, Record<string, ReturnType<typeof vi.fn>>>;
  let service: DashboardService;

  beforeEach(() => {
    prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      assignment: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      quiz: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      grade: { findMany: vi.fn().mockResolvedValue([]) },
      lesson: { findMany: vi.fn().mockResolvedValue([]) },
      submission: { findMany: vi.fn().mockResolvedValue([]) },
      calendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
      course: { findMany: vi.fn().mockResolvedValue([]), groupBy: vi.fn().mockResolvedValue([]) },
      user: { groupBy: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
    };
    service = new DashboardService(prisma as unknown as PrismaService);
  });

  describe('sinh viên', () => {
    it('gộp bài tập chưa nộp và đề chưa làm theo hạn gần nhất; chỉ hỏi các khóa học chưa lưu trữ', async () => {
      prisma.enrollment.findMany.mockResolvedValue([
        { courseId: 1n, course: { status: CourseStatus.ACTIVE } },
        { courseId: 2n, course: { status: CourseStatus.ARCHIVED } },
      ]);
      prisma.assignment.findMany.mockResolvedValue([
        { id: 10n, title: 'BT sau', dueAt: inDays(5), openAt: inDays(-1), course: course(1n, 'A') },
        { id: 11n, title: 'BT quá hạn còn nộp trễ', dueAt: inDays(-2), openAt: inDays(-9), course: course(1n, 'A') },
      ]);
      prisma.quiz.findMany.mockResolvedValue([
        { id: 20n, title: 'Đề gần', dueAt: inDays(1), openAt: inDays(-1), course: course(1n, 'A'), attempts: [{ id: 1n }] },
      ]);

      const result = await service.getStudentDashboard(7n, now);

      expect(result.role).toBe(UserRole.STUDENT);
      expect(result.stats.courses).toBe(2);
      expect(result.stats.todo).toBe(3);
      expect(result.todo.map((t) => t.title)).toEqual(['BT quá hạn còn nộp trễ', 'Đề gần', 'BT sau']);
      expect(result.todo[0]).toMatchObject({ kind: 'ASSIGNMENT', overdue: true });
      expect(result.todo[1]).toMatchObject({ kind: 'QUIZ', inProgress: true, overdue: false });
      // Khóa đã lưu trữ (id 2) không nằm trong phạm vi "việc cần làm"
      expect(prisma.assignment.findMany.mock.calls[0][0].where.courseId).toEqual({ in: [1n] });
      // Chỉ lấy bài chính sinh viên này chưa nộp
      expect(prisma.assignment.findMany.mock.calls[0][0].where.submissions).toEqual({ none: { studentId: 7n } });
    });

    it('điểm trung bình quy về thang 10 trên mọi đầu điểm; chưa có điểm → null', async () => {
      prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n, course: { status: CourseStatus.ACTIVE } }]);
      expect((await service.getStudentDashboard(7n, now)).stats.averageScore).toBeNull();

      const gradeItem = (max: number, title: string) => ({
        maxScore: dec(max),
        course: course(1n, 'A'),
        assignment: { id: 10n, title },
        quiz: null,
      });
      prisma.grade.findMany.mockResolvedValue([
        { id: 1n, score: dec(8), gradedAt: now, gradeItem: gradeItem(10, 'BT 1') },
        { id: 2n, score: dec(45), gradedAt: now, gradeItem: gradeItem(50, 'BT 2') },
      ]);

      const result = await service.getStudentDashboard(7n, now);
      // 8/10 → 8.0 ; 45/50 → 9.0 ; trung bình 8.5
      expect(result.stats.averageScore).toBe(8.5);
      expect(result.recentGrades[0]).toMatchObject({ title: 'BT 1', score: '8.00', maxScore: '10.00', kind: 'ASSIGNMENT' });
    });
  });

  describe('giáo viên', () => {
    it('đếm bài chờ chấm theo bài tập, bỏ bài của sinh viên đã bị gỡ; bài chờ lâu nhất lên đầu', async () => {
      prisma.course.findMany.mockResolvedValue([course(1n, 'A')]);
      prisma.enrollment.findMany.mockResolvedValue([
        { courseId: 1n, studentId: 100n },
        { courseId: 1n, studentId: 101n },
      ]);
      const a1 = { id: 10n, title: 'BT 1', courseId: 1n, dueAt: inDays(-1) };
      const a2 = { id: 11n, title: 'BT 2', courseId: 1n, dueAt: inDays(-3) };
      prisma.submission.findMany.mockResolvedValue([
        { studentId: 100n, submittedAt: inDays(-1), assignment: a1 },
        { studentId: 101n, submittedAt: inDays(-2), assignment: a1 },
        { studentId: 999n, submittedAt: inDays(-9), assignment: a1 }, // đã bị gỡ khỏi khóa học
        { studentId: 100n, submittedAt: inDays(-5), assignment: a2 },
      ]);

      const result = await service.getTeacherDashboard(5n, now);

      expect(result.stats).toMatchObject({ courses: 1, students: 2, toGrade: 3 });
      expect(result.toGrade.map((a) => [a.title, a.pending])).toEqual([
        ['BT 2', 1],
        ['BT 1', 2],
      ]);
    });

    it('bản nháp: gộp bài học / bài tập / đề kiểm tra chưa xuất bản, cái vừa sửa gần nhất lên đầu', async () => {
      prisma.course.findMany.mockResolvedValue([course(1n, 'A')]);
      prisma.lesson.findMany.mockResolvedValue([
        { id: 30n, title: 'Bài học nháp', updatedAt: inDays(-3), module: { courseId: 1n } },
      ]);
      prisma.assignment.findMany.mockResolvedValue([{ id: 10n, title: 'BT nháp', updatedAt: inDays(-1), courseId: 1n }]);
      prisma.quiz.findMany.mockResolvedValue([{ id: 20n, title: 'Đề nháp', updatedAt: inDays(-2), courseId: 1n }]);

      const result = await service.getTeacherDashboard(5n, now);

      expect(result.stats.drafts).toBe(3);
      expect(result.drafts.map((d) => [d.kind, d.title])).toEqual([
        ['ASSIGNMENT', 'BT nháp'],
        ['QUIZ', 'Đề nháp'],
        ['LESSON', 'Bài học nháp'],
      ]);
      // Nhãn văn bản không tính là bài học đang soạn
      expect(prisma.lesson.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ status: 'DRAFT', type: { not: 'LABEL' } }) }),
      );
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
