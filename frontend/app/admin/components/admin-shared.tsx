"use client";

import type { ReactNode } from "react";
import type { AdminUser } from "@/lib/types/admin";
import type { BackendCourseStatus } from "@/lib/types/course";
import { translate, useI18n, type TranslationKey } from "@/lib/i18n";
import { formatTimeAndDate } from "@/lib/format-date";

export const roleLabels: Record<AdminUser["role"], string> = {
  get ADMIN() {
    return translate("roles.ADMIN");
  },
  get TEACHER() {
    return translate("roles.TEACHER");
  },
  get STUDENT() {
    return translate("roles.STUDENT");
  },
};

export const userStatusLabels: Record<AdminUser["status"], string> = {
  get ACTIVE() {
    return translate("admin.userStatus.ACTIVE");
  },
  get LOCKED() {
    return translate("admin.userStatus.LOCKED");
  },
};

export const courseStatusLabels: Record<BackendCourseStatus, string> = {
  get ACTIVE() {
    return translate("admin.courseStatus.ACTIVE");
  },
  get CLOSED() {
    return translate("admin.courseStatus.CLOSED");
  },
  get ARCHIVED() {
    return translate("admin.courseStatus.ARCHIVED");
  },
};

const AUDIT_ACTION_KEYS = [
  "LOGIN_SUCCEEDED",
  "LOGIN_FAILED",
  "LOGIN_LOCKED_OUT",
  "LOGOUT",
  "LOGOUT_ALL",
  "PASSWORD_CHANGED",
  "PASSWORD_RESET",
  "REFRESH_TOKEN_REUSED",
  "USER_STATUS_CHANGED",
  "USER_ROLE_CHANGED",
  "USER_INVITED",
  "USER_FORCE_LOGOUT",
  "USER_FORCE_PASSWORD_RESET",
  "COURSE_STATUS_CHANGED",
  "COURSE_UPDATED",
  "COURSE_DELETED",
  "COURSE_CODE_REGENERATED",
  "ENROLLMENT_REMOVED",
  "ENROLLMENT_RESTORED",
  "ENROLLMENT_LEFT",
  "MODULE_DELETED",
  "CONTENT_VISIBILITY_CHANGED",
  "LESSON_DELETED",
  "ASSIGNMENT_DELETED",
  "ASSIGNMENT_REOPENED",
  "QUIZ_DELETED",
  // Thùng rác (NC-A5)
  "CONTENT_RESTORED",
  "CONTENT_PURGED",
  "QUIZ_UNPUBLISHED",
  "QUIZ_REGRADED",
  "QUIZ_ATTEMPT_DELETED",
  "OVERRIDE_CHANGED",
  "GRADE_DELETED",
  "GRADES_RELEASED",
  "GRADE_RESCALED",
  "ANNOUNCEMENT_CANCELLED",
  "CALENDAR_EVENT_DELETED",
] as const;

export const auditActionLabels: Record<string, string> = {};
for (const key of AUDIT_ACTION_KEYS) {
  Object.defineProperty(auditActionLabels, key, {
    enumerable: true,
    get: () => translate(`admin.auditActions.${key}` as TranslationKey),
  });
}

const AUDIT_ENTITY_KEYS = [
  "User",
  "Course",
  "Enrollment",
  "Module",
  "Lesson",
  "Assignment",
  "Quiz",
  "QuizAttempt",
  "QuizOverride",
  "Grade",
  "GradeItem",
  "Announcement",
  "CalendarEvent",
] as const;

export const auditEntityLabels: Record<string, string> = {};
for (const key of AUDIT_ENTITY_KEYS) {
  Object.defineProperty(auditEntityLabels, key, {
    enumerable: true,
    get: () => translate(`admin.auditEntities.${key}` as TranslationKey),
  });
}

export function RoleBadge({ role }: { role: AdminUser["role"] }) {
  useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset ${
        role === "ADMIN"
          ? "bg-violet-50 text-violet-700 ring-violet-200"
          : role === "TEACHER"
            ? "bg-sky-50 text-sky-700 ring-sky-200"
            : "bg-slate-50 text-slate-600 ring-slate-200"
      }`}
    >
      {roleLabels[role]}
    </span>
  );
}

export function StatusBadge({ status }: { status: AdminUser["status"] }) {
  useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset ${
        status === "ACTIVE"
          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
          : "bg-rose-50 text-rose-700 ring-rose-200"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${status === "ACTIVE" ? "bg-emerald-500" : "bg-rose-500"}`}
      />
      {userStatusLabels[status]}
    </span>
  );
}

