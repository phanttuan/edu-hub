import { GraduationCap, ScrollText, ShieldCheck, Users } from "lucide-react";
import type { AdminUser } from "@/lib/types/admin";
import type { BackendCourseStatus } from "@/lib/types/course";

export const roleLabels = {
  ADMIN: "Quản trị viên",
  TEACHER: "Giáo viên",
  STUDENT: "Học viên",
};
export const userStatusLabels = { ACTIVE: "Hoạt động", LOCKED: "Bị khóa" };
export const courseStatusLabels = {
  ACTIVE: "Đang hoạt động",
  CLOSED: "Đã kết thúc",
  ARCHIVED: "Đã lưu trữ",
};

/** Nhãn các mã hành động — khớp AuditAction ở backend (common/audit/audit-log.service.ts) (CS-47) */
export const auditActionLabels: Record<string, string> = {
  LOGIN_SUCCEEDED: "Đăng nhập thành công",
  LOGIN_FAILED: "Đăng nhập thất bại",
  LOGIN_LOCKED_OUT: "Tạm khóa đăng nhập (sai nhiều lần)",
  LOGOUT: "Đăng xuất",
  LOGOUT_ALL: "Đăng xuất mọi thiết bị",
  PASSWORD_CHANGED: "Đổi mật khẩu",
  PASSWORD_RESET: "Đặt lại mật khẩu (quên mật khẩu)",
  REFRESH_TOKEN_REUSED: "Phát hiện phiên bị dùng lại",
  USER_STATUS_CHANGED: "Đổi trạng thái tài khoản",
  USER_ROLE_CHANGED: "Đổi vai trò",
  USER_INVITED: "Mời / tạo người dùng",
  USER_FORCE_LOGOUT: "Buộc đăng xuất",
  USER_FORCE_PASSWORD_RESET: "Buộc đặt lại mật khẩu",
  COURSE_STATUS_CHANGED: "Đổi trạng thái khóa học",
  COURSE_DELETED: "Xóa khóa học",
  COURSE_CODE_REGENERATED: "Đổi mã khóa học",
  ENROLLMENT_REMOVED: "Gỡ học viên khỏi khóa học",
  ENROLLMENT_RESTORED: "Khôi phục học viên",
  ENROLLMENT_LEFT: "Học viên rời khóa học",
  MODULE_DELETED: "Xóa chủ đề",
  CONTENT_VISIBILITY_CHANGED: "Đổi trạng thái hiển thị nội dung",
  LESSON_DELETED: "Xóa học liệu",
  ASSIGNMENT_DELETED: "Xóa bài tập",
  ASSIGNMENT_REOPENED: "Mở lại bài tập",
  QUIZ_DELETED: "Xóa đề kiểm tra",
  QUIZ_UNPUBLISHED: "Gỡ công bố đề kiểm tra",
  QUIZ_REGRADED: "Chấm lại đề kiểm tra",
  QUIZ_ATTEMPT_DELETED: "Xóa lượt làm bài",
  OVERRIDE_CHANGED: "Đổi ngoại lệ học viên",
  GRADE_DELETED: "Xóa điểm",
  GRADES_RELEASED: "Công bố điểm",
  GRADE_RESCALED: "Quy đổi thang điểm",
  ANNOUNCEMENT_CANCELLED: "Hủy thông báo",
  CALENDAR_EVENT_DELETED: "Xóa sự kiện lịch khóa học",
};

export const auditEntityLabels: Record<string, string> = {
  User: "Tài khoản",
  Course: "Khóa học",
  Enrollment: "Ghi danh",
  Module: "Chủ đề",
  Lesson: "Học liệu",
  Assignment: "Bài tập",
  Quiz: "Đề kiểm tra",
  QuizAttempt: "Lượt làm bài",
  QuizOverride: "Ngoại lệ đề kiểm tra",
  Grade: "Điểm",
  GradeItem: "Cột điểm",
  Announcement: "Thông báo",
  CalendarEvent: "Sự kiện lịch",
};
export function RoleBadge({ role }: { role: AdminUser["role"] }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset ${role === "ADMIN" ? "bg-violet-50 text-violet-700 ring-violet-200" : role === "TEACHER" ? "bg-sky-50 text-sky-700 ring-sky-200" : "bg-slate-50 text-slate-600 ring-slate-200"}`}
    >
      {roleLabels[role]}
    </span>
  );
}
export function StatusBadge({ status }: { status: AdminUser["status"] }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset ${status === "ACTIVE" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${status === "ACTIVE" ? "bg-emerald-500" : "bg-rose-500"}`}
      />
      {userStatusLabels[status]}
    </span>
  );
}
export function ClassStatusBadge({ status }: { status: BackendCourseStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset ${status === "ACTIVE" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200"}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${status === "ACTIVE" ? "bg-emerald-500" : "bg-slate-400"}`}
      />
      {courseStatusLabels[status]}
    </span>
  );
}
export const adminInputClass =
  "rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-50 disabled:opacity-50";
export const adminButtonClass =
  "rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-40";

export function AdminPageHeader({
  kind,
  total,
}: {
  kind: "users" | "classes" | "audit-logs";
  total?: number;
}) {
  const config = {
    users: {
      title: "Quản lý người dùng",
      description: "Kết nối đúng người. Quản lý quyền truy cập an toàn.",
      entity: "Người dùng",
      icon: Users,
    },
    classes: {
      title: "Quản lý khóa học",
      description: "Theo dõi khóa học. Giữ mọi hoạt động trong tầm kiểm soát.",
      entity: "Khóa học",
      icon: GraduationCap,
    },
    "audit-logs": {
      title: "Nhật ký quản trị",
      description: "Theo dõi thay đổi. Minh bạch từng quyết định.",
      entity: "Bản ghi",
      icon: ScrollText,
    },
  }[kind];
  const Icon = config.icon;
  return (
    <section className="relative mb-6 overflow-hidden rounded-[24px] bg-slate-950 px-6 py-7 text-white shadow-lg shadow-indigo-950/10 sm:px-8 sm:py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-28 h-80 w-80 rounded-full border-[50px] border-indigo-500/15"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 h-52 w-96 bg-gradient-to-tl from-indigo-600/40 to-transparent"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div>
          <p className="mb-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5" /> Không gian quản trị
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {config.title}
            <span className="text-indigo-400">.</span>
          </h1>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-400">
            {config.description}
          </p>
        </div>
        <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-sm">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-400/15 text-indigo-300">
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <p className="text-3xl font-bold tabular-nums tracking-tight">
              {total === undefined ? "—" : total.toLocaleString("vi-VN")}
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              {config.entity} phù hợp bộ lọc
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
