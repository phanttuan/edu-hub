import { LISTED_ACTIVITY } from '../learning-content/learning-content.constants.js';
import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { DASHBOARD_CACHE_TTL_MS, dashboardCacheNamespace } from './dashboard-cache.js';
import { deadlineInRange } from '../assignment/assignment-deadline.js';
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
import { computeLearnerCourseGrades, type LearnerCourseGrades } from './dashboard-grades.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Số mục tối đa mỗi danh sách trên trang tổng quan (trang chi tiết mới liệt kê đầy đủ) */
const LIST_LIMIT = 6;
/** Sự kiện lịch sắp tới: nhìn trước bấy nhiêu ngày */
const EVENT_HORIZON_DAYS = 7;
const VISIBLE_ACTIVITY = [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED];

/** NC-A5: hoạt động / bài học chưa vào thùng rác, nằm trong chủ đề chưa vào thùng rác */
const LIVE_IN_MODULE = { ...ACTIVE, module: ACTIVE } as const;
/** Học viên: như trên và không bị ẩn khỏi khóa học */
const LISTED_LIVE = { ...LISTED_ACTIVITY, ...ACTIVE, module: { ...LISTED_ACTIVITY.module, ...ACTIVE } } as const;
/** Đầu điểm còn hiệu lực: không gắn với bài tập / đề đã vào thùng rác (đầu điểm nhập tay không có nguồn thì giữ) */
const LIVE_GRADE_ITEM = {
  NOT: [{ assignment: { is: { deletedAt: { not: null } } } }, { quiz: { is: { deletedAt: { not: null } } } }],
};

export type ActivityKind = 'ASSIGNMENT' | 'QUIZ';
/** Loại nội dung giáo viên đang soạn dở */
export type DraftKind = 'LESSON' | ActivityKind;

export interface CourseRef {
  id: string;
  /** null với học viên: mã khóa học chỉ hiện cho giáo viên (CS-22) */
  courseCode: string | null;
  name: string;
}

const courseRef = (c: { id: bigint; courseCode: string; name: string }): CourseRef => ({
  id: c.id.toString(),
  courseCode: c.courseCode,
  name: c.name,
});

/** Bản cho học viên: không kèm mã khóa học (CS-22) */
const learnerCourseRef = (c: { id: bigint; courseCode: string; name: string }): CourseRef => ({
  ...courseRef(c),
  courseCode: null,
});

const COURSE_SELECT = { id: true, courseCode: true, name: true } as const;

/** Học viên: một việc còn phải làm (bài tập chưa nộp / đề chưa làm, còn làm được) */
export interface StudentTodoItem {
  kind: ActivityKind;
  id: string;
  title: string;
  course: CourseRef;
  /** Hạn của chính học viên (đã tính gia hạn riêng nếu có) */
  dueAt: Date;
  opensAt: Date | null;
  /** Đã quá hạn nhưng còn được nộp trễ */
  overdue: boolean;
  /** Nộp trễ được tới lúc này (null: tới khi giáo viên đóng bài) */
  lateUntil: Date | null;
  inProgress: boolean;
}

/** Học viên: bài đã quá hạn / đã đóng mà chưa nộp, không còn nộp được (CS-35 "Thiếu bài") */
export interface StudentMissingItem {
  kind: ActivityKind;
  id: string;
  title: string;
  course: CourseRef;
  dueAt: Date;
  /** CLOSED: giáo viên đã đóng; PAST_DUE: quá hạn, không nhận nộp trễ / đã qua hạn chót nộp trễ */
  reason: 'CLOSED' | 'PAST_DUE';
}

