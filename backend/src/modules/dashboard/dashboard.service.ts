import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ActivityStatus,
  AttemptStatus,
  CalendarEventScope,
  CourseStatus,
  EnrollmentStatus,
  EventSource,
  LessonStatus,
  LessonType,
  SubmissionStatus,
  UserRole,
  UserStatus,
} from '../../generated/prisma/enums.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Số mục tối đa mỗi danh sách trên trang tổng quan (trang chi tiết mới liệt kê đầy đủ) */
const LIST_LIMIT = 6;
/** Sự kiện lịch sắp tới: nhìn trước bấy nhiêu ngày */
const EVENT_HORIZON_DAYS = 7;
/** Bài tập quá hạn nhưng còn cho nộp trễ: chỉ nhắc trong bấy nhiêu ngày sau hạn */
const LATE_REMINDER_DAYS = 30;

export type ActivityKind = 'ASSIGNMENT' | 'QUIZ';
/** Loại nội dung giáo viên đang soạn dở */
export type DraftKind = 'LESSON' | ActivityKind;

export interface CourseRef {
  id: string;
  courseCode: string;
  name: string;
}

const courseRef = (c: { id: bigint; courseCode: string; name: string }): CourseRef => ({
  id: c.id.toString(),
  courseCode: c.courseCode,
  name: c.name,
});

const COURSE_SELECT = { id: true, courseCode: true, name: true } as const;

