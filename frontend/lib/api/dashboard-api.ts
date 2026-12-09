import { apiFetch } from "./http-client";

/** Dữ liệu trang tổng quan theo vai trò — GET /dashboard/me (tổng hợp từ bài nộp, sổ điểm, đề kiểm tra, lịch) */

export interface DashboardCourseRef {
  id: string;
  courseCode: string | null;
  name: string;
}

export type DashboardActivityKind = "ASSIGNMENT" | "QUIZ";

export interface DashboardEvent {
  id: string;
  title: string;
  itemType: "EVENT" | "TASK";
  scope: "PERSONAL" | "COURSE";
  startAt: string;
  endAt: string;
  isCompleted: boolean;
  course: DashboardCourseRef | null;
}

/** Học viên: bài tập chưa nộp / đề kiểm tra chưa làm */
export interface StudentTodoItem {
  kind: DashboardActivityKind;
  id: string;
  title: string;
  course: DashboardCourseRef;
  dueAt: string;
  /** Chưa tới giờ mở (null = đang mở) */
  opensAt: string | null;
  /** Bài tập đã quá hạn nhưng còn được nộp trễ */
  overdue: boolean;
  /** Nộp trễ được tới lúc này (null: tới khi giáo viên đóng bài) */
  lateUntil: string | null;
  /** Đề kiểm tra đang làm dở */
  inProgress: boolean;
}

/** Học viên: bài đã quá hạn / đã đóng mà chưa nộp, không còn nộp được (CS-35 "Thiếu bài") */
export interface StudentMissingItem {
  kind: DashboardActivityKind;
  id: string;
  title: string;
  course: DashboardCourseRef;
  dueAt: string;
  reason: "CLOSED" | "PAST_DUE";
}

export interface StudentRecentGrade {
  id: string;
  kind: DashboardActivityKind;
  activityId: string | null;
  title: string;
  course: DashboardCourseRef;
  score: string;
  maxScore: string;
  gradedAt: string;
}

export interface StudentDashboard {
  role: "STUDENT";
  stats: {
    courses: number;
    todo: number;
    /** Số bài thiếu (quá hạn / đã đóng mà chưa nộp) */
    missing: number;
    /** Bài tập đã nộp + đề kiểm tra đã làm, trên tổng số đã công bố trong các khóa học đang tham gia */
    completedActivities: number;
    totalActivities: number;
    gradedItems: number;
    /** Trung bình điểm tổng kết (thang 10) của các khóa học có điểm, tính theo công thức sổ điểm; null khi chưa có */
    averageScore: number | null;
    averageCourseCount: number;
    /** Sự kiện + hạn bài tập / đề kiểm tra trong 7 ngày tới */
    upcomingEvents: number;
  };
  todo: StudentTodoItem[];
  missing: StudentMissingItem[];
  recentGrades: StudentRecentGrade[];
  events: DashboardEvent[];
}

/** Giáo viên: bài tập có bài nộp đang chờ chấm */
export interface TeacherToGradeItem {
  id: string;
  title: string;
  course: DashboardCourseRef;
  dueAt: string;
  pending: number;
  oldestSubmittedAt: string;
}

/** Giáo viên: nội dung đang soạn dở (bản nháp chưa xuất bản) */
export interface TeacherDraftItem {
  kind: "LESSON" | DashboardActivityKind;
  id: string;
  title: string;
  course: DashboardCourseRef;
  /** Lần sửa gần nhất */
  updatedAt: string;
}

export interface TeacherDashboard {
  role: "TEACHER";
  stats: {
    courses: number;
    students: number;
    toGrade: number;
    openActivities: number;
    /** Số bài học / bài tập / đề kiểm tra còn ở trạng thái nháp */
    drafts: number;
    /** Sự kiện + hạn bài tập / đề kiểm tra trong 7 ngày tới */
    upcomingEvents: number;
  };
  toGrade: TeacherToGradeItem[];
  drafts: TeacherDraftItem[];
  events: DashboardEvent[];
}

export interface AdminDashboard {
  role: "ADMIN";
  stats: {
    users: number;
    students: number;
    teachers: number;
    admins: number;
    lockedUsers: number;
    newUsersLast7Days: number;
    courses: number;
    activeCourses: number;
    closedCourses: number;
    archivedCourses: number;
    activeEnrollments: number;
  };
}

export type Dashboard = StudentDashboard | TeacherDashboard | AdminDashboard;

export async function fetchDashboard<T extends Dashboard>(): Promise<T> {
  const res = await apiFetch<{ data: T }>("/dashboard/me");
  return res.data;
}

/* ───────────────────────── Trang tổng hợp nhiều khóa học (CS-55) ───────────────────────── */

/** Học viên: trang "Việc cần làm" */
export interface StudentTodoPage {
  todo: StudentTodoItem[];
  missing: StudentMissingItem[];
}

export interface StudentGradeItem {
  gradeItemId: string;
  kind: DashboardActivityKind;
  activityId: string;
  title: string;
  dueAt: string;
  maxScore: string;
  /** null: chưa có điểm hoặc điểm chưa được công bố */
  score: string | null;
  scoreOn10: string | null;
  gradedAt: string | null;
  /** Bài tập công bố điểm thủ công, giáo viên chưa công bố */
  pendingRelease: boolean;
}

export interface StudentCourseGrades {
  course: DashboardCourseRef & { status: "ACTIVE" | "CLOSED" | "ARCHIVED" };
  assignmentWeight: string;
  quizWeight: string;
  assignmentAvg: string | null;
  quizAvg: string | null;
  finalScore: string | null;
  weightNormalized: boolean;
  gradedCount: number;
  itemCount: number;
  items: StudentGradeItem[];
}

/** Học viên: trang "Điểm số" */
export interface StudentGradesPage {
  averageScore: number | null;
  averageCourseCount: number;
  courses: StudentCourseGrades[];
}

export interface GradingSubmission {
  id: string;
  student: { id: string; fullName: string };
  submittedAt: string;
  isLate: boolean;
}

export interface GradingQueueItem {
  id: string;
  title: string;
  course: DashboardCourseRef;
  dueAt: string;
  pending: number;
  late: number;
  oldestSubmittedAt: string;
  submissions: GradingSubmission[];
}

/** Giáo viên: trang "Cần chấm" */
export interface TeacherGradingPage {
  total: number;
  assignments: GradingQueueItem[];
}

// skipAuthRedirect: 403 hiện khối "Không có quyền" tại chỗ (CS-51), không chuyển trang
export async function fetchStudentTodo(): Promise<StudentTodoPage> {
  return (await apiFetch<{ data: StudentTodoPage }>("/dashboard/me/todo", { skipAuthRedirect: true })).data;
}

export async function fetchStudentGrades(): Promise<StudentGradesPage> {
  return (await apiFetch<{ data: StudentGradesPage }>("/dashboard/me/grades", { skipAuthRedirect: true })).data;
}

export async function fetchTeacherGrading(): Promise<TeacherGradingPage> {
  return (await apiFetch<{ data: TeacherGradingPage }>("/dashboard/me/grading", { skipAuthRedirect: true })).data;
}