/**
 * Trang tổng quan (FR-117–126) và các trang tổng hợp nhiều khóa học (CS-55): "Điểm số", "Việc cần làm" của học viên,
 * "Cần chấm" của giáo viên. Không có bảng riêng: mỗi lần gọi đọc trực tiếp nên số liệu luôn khớp với trang chi tiết.
 * CS-35: số trên thẻ đếm bằng truy vấn riêng (không đếm trên danh sách đã cắt); điểm tính theo từng khóa bằng đúng
 * hàm của sổ điểm.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    // NC-B23: đệm theo người dùng; tùy chọn cho unit test (không có thì luôn đọc DB)
    @Optional() private readonly cache?: CacheService,
  ) {}

  /**
   * Đệm kết quả trang tổng quan của MỘT người dùng (NC-B23): không gian khóa theo userId + khóa con theo vai trò
   * → dữ liệu không bao giờ lẫn giữa người dùng.
   */
  private cached<T>(userId: bigint, subKey: string, loader: () => Promise<T>): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.wrapVersioned(dashboardCacheNamespace(userId), subKey, DASHBOARD_CACHE_TTL_MS, loader);
  }

  /** Trang tổng quan của người đang đăng nhập theo vai trò (đã đệm) */
  getStudentDashboardCached(studentId: bigint) {
    return this.cached(studentId, 'STUDENT', () => this.getStudentDashboard(studentId));
  }

  getTeacherDashboardCached(teacherId: bigint) {
    return this.cached(teacherId, 'TEACHER', () => this.getTeacherDashboard(teacherId));
  }

  /** Số liệu toàn hệ thống — như nhau với mọi quản trị viên nhưng vẫn đệm theo từng người cho đơn giản và an toàn */
  getAdminDashboardCached(adminId: bigint) {
    return this.cached(adminId, 'ADMIN', () => this.getAdminDashboard());
  }

  // ───────────────────────── Học viên ─────────────────────────

  /** Khóa học đang tham gia; `workCourseIds`: khóa còn việc để làm (chưa kết thúc, chưa lưu trữ) */
  private async studentCourses(studentId: bigint) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, status: EnrollmentStatus.ACTIVE },
      select: { courseId: true, course: { select: { ...COURSE_SELECT, status: true } } },
    });
    return {
      enrollments,
      courseIds: enrollments.map((e) => e.courseId),
      // Khóa đã kết thúc / đã lưu trữ không còn việc phải làm (điểm vẫn tính ở trang Điểm số)
      workCourseIds: enrollments
        .filter((e) => e.course.status === CourseStatus.ACTIVE)
        .map((e) => e.courseId),
      // Điểm trung bình trên trang tổng quan: bỏ khóa đã lưu trữ (CS-35)
      gradeCourseIds: enrollments
        .filter((e) => e.course.status !== CourseStatus.ARCHIVED)
        .map((e) => e.courseId),
    };
  }

  /**
   * Việc cần làm và "Thiếu bài" của học viên, tính theo hạn RIÊNG của học viên (gia hạn / ngoại lệ, CS-15):
   * - bài tập chưa nộp, chưa có điểm: còn hạn → cần làm; quá hạn mà còn nộp trễ được → cần làm (quá hạn);
   *   quá hạn không nhận nộp trễ / qua hạn chót nộp trễ / giáo viên đã đóng → thiếu bài;
   * - đề kiểm tra chưa có lượt nộp: còn hạn → cần làm; quá hạn / đã đóng → thiếu bài.
   */
  private async studentWork(studentId: bigint, courseIds: bigint[], now: Date) {
    if (courseIds.length === 0) return { todo: [] as StudentTodoItem[], missing: [] as StudentMissingItem[] };
    const [assignments, quizzes] = await Promise.all([
      this.prisma.assignment.findMany({
        where: {
          courseId: { in: courseIds },
          ...LISTED_LIVE,
          status: { in: VISIBLE_ACTIVITY },
          submissions: { none: { studentId } },
          // Điểm nhập thẳng trong sổ điểm (nộp giấy, làm bù) → coi như đã xong
          NOT: { gradeItem: { grades: { some: { studentId } } } },
        },
        select: {
          id: true,
          title: true,
          dueAt: true,
          openAt: true,
          cutoffAt: true,
          allowLateSubmission: true,
          status: true,
          course: { select: COURSE_SELECT },
          overrides: { where: { studentId }, select: { dueAt: true, cutoffAt: true }, take: 1 },
        },
      }),
      this.prisma.quiz.findMany({
        where: {
          courseId: { in: courseIds },
          ...LISTED_LIVE,
          status: { in: VISIBLE_ACTIVITY },
          attempts: { none: { studentId, status: { not: AttemptStatus.IN_PROGRESS } } },
        },
        select: {
          id: true,
          title: true,
          dueAt: true,
          openAt: true,
          status: true,
          course: { select: COURSE_SELECT },
          attempts: { where: { studentId, status: AttemptStatus.IN_PROGRESS }, select: { id: true }, take: 1 },
          overrides: { where: { studentId }, select: { dueAt: true }, take: 1 },
        },
      }),
    ]);

    const todo: StudentTodoItem[] = [];
    const missing: StudentMissingItem[] = [];
    const t = now.getTime();

    for (const a of assignments) {
      const override = a.overrides[0];
      const dueAt = override?.dueAt ?? a.dueAt;
      // Gia hạn riêng mà không đặt hạn chót nộp trễ riêng: hạn chót chung không được sớm hơn hạn mới
      let cutoff = override?.cutoffAt ?? a.cutoffAt;
      if (cutoff && cutoff < dueAt) cutoff = dueAt;
      const ref = { kind: 'ASSIGNMENT' as ActivityKind, id: a.id.toString(), title: a.title, course: learnerCourseRef(a.course), dueAt };
      if (a.status === ActivityStatus.CLOSED) {
        missing.push({ ...ref, reason: 'CLOSED' });
      } else if (dueAt.getTime() >= t) {
        todo.push({ ...ref, opensAt: a.openAt > now ? a.openAt : null, overdue: false, lateUntil: null, inProgress: false });
      } else if (a.allowLateSubmission && (!cutoff || cutoff.getTime() > t)) {
        todo.push({ ...ref, opensAt: null, overdue: true, lateUntil: cutoff, inProgress: false });
      } else {
        missing.push({ ...ref, reason: 'PAST_DUE' });
      }
    }
    for (const q of quizzes) {
      const dueAt = q.overrides[0]?.dueAt ?? q.dueAt;
      const ref = { kind: 'QUIZ' as ActivityKind, id: q.id.toString(), title: q.title, course: learnerCourseRef(q.course), dueAt };
      if (q.status === ActivityStatus.CLOSED) missing.push({ ...ref, reason: 'CLOSED' });
      else if (dueAt.getTime() >= t) {
        todo.push({
          ...ref,
          opensAt: q.openAt > now ? q.openAt : null,
          overdue: false,
          lateUntil: null,
          inProgress: q.attempts.length > 0,
        });
      } else missing.push({ ...ref, reason: 'PAST_DUE' });
    }

    todo.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
    // Thiếu bài: mới quá hạn nhất lên đầu
    missing.sort((a, b) => b.dueAt.getTime() - a.dueAt.getTime());
    return { todo, missing };
  }

  /** Điểm của học viên ở từng khóa học — dùng chung cho trang tổng quan và trang "Điểm số" */
  private async studentGrades(studentId: bigint, courseIds: bigint[]): Promise<LearnerCourseGrades[]> {
    if (courseIds.length === 0) return [];
    const [configs, gradeItems] = await Promise.all([
      this.prisma.gradeConfig.findMany({ where: { courseId: { in: courseIds } } }),
      this.prisma.gradeItem.findMany({
        where: { courseId: { in: courseIds }, ...LIVE_GRADE_ITEM },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          courseId: true,
          category: true,
          maxScore: true,
          assignment: {
            select: { id: true, title: true, status: true, dueAt: true, manualGradeRelease: true, gradesReleasedAt: true },
          },
          quiz: { select: { id: true, title: true, status: true, dueAt: true } },
        },
      }),
    ]);
    const [grades, assignmentOverrides, quizOverrides] = gradeItems.length
      ? await Promise.all([
          this.prisma.grade.findMany({
            where: { studentId, gradeItemId: { in: gradeItems.map((g) => g.id) } },
            select: { id: true, gradeItemId: true, score: true, gradingMethod: true, gradedAt: true },
          }),
          // Hạn riêng (CS-15) để "bài thiếu tính 0" dùng đúng hạn của học viên, như sổ điểm
          this.prisma.assignmentOverride.findMany({
            where: { studentId, dueAt: { not: null }, assignment: { courseId: { in: courseIds } } },
            select: { assignmentId: true, dueAt: true },
          }),
          this.prisma.quizOverride.findMany({
            where: { studentId, dueAt: { not: null }, quiz: { courseId: { in: courseIds } } },
            select: { quizId: true, dueAt: true },
          }),
        ])
      : [[], [], []];
    const dueOverrides = new Map<string, Date>([
      ...assignmentOverrides.map((o) => [`ASSIGNMENT:${o.assignmentId}`, o.dueAt!] as [string, Date]),
      ...quizOverrides.map((o) => [`QUIZ:${o.quizId}`, o.dueAt!] as [string, Date]),
    ]);
    const configByCourse = new Map(configs.map((c) => [c.courseId.toString(), c]));
    return courseIds.map((courseId) => {
      const items = gradeItems.filter((g) => g.courseId === courseId);
      const itemIds = new Set(items.map((i) => i.id.toString()));
      return computeLearnerCourseGrades(
        studentId,
        courseId,
        configByCourse.get(courseId.toString()),
        items,
        grades.filter((g) => itemIds.has(g.gradeItemId.toString())),
        dueOverrides,
      );
    });
  }

  async getStudentDashboard(studentId: bigint, now = new Date()) {
    const { courseIds, workCourseIds, gradeCourseIds } = await this.studentCourses(studentId);
    const horizon = new Date(now.getTime() + EVENT_HORIZON_DAYS * DAY_MS);

    const [work, courseGrades, recentGrades, events, upcomingCount, totalAssignments, doneAssignments, totalQuizzes, doneQuizzes] =
      await Promise.all([
        this.studentWork(studentId, workCourseIds, now),
        this.studentGrades(studentId, gradeCourseIds),
        // Điểm mới nhất — bỏ điểm bài tập chưa được công bố (CS-05)
        this.prisma.grade.findMany({
          where: {
            studentId,
            gradeItem: {
              courseId: { in: courseIds },
              OR: [
                { assignment: { is: { status: { in: VISIBLE_ACTIVITY }, ...ACTIVE } } },
                { quiz: { is: { status: { in: VISIBLE_ACTIVITY }, ...ACTIVE } } },
              ],
            },
            NOT: { gradeItem: { assignment: { is: { manualGradeRelease: true, gradesReleasedAt: null } } } },
          },
          orderBy: { gradedAt: 'desc' },
          take: LIST_LIMIT - 1,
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
        this.upcomingEvents(studentId, workCourseIds, now, learnerCourseRef),
        this.countUpcoming(studentId, workCourseIds, now, horizon, studentId),
        // Tiến độ hoàn thành: bài tập / đề kiểm tra đã công bố trong các khóa học đang tham gia, và phần đã làm
        this.prisma.assignment.count({ where: { courseId: { in: courseIds }, ...LISTED_LIVE, status: { not: ActivityStatus.DRAFT } } }),
        this.prisma.assignment.count({
          where: {
            courseId: { in: courseIds },
            ...LISTED_LIVE, status: { not: ActivityStatus.DRAFT },
            OR: [{ submissions: { some: { studentId } } }, { gradeItem: { grades: { some: { studentId } } } }],
          },
        }),
        this.prisma.quiz.count({ where: { courseId: { in: courseIds }, ...LISTED_LIVE, status: { not: ActivityStatus.DRAFT } } }),
        this.prisma.quiz.count({
          where: {
            courseId: { in: courseIds },
            ...LISTED_LIVE, status: { not: ActivityStatus.DRAFT },
            attempts: { some: { studentId, status: { not: AttemptStatus.IN_PROGRESS } } },
          },
        }),
      ]);

    // CS-35: trung bình điểm TỔNG KẾT của từng khóa (đúng công thức sổ điểm), không trộn mọi đầu điểm của mọi khóa
    const finals = courseGrades.map((c) => c.finalScore).filter((s): s is string => s !== null).map(Number);
    const averageScore = finals.length
      ? Math.round((finals.reduce((sum, s) => sum + s, 0) / finals.length) * 100) / 100
      : null;

    return {
      role: UserRole.STUDENT,
      stats: {
        courses: courseIds.length,
        todo: work.todo.length,
        missing: work.missing.length,
        completedActivities: doneAssignments + doneQuizzes,
        totalActivities: totalAssignments + totalQuizzes,
        gradedItems: courseGrades.reduce((sum, c) => sum + c.gradedCount, 0),
        averageScore,
        /** Số khóa học có điểm tổng kết tham gia vào điểm trung bình */
        averageCourseCount: finals.length,
        upcomingEvents: upcomingCount,
      },
      todo: work.todo.slice(0, LIST_LIMIT),
      missing: work.missing.slice(0, LIST_LIMIT),
      recentGrades: recentGrades.map((g) => ({
        id: g.id.toString(),
        kind: (g.gradeItem.assignment ? 'ASSIGNMENT' : 'QUIZ') as ActivityKind,
        activityId: (g.gradeItem.assignment?.id ?? g.gradeItem.quiz?.id)?.toString() ?? null,
        title: g.gradeItem.assignment?.title ?? g.gradeItem.quiz?.title ?? 'Đầu điểm',
        course: learnerCourseRef(g.gradeItem.course),
        score: g.score.toFixed(2),
        maxScore: g.gradeItem.maxScore.toFixed(2),
        gradedAt: g.gradedAt,
      })),
      events: events.slice(0, LIST_LIMIT - 1),
    };
  }

  /** CS-55: trang "Việc cần làm" — đầy đủ việc cần làm và thiếu bài của mọi khóa học đang học */
  async getStudentTodo(studentId: bigint, now = new Date()) {
    const { workCourseIds } = await this.studentCourses(studentId);
    const { todo, missing } = await this.studentWork(studentId, workCourseIds, now);
    return { todo, missing };
  }

  /** CS-55: trang "Điểm số" — điểm từng khóa học (kể cả khóa đã kết thúc / lưu trữ) theo công thức sổ điểm */
  async getStudentGrades(studentId: bigint) {
    const { enrollments, courseIds, gradeCourseIds } = await this.studentCourses(studentId);
    const perCourse = await this.studentGrades(studentId, courseIds);
    const byId = new Map(perCourse.map((c) => [c.courseId.toString(), c]));
    const courses = enrollments
      .map((e) => {
        const g = byId.get(e.courseId.toString())!;
        const { courseId: _courseId, ...rest } = g;
        return { course: { ...learnerCourseRef(e.course), status: e.course.status }, ...rest };
      })
      .sort((a, b) => a.course.name.localeCompare(b.course.name, 'vi'));
    const gradeSet = new Set(gradeCourseIds.map(String));
    const finals = perCourse
      .filter((c) => gradeSet.has(c.courseId.toString()) && c.finalScore !== null)
      .map((c) => Number(c.finalScore));
    return {
      averageScore: finals.length ? Math.round((finals.reduce((s, x) => s + x, 0) / finals.length) * 100) / 100 : null,
      averageCourseCount: finals.length,
      courses,
    };
  }

  // ───────────────────────── Giáo viên ─────────────────────────

  private async teacherCourses(teacherId: bigint) {
    // Khóa học đã lưu trữ là chỉ đọc → không tính vào việc cần làm
    const courses = await this.prisma.course.findMany({
      where: { ownerId: teacherId, status: { not: CourseStatus.ARCHIVED } },
      select: COURSE_SELECT,
    });
    return {
      courses,
      courseIds: courses.map((c) => c.id),
      courseById: new Map(courses.map((c) => [c.id.toString(), courseRef(c)])),
    };
  }

  /**
   * Bài nộp đang chờ chấm của học viên ĐANG tham gia (bài của học viên đã bị gỡ không hiện ở trang chấm bài),
   * gộp theo bài tập, bài chờ lâu nhất lên đầu.
   */
  private async pendingGrading(courseIds: bigint[]) {
    if (courseIds.length === 0) return { enrollments: [], queue: [] };
    const [enrollments, pendingSubmissions] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { courseId: { in: courseIds }, status: EnrollmentStatus.ACTIVE },
        select: { courseId: true, studentId: true },
      }),
      this.prisma.submission.findMany({
        where: { status: SubmissionStatus.SUBMITTED, assignment: { courseId: { in: courseIds }, ...LIVE_IN_MODULE } },
        orderBy: { submittedAt: 'asc' },
        select: {
          id: true,
          studentId: true,
          submittedAt: true,
          isLate: true,
          student: { select: { id: true, fullName: true } },
          assignment: { select: { id: true, title: true, courseId: true, dueAt: true } },
        },
      }),
    ]);
    const enrolled = new Set(enrollments.map((e) => `${e.courseId}:${e.studentId}`));
    const byAssignment = new Map<
      string,
      {
        id: string;
        title: string;
        courseId: bigint;
        dueAt: Date;
        pending: number;
        late: number;
        oldestSubmittedAt: Date;
        submissions: { id: string; student: { id: string; fullName: string }; submittedAt: Date; isLate: boolean }[];
      }
    >();
    for (const s of pendingSubmissions) {
      if (!enrolled.has(`${s.assignment.courseId}:${s.studentId}`)) continue;
      const key = s.assignment.id.toString();
      let entry = byAssignment.get(key);
      if (!entry) {
        entry = {
          id: key,
          title: s.assignment.title,
          courseId: s.assignment.courseId,
          dueAt: s.assignment.dueAt,
          pending: 0,
          late: 0,
          oldestSubmittedAt: s.submittedAt,
          submissions: [],
        };
        byAssignment.set(key, entry);
      }
      entry.pending += 1;
      if (s.isLate) entry.late += 1;
      if (s.submittedAt < entry.oldestSubmittedAt) entry.oldestSubmittedAt = s.submittedAt;
      entry.submissions.push({
        id: s.id.toString(),
        student: { id: s.student.id.toString(), fullName: s.student.fullName },
        submittedAt: s.submittedAt,
        isLate: s.isLate,
      });
    }
    const queue = [...byAssignment.values()].sort((a, b) => a.oldestSubmittedAt.getTime() - b.oldestSubmittedAt.getTime());
    return { enrollments, queue };
  }

  /**
   * Số liệu "Cần chấm" cho trang tổng quan (NC-A2): đếm bằng `groupBy` thay vì tải mọi bài nộp đang chờ và mọi ghi danh
   * về rồi đếm. Cùng quy tắc với `pendingGrading`: chỉ bài nộp SUBMITTED của học viên ĐANG tham gia đúng khóa học
   * của bài tập; gộp theo bài tập, bài chờ lâu nhất lên đầu. Chỉ nạp chi tiết của `LIST_LIMIT` bài tập hiển thị.
   */
  private async pendingGradingSummary(courseIds: bigint[]) {
    if (courseIds.length === 0) return { students: 0, total: 0, top: [] };
    const [students, groups] = await Promise.all([
      // Số học viên khác nhau đang học ít nhất một khóa của giáo viên
      this.prisma.user.count({
        where: { enrollments: { some: { courseId: { in: courseIds }, status: EnrollmentStatus.ACTIVE } } },
      }),
      this.prisma.submission.groupBy({
        by: ['assignmentId'],
        where: {
          status: SubmissionStatus.SUBMITTED,
          assignment: { courseId: { in: courseIds }, ...LIVE_IN_MODULE },
          // Mỗi nhánh ràng buộc học viên đang học ĐÚNG khóa của bài tập
          OR: courseIds.map((courseId) => ({
            assignment: { courseId },
            student: { enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } } },
          })),
        },
        _count: { _all: true },
        _min: { submittedAt: true },
      }),
    ]);
    const ranked = groups
      .map((g) => ({ assignmentId: g.assignmentId, pending: g._count._all, oldestSubmittedAt: g._min.submittedAt! }))
      .sort(
        (a, b) =>
          a.oldestSubmittedAt.getTime() - b.oldestSubmittedAt.getTime() || (a.assignmentId < b.assignmentId ? -1 : 1),
      );
    const shown = ranked.slice(0, LIST_LIMIT);
    const details = shown.length
      ? await this.prisma.assignment.findMany({
          where: { id: { in: shown.map((g) => g.assignmentId) } },
          select: { id: true, title: true, courseId: true, dueAt: true },
        })
      : [];
    const byId = new Map(details.map((a) => [a.id.toString(), a]));
    return {
      students,
      total: ranked.reduce((sum, g) => sum + g.pending, 0),
      top: shown.flatMap((g) => {
        const a = byId.get(g.assignmentId.toString());
        return a ? [{ ...a, pending: g.pending, oldestSubmittedAt: g.oldestSubmittedAt }] : [];
      }),
    };
  }

  async getTeacherDashboard(teacherId: bigint, now = new Date()) {
    const { courses, courseIds, courseById } = await this.teacherCourses(teacherId);
    const horizon = new Date(now.getTime() + EVENT_HORIZON_DAYS * DAY_MS);
    const draftOrder = { updatedAt: 'desc' } as const;
    const lessonDraftWhere = {
      ...ACTIVE,
      status: LessonStatus.DRAFT,
      type: { not: LessonType.LABEL },
      module: { courseId: { in: courseIds }, ...ACTIVE },
    };
    const activityDraftWhere = { courseId: { in: courseIds }, ...LIVE_IN_MODULE, status: ActivityStatus.DRAFT };
    const activityDraftSelect = { id: true, title: true, updatedAt: true, courseId: true } as const;

    const [
      grading,
      openAssignments,
      openQuizzes,
      events,
      upcomingCount,
      draftLessonCount,
      draftAssignmentCount,
      draftQuizCount,
      draftLessons,
      draftAssignments,
      draftQuizzes,
    ] = await Promise.all([
      this.pendingGradingSummary(courseIds),
      this.prisma.assignment.count({
        where: { courseId: { in: courseIds }, ...LIVE_IN_MODULE, status: ActivityStatus.PUBLISHED, dueAt: { gte: now } },
      }),
      this.prisma.quiz.count({
        where: { courseId: { in: courseIds }, ...LIVE_IN_MODULE, status: ActivityStatus.PUBLISHED, dueAt: { gte: now } },
      }),
      this.upcomingEvents(teacherId, courseIds, now),
      this.countUpcoming(teacherId, courseIds, now, horizon),
      // Nội dung giáo viên đang soạn dở (bản nháp chưa xuất bản) — nhãn văn bản (LABEL) không tính là một bài.
      // NC-A2: đếm riêng, chỉ nạp vài bản mới sửa nhất của mỗi loại (đủ để ghép ra LIST_LIMIT bản mới nhất chung)
      this.prisma.lesson.count({ where: lessonDraftWhere }),
      this.prisma.assignment.count({ where: activityDraftWhere }),
      this.prisma.quiz.count({ where: activityDraftWhere }),
      this.prisma.lesson.findMany({
        where: lessonDraftWhere,
        orderBy: draftOrder,
        take: LIST_LIMIT,
        select: { id: true, title: true, updatedAt: true, module: { select: { courseId: true } } },
      }),
      this.prisma.assignment.findMany({ where: activityDraftWhere, orderBy: draftOrder, take: LIST_LIMIT, select: activityDraftSelect }),
      this.prisma.quiz.findMany({ where: activityDraftWhere, orderBy: draftOrder, take: LIST_LIMIT, select: activityDraftSelect }),
    ]);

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
        students: grading.students,
        toGrade: grading.total,
        openActivities: openAssignments + openQuizzes,
        drafts: draftLessonCount + draftAssignmentCount + draftQuizCount,
        upcomingEvents: upcomingCount,
      },
      toGrade: grading.top.map((a) => ({
        id: a.id.toString(),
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

  /** CS-55: trang "Cần chấm" — mọi bài nộp chờ chấm của các khóa đang phụ trách, gộp theo bài tập */
  async getTeacherGradingQueue(teacherId: bigint) {
    const { courseIds, courseById } = await this.teacherCourses(teacherId);
    const { queue } = await this.pendingGrading(courseIds);
    return {
      total: queue.reduce((sum, a) => sum + a.pending, 0),
      assignments: queue.map(({ courseId, ...a }) => ({ ...a, course: courseById.get(courseId.toString())! })),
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

  private manualEventWhere(userId: bigint, courseIds: bigint[], now: Date, horizon: Date) {
    return {
      sourceType: EventSource.MANUAL,
      endAt: { gte: now },
      startAt: { lte: horizon },
      OR: [
        { scope: CalendarEventScope.PERSONAL, createdBy: userId },
        { scope: CalendarEventScope.COURSE, courseId: { in: courseIds } },
      ],
    };
  }

  /**
   * CS-35: số mục trên lịch trong 7 ngày tới — đếm bằng truy vấn riêng (không bị trần của danh sách hiển thị)
   * và gồm cả hạn bài tập / đề kiểm tra, khớp với những gì trang Lịch hiển thị.
   */
  private async countUpcoming(userId: bigint, courseIds: bigint[], now: Date, horizon: Date, studentId?: bigint) {
    const deadlineWhere = { courseId: { in: courseIds }, status: { in: VISIBLE_ACTIVITY }, ...(studentId !== undefined ? LISTED_LIVE : LIVE_IN_MODULE), ...deadlineInRange({ gte: now, lte: horizon }, studentId) };
    const [manual, assignments, quizzes] = await Promise.all([
      this.prisma.calendarEvent.count({ where: this.manualEventWhere(userId, courseIds, now, horizon) }),
      courseIds.length ? this.prisma.assignment.count({ where: deadlineWhere }) : 0,
      courseIds.length ? this.prisma.quiz.count({ where: deadlineWhere }) : 0,
    ]);
    return manual + assignments + quizzes;
  }

  /**
   * Sự kiện / việc cần làm do người dùng tự tạo hoặc của các khóa học liên quan, trong vài ngày tới
   * (hạn bài tập / đề kiểm tra đã có danh sách riêng nên không lấy ở đây).
   */
  private async upcomingEvents(userId: bigint, courseIds: bigint[], now: Date, formatCourse = courseRef) {
    const events = await this.prisma.calendarEvent.findMany({
      where: this.manualEventWhere(userId, courseIds, now, new Date(now.getTime() + EVENT_HORIZON_DAYS * DAY_MS)),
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
      course: e.course ? formatCourse(e.course) : e.tagCourse ? formatCourse(e.tagCourse) : null,
    }));
  }
}