/**
 * Trang tổng quan (FR-117–126): tổng hợp "việc cần làm" từ các module sẵn có — bài nộp, sổ điểm, đề kiểm tra,
 * lịch. Không có bảng riêng: mỗi lần gọi đều đọc trực tiếp nên số liệu luôn khớp với các trang chi tiết.
 *  - Sinh viên: việc cần làm (bài chưa nộp, đề chưa làm), điểm mới nhất, sự kiện sắp tới.
 *  - Giáo viên: bài chờ chấm, nội dung đang soạn dở (bản nháp chưa xuất bản), sự kiện sắp tới.
 *  - Quản trị: số liệu người dùng / khóa học toàn hệ thống.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────── Sinh viên ─────────────────────────

  async getStudentDashboard(studentId: bigint, now = new Date()) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, status: EnrollmentStatus.ACTIVE },
      select: { courseId: true, course: { select: { status: true } } },
    });
    const courseIds = enrollments.map((e) => e.courseId);
    // Khóa học đã lưu trữ là chỉ đọc → không còn việc phải làm ở đó (điểm cũ vẫn tính)
    const openCourseIds = enrollments
      .filter((e) => e.course.status !== CourseStatus.ARCHIVED)
      .map((e) => e.courseId);

    const [assignments, quizzes, grades, events, totalAssignments, doneAssignments, totalQuizzes, doneQuizzes] = await Promise.all([
      // Bài tập đã công bố mà sinh viên chưa nộp và chưa có điểm; còn hạn, hoặc quá hạn nhưng còn nộp trễ được
      this.prisma.assignment.findMany({
        where: {
          courseId: { in: openCourseIds },
          status: ActivityStatus.PUBLISHED,
          submissions: { none: { studentId } },
          NOT: { gradeItem: { grades: { some: { studentId } } } },
          OR: [
            { dueAt: { gte: now } },
            { allowLateSubmission: true, dueAt: { gte: new Date(now.getTime() - LATE_REMINDER_DAYS * DAY_MS) } },
          ],
        },
        orderBy: { dueAt: 'asc' },
        select: { id: true, title: true, dueAt: true, openAt: true, course: { select: COURSE_SELECT } },
      }),
      // Đề kiểm tra đã công bố, còn hạn, sinh viên chưa nộp lượt nào
      this.prisma.quiz.findMany({
        where: {
          courseId: { in: openCourseIds },
          status: ActivityStatus.PUBLISHED,
          dueAt: { gte: now },
          attempts: { none: { studentId, status: { not: AttemptStatus.IN_PROGRESS } } },
        },
        orderBy: { dueAt: 'asc' },
        select: {
          id: true,
          title: true,
          dueAt: true,
          openAt: true,
          course: { select: COURSE_SELECT },
          attempts: { where: { studentId, status: AttemptStatus.IN_PROGRESS }, select: { id: true }, take: 1 },
        },
      }),
      this.prisma.grade.findMany({
        where: { studentId, gradeItem: { courseId: { in: courseIds } } },
        orderBy: { gradedAt: 'desc' },
        select: {
          id: true,
          score: true,
          gradedAt: true,
          gradeItem: {
            select: {
              maxScore: true,
              course: { select: COURSE_SELECT },
              assignment: { select: { id: true, title: true } },
              quiz: { select: { id: true, title: true } },
            },
          },
        },
      }),
      this.upcomingEvents(studentId, openCourseIds, now),
      // Tiến độ hoàn thành: bài tập / đề kiểm tra đã công bố trong các khóa học đang tham gia, và phần đã làm
      this.prisma.assignment.count({ where: { courseId: { in: courseIds }, status: { not: ActivityStatus.DRAFT } } }),
      this.prisma.assignment.count({
        where: {
          courseId: { in: courseIds },
          status: { not: ActivityStatus.DRAFT },
          OR: [{ submissions: { some: { studentId } } }, { gradeItem: { grades: { some: { studentId } } } }],
        },
      }),
      this.prisma.quiz.count({ where: { courseId: { in: courseIds }, status: { not: ActivityStatus.DRAFT } } }),
      this.prisma.quiz.count({
        where: {
          courseId: { in: courseIds },
          status: { not: ActivityStatus.DRAFT },
          attempts: { some: { studentId, status: { not: AttemptStatus.IN_PROGRESS } } },
        },
      }),
    ]);

    const todo = [
      ...assignments.map((a) => ({
        kind: 'ASSIGNMENT' as ActivityKind,
        id: a.id.toString(),
        title: a.title,
        course: courseRef(a.course),
        dueAt: a.dueAt,
        opensAt: a.openAt > now ? a.openAt : null,
        overdue: a.dueAt < now,
        inProgress: false,
      })),
      ...quizzes.map((q) => ({
        kind: 'QUIZ' as ActivityKind,
        id: q.id.toString(),
        title: q.title,
        course: courseRef(q.course),
        dueAt: q.dueAt,
        opensAt: q.openAt > now ? q.openAt : null,
        overdue: false,
        inProgress: q.attempts.length > 0,
      })),
    ].sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

    // Điểm trung bình quy về thang 10 trên mọi đầu điểm đã có (mỗi đầu điểm tính như nhau)
    const ratios = grades
      .map((g) => ({ score: Number(g.score), max: Number(g.gradeItem.maxScore) }))
      .filter((g) => g.max > 0)
      .map((g) => (g.score / g.max) * 10);
    const averageScore = ratios.length
      ? Math.round((ratios.reduce((sum, r) => sum + r, 0) / ratios.length) * 10) / 10
      : null;

    return {
      role: UserRole.STUDENT,
      stats: {
        courses: courseIds.length,
        todo: todo.length,
        completedActivities: doneAssignments + doneQuizzes,
        totalActivities: totalAssignments + totalQuizzes,
        gradedItems: grades.length,
        averageScore,
        upcomingEvents: events.length,
      },
      todo: todo.slice(0, LIST_LIMIT),
      recentGrades: grades.slice(0, LIST_LIMIT - 1).map((g) => ({
        id: g.id.toString(),
        kind: (g.gradeItem.assignment ? 'ASSIGNMENT' : 'QUIZ') as ActivityKind,
        activityId: (g.gradeItem.assignment?.id ?? g.gradeItem.quiz?.id)?.toString() ?? null,
        title: g.gradeItem.assignment?.title ?? g.gradeItem.quiz?.title ?? 'Đầu điểm',
        course: courseRef(g.gradeItem.course),
        score: g.score.toFixed(2),
        maxScore: g.gradeItem.maxScore.toFixed(2),
        gradedAt: g.gradedAt,
      })),
      events: events.slice(0, LIST_LIMIT - 1),
    };
  }

  // ───────────────────────── Giáo viên ─────────────────────────

  async getTeacherDashboard(teacherId: bigint, now = new Date()) {
    // Khóa học đã lưu trữ là chỉ đọc → không tính vào việc cần làm
    const courses = await this.prisma.course.findMany({
      where: { ownerId: teacherId, status: { not: CourseStatus.ARCHIVED } },
      select: COURSE_SELECT,
    });
    const courseIds = courses.map((c) => c.id);
    const courseById = new Map(courses.map((c) => [c.id.toString(), courseRef(c)]));

    const [
      enrollments,
      pendingSubmissions,
      openAssignments,
      openQuizzes,
      events,
      draftLessons,
      draftAssignments,
      draftQuizzes,
    ] = await Promise.all([
        this.prisma.enrollment.findMany({
          where: { courseId: { in: courseIds }, status: EnrollmentStatus.ACTIVE },
          select: { courseId: true, studentId: true },
        }),
        // Bài đã nộp, chưa chấm
        this.prisma.submission.findMany({
          where: { status: SubmissionStatus.SUBMITTED, assignment: { courseId: { in: courseIds } } },
          select: {
            studentId: true,
            submittedAt: true,
            assignment: { select: { id: true, title: true, courseId: true, dueAt: true } },
          },
        }),
        this.prisma.assignment.count({
          where: { courseId: { in: courseIds }, status: ActivityStatus.PUBLISHED, dueAt: { gte: now } },
        }),
        this.prisma.quiz.count({
          where: { courseId: { in: courseIds }, status: ActivityStatus.PUBLISHED, dueAt: { gte: now } },
        }),
        this.upcomingEvents(teacherId, courseIds, now),
        // Nội dung giáo viên đang soạn dở (bản nháp chưa xuất bản) — nhãn văn bản (LABEL) không tính là một bài
        this.prisma.lesson.findMany({
          where: {
            status: LessonStatus.DRAFT,
            type: { not: LessonType.LABEL },
            module: { courseId: { in: courseIds } },
          },
          select: { id: true, title: true, updatedAt: true, module: { select: { courseId: true } } },
        }),
        this.prisma.assignment.findMany({
          where: { courseId: { in: courseIds }, status: ActivityStatus.DRAFT },
          select: { id: true, title: true, updatedAt: true, courseId: true },
        }),
        this.prisma.quiz.findMany({
          where: { courseId: { in: courseIds }, status: ActivityStatus.DRAFT },
          select: { id: true, title: true, updatedAt: true, courseId: true },
        }),
      ]);

    // Chỉ tính sinh viên ĐANG tham gia: bài của sinh viên đã bị gỡ không hiện ở trang chấm bài
    const enrolled = new Set(enrollments.map((e) => `${e.courseId}:${e.studentId}`));
    const isEnrolled = (courseId: bigint, studentId: bigint) => enrolled.has(`${courseId}:${studentId}`);

    const pendingByAssignment = new Map<
      string,
      { id: string; title: string; courseId: bigint; dueAt: Date; pending: number; oldestSubmittedAt: Date }
    >();
    for (const s of pendingSubmissions) {
      if (!isEnrolled(s.assignment.courseId, s.studentId)) continue;
      const key = s.assignment.id.toString();
      const entry = pendingByAssignment.get(key);
      if (entry) {
        entry.pending += 1;
        if (s.submittedAt < entry.oldestSubmittedAt) entry.oldestSubmittedAt = s.submittedAt;
      } else {
        pendingByAssignment.set(key, {
          id: key,
          title: s.assignment.title,
          courseId: s.assignment.courseId,
          dueAt: s.assignment.dueAt,
          pending: 1,
          oldestSubmittedAt: s.submittedAt,
        });
      }
    }
    // Bài chờ lâu nhất lên đầu
    const toGrade = [...pendingByAssignment.values()].sort(
      (a, b) => a.oldestSubmittedAt.getTime() - b.oldestSubmittedAt.getTime(),
    );

    // Bản nháp: cái vừa sửa gần nhất lên đầu để giáo viên soạn tiếp
    const drafts = [
      ...draftLessons.map((l) => ({ kind: 'LESSON' as DraftKind, id: l.id, title: l.title, courseId: l.module.courseId, updatedAt: l.updatedAt })),
      ...draftAssignments.map((a) => ({ kind: 'ASSIGNMENT' as DraftKind, id: a.id, title: a.title, courseId: a.courseId, updatedAt: a.updatedAt })),
      ...draftQuizzes.map((q) => ({ kind: 'QUIZ' as DraftKind, id: q.id, title: q.title, courseId: q.courseId, updatedAt: q.updatedAt })),
    ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    return {
      role: UserRole.TEACHER,
      stats: {
        courses: courses.length,
        students: new Set(enrollments.map((e) => e.studentId.toString())).size,
        toGrade: toGrade.reduce((sum, a) => sum + a.pending, 0),
        openActivities: openAssignments + openQuizzes,
        drafts: drafts.length,
      },
      toGrade: toGrade.slice(0, LIST_LIMIT).map((a) => ({
        id: a.id,
        title: a.title,
        course: courseById.get(a.courseId.toString())!,
        dueAt: a.dueAt,
        pending: a.pending,
        oldestSubmittedAt: a.oldestSubmittedAt,
      })),
      drafts: drafts.slice(0, LIST_LIMIT).map((d) => ({
        kind: d.kind,
        id: d.id.toString(),
        title: d.title,
        course: courseById.get(d.courseId.toString())!,
        updatedAt: d.updatedAt,
      })),
      events: events.slice(0, LIST_LIMIT - 1),
    };
  }

  // ───────────────────────── Quản trị ─────────────────────────

  async getAdminDashboard(now = new Date()) {
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const [usersByRole, lockedUsers, newUsers, coursesByStatus, enrollments] = await Promise.all([
      this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
      this.prisma.user.count({ where: { status: UserStatus.LOCKED } }),
      this.prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.course.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.enrollment.count({ where: { status: EnrollmentStatus.ACTIVE } }),
    ]);

    const roleCount = (role: UserRole) => usersByRole.find((g) => g.role === role)?._count._all ?? 0;
    const statusCount = (status: CourseStatus) => coursesByStatus.find((g) => g.status === status)?._count._all ?? 0;

    return {
      role: UserRole.ADMIN,
      stats: {
        users: usersByRole.reduce((sum, g) => sum + g._count._all, 0),
        students: roleCount(UserRole.STUDENT),
        teachers: roleCount(UserRole.TEACHER),
        admins: roleCount(UserRole.ADMIN),
        lockedUsers,
        newUsersLast7Days: newUsers,
        courses: coursesByStatus.reduce((sum, g) => sum + g._count._all, 0),
        activeCourses: statusCount(CourseStatus.ACTIVE),
        closedCourses: statusCount(CourseStatus.CLOSED),
        archivedCourses: statusCount(CourseStatus.ARCHIVED),
        activeEnrollments: enrollments,
      },
    };
  }

  // ───────────────────────── Dùng chung ─────────────────────────

  /**
   * Sự kiện / việc cần làm do người dùng tự tạo hoặc của các khóa học liên quan, trong vài ngày tới
   * (hạn bài tập / đề kiểm tra đã có danh sách riêng nên không lấy ở đây).
   */
  private async upcomingEvents(userId: bigint, courseIds: bigint[], now: Date) {
    const events = await this.prisma.calendarEvent.findMany({
      where: {
        sourceType: EventSource.MANUAL,
        endAt: { gte: now },
        startAt: { lte: new Date(now.getTime() + EVENT_HORIZON_DAYS * DAY_MS) },
        OR: [
          { scope: CalendarEventScope.PERSONAL, createdBy: userId },
          { scope: CalendarEventScope.COURSE, courseId: { in: courseIds } },
        ],
      },
      orderBy: { startAt: 'asc' },
      take: LIST_LIMIT,
      select: {
        id: true,
        title: true,
        itemType: true,
        scope: true,
        startAt: true,
        endAt: true,
        isCompleted: true,
        course: { select: COURSE_SELECT },
        tagCourse: { select: COURSE_SELECT },
      },
    });
    return events.map((e) => ({
      id: e.id.toString(),
      title: e.title,
      itemType: e.itemType,
      scope: e.scope,
      startAt: e.startAt,
      endAt: e.endAt,
      isCompleted: e.isCompleted,
      course: e.course ? courseRef(e.course) : e.tagCourse ? courseRef(e.tagCourse) : null,
    }));
  }
}
