"use client";

import { GraduationCap, ScrollText, ShieldCheck, Users } from "lucide-react";
import type { AdminUser } from "@/lib/types/admin";
import type { BackendCourseStatus } from "@/lib/types/course";
import { translate, useI18n, type TranslationKey } from "@/lib/i18n";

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
          : "bg-slate-100 text-slate-600 ring-slate-200"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${status === "ACTIVE" ? "bg-emerald-500" : "bg-slate-400"}`}
      />
      {courseStatusLabels[status]}
    </span>
  );
}

export const adminInputClass =
  "rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand/50 focus:ring-4 focus:ring-brand-soft disabled:opacity-50";
export const adminButtonClass =
  "rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-brand/30 hover:bg-brand-soft hover:text-brand focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-40";

export function AdminPageHeader({
  kind,
  total,
}: {
  kind: "users" | "classes" | "audit-logs";
  total?: number;
}) {
  const { t, intlLocale } = useI18n();
  const config = {
    users: {
      title: t("admin.header.usersTitle"),
      description: t("admin.header.usersDesc"),
      entity: t("admin.header.usersEntity"),
      icon: Users,
    },
    classes: {
      title: t("admin.header.classesTitle"),
      description: t("admin.header.classesDesc"),
      entity: t("admin.header.classesEntity"),
      icon: GraduationCap,
    },
    "audit-logs": {
      title: t("admin.header.logsTitle"),
      description: t("admin.header.logsDesc"),
      entity: t("admin.header.logsEntity"),
      icon: ScrollText,
    },
  }[kind];
  const Icon = config.icon;

  return (
    <section className="relative mb-6 overflow-hidden rounded-[24px] bg-slate-950 px-6 py-7 text-white shadow-lg shadow-slate-950/10 sm:px-8 sm:py-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-28 h-80 w-80 rounded-full border-[50px] border-brand/15"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 h-52 w-96 bg-gradient-to-tl from-brand/40 to-transparent"
      />
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div>
          <p className="mb-4 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-brand-soft">
            <ShieldCheck className="h-3.5 w-3.5" /> {t("admin.spaceBadge")}
          </p>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {config.title}
            <span className="text-brand-soft">.</span>
          </h1>
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-400">
            {config.description}
          </p>
        </div>
        <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-white/5 px-5 py-4 backdrop-blur-sm">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/20 text-brand-soft">
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <p className="text-3xl font-bold tabular-nums tracking-tight">
              {total === undefined ? "—" : total.toLocaleString(intlLocale)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              {t("admin.matchedSuffix", { entity: config.entity })}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