export function ClassStatusBadge({ status }: { status: BackendCourseStatus }) {
  useI18n();
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ring-1 ring-inset ${
        status === "ACTIVE"
          ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
          : status === "CLOSED"
            ? "bg-amber-50 text-amber-700 ring-amber-200"
            : "bg-slate-100 text-slate-600 ring-slate-200"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          status === "ACTIVE" ? "bg-emerald-500" : status === "CLOSED" ? "bg-amber-500" : "bg-slate-400"
        }`}
      />
      {courseStatusLabels[status]}
    </span>
  );
}

/** Nhãn ô nhập trong biểu mẫu ngăn kéo — cùng kiểu cho ô nhập, ô chọn và vùng nhập lý do */
export const adminFieldLabelClass = "mb-1.5 block text-sm font-medium text-slate-700";

/** Thời điểm hiển thị trong khu quản trị: "HH:mm, dd/MM/yyyy" — giống dòng thời gian trên trang tổng quan */
export function adminDateTime(value: string | null | undefined) {
  return formatTimeAndDate(value);
}

/**
 * Danh sách thông tin dạng "nhãn — giá trị" trong ngăn kéo chi tiết (ngày tạo, mã bản ghi, địa chỉ IP…),
 * mỗi dòng một cặp, phân cách bằng đường kẻ mảnh — dùng chung cho chi tiết người dùng / khóa học / nhật ký.
 */
export function AdminDetailList({
  items,
}: {
  items: { label: string; value: ReactNode; mono?: boolean }[];
}) {
  return (
    <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 px-4 text-sm">
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:gap-4">
          <dt className="shrink-0 text-slate-500 sm:w-32">{item.label}</dt>
          <dd
            className={`min-w-0 flex-1 break-words text-slate-800 sm:text-right ${item.mono ? "break-all font-mono text-[13px]" : ""}`}
          >
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const adminInputClass =
  "rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand/50 focus:ring-4 focus:ring-brand-soft disabled:opacity-50";
export const adminButtonClass =
  "rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-brand/30 hover:bg-brand-soft hover:text-brand focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40";

/** Ô nhập / ô chọn gọn trong hàng bộ lọc của thẻ danh sách — cùng chiều cao, bo góc với trang khu giáo viên */
export const adminToolbarInputClass =
  "h-10 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none transition placeholder:text-slate-400 hover:border-slate-400 focus:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:opacity-50";

/** Tiêu đề trang khu quản trị — cùng kiểu tiêu đề sáng của khu giáo viên; nút thao tác chính đặt ở `actions` */
export function AdminPageHeader({
  kind,
  actions,
}: {
  kind: "users" | "classes" | "audit-logs";
  actions?: ReactNode;
}) {
  const { t } = useI18n();
  const config = {
    users: { title: t("admin.header.usersTitle"), description: t("admin.header.usersDesc") },
    classes: { title: t("admin.header.classesTitle"), description: t("admin.header.classesDesc") },
    "audit-logs": { title: t("admin.header.logsTitle"), description: t("admin.header.logsDesc") },
  }[kind];

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-[26px] font-black tracking-tight text-slate-900">{config.title}</h1>
        <p className="mt-0.5 text-[14px] text-slate-500">{config.description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/**
 * Thẻ danh sách khu quản trị: hàng đầu gồm tên thẻ + tổng số khớp bộ lọc (bên phải), hàng bộ lọc gọn bên dưới,
 * rồi tới bảng / phân trang (`children`, tràn sát mép thẻ).
 */
export function AdminListCard({
  title,
  totalText,
  toolbar,
  busy,
  children,
}: {
  title: string;
  /** Dòng tổng số đã dịch (vd. "Có 36 người dùng"); chưa có dữ liệu → không hiện */
  totalText?: string;
  toolbar?: ReactNode;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className="mt-6 min-w-0 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs"
      aria-label={title}
      aria-busy={busy}
    >
      <div className="border-b border-slate-100 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[16px] font-bold text-slate-800">{title}</h2>
          {totalText && <p className="text-[12px] font-semibold text-slate-600">{totalText}</p>}
        </div>
        {toolbar && <div className="mt-3">{toolbar}</div>}
      </div>
      {children}
    </section>
  );
}
