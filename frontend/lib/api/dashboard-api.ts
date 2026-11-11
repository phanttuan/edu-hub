import { apiFetch } from "./http-client";

/** Dữ liệu trang tổng quan theo vai trò — GET /dashboard/me (tổng hợp từ bài nộp, sổ điểm, đề kiểm tra, lịch) */

export interface DashboardCourseRef {
  id: string;
  courseCode: string;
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

/** Sinh viên: bài tập chưa nộp / đề kiểm tra chưa làm */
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
  /** Đề kiểm tra đang làm dở */
  inProgress: boolean;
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
    /** Bài tập đã nộp + đề kiểm tra đã làm, trên tổng số đã công bố trong các khóa học đang tham gia */
    completedActivities: number;
    totalActivities: number;
    gradedItems: number;
    /** Thang 10; null khi chưa có điểm nào */
    averageScore: number | null;
    upcomingEvents: number;
  };
  todo: StudentTodoItem[];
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
