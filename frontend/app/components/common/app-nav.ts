import {
  Award,
  Bell,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  GraduationCap,
  Home,
  ListTodo,
  NotebookPen,
  ScrollText,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { translate, type TranslationKey } from "@/lib/i18n";

export type AppArea = "teacher" | "student" | "admin";

export interface AppNavItem {
  id: string;
  label: string;
  /** Khi render, dùng `t(labelKey)` của useI18n() — `label` đọc ngôn ngữ toàn cục, trên server luôn là tiếng Việt */
  labelKey?: TranslationKey;
  href: string;
  icon: LucideIcon;
}

function navItem(id: string, labelKey: TranslationKey, icon: LucideIcon, href: string): AppNavItem {
  return {
    id,
    icon,
    href,
    labelKey,
    get label() {
      return translate(labelKey);
    },
  };
}

export const APP_NAV: Record<AppArea, AppNavItem[]> = {
  teacher: [
    navItem("home", "nav.overview", Home, "/teacher"),
    navItem("content", "nav.courses", NotebookPen, "/teacher/content/courses"),
    navItem("grading", "nav.grading", ClipboardCheck, "/teacher/grading"),
    navItem("question-bank", "nav.questionBank", CheckSquare, "/teacher/question-bank"),
    navItem("notifs", "nav.notifications", Bell, "/teacher/notifications"),
    navItem("schedule", "nav.schedule", CalendarDays, "/teacher/schedule"),
  ],
  student: [
    navItem("home", "nav.overview", Home, "/student"),
    navItem("content", "nav.courses", NotebookPen, "/student/content"),
    navItem("todo", "nav.todo", ListTodo, "/student/todo"),
    navItem("grades", "nav.grades", Award, "/student/grades"),
    navItem("notifs", "nav.notifications", Bell, "/student/notifications"),
    navItem("schedule", "nav.schedule", CalendarDays, "/student/schedule"),
  ],
  admin: [
    navItem("home", "nav.overview", Home, "/admin"),
    navItem("users", "nav.users", Users, "/admin/users"),
    navItem("classes", "nav.courses", GraduationCap, "/admin/classes"),
    navItem("ai-usage", "nav.aiUsage", Sparkles, "/admin/ai-usage"),
    navItem("audit-logs", "nav.auditLogs", ScrollText, "/admin/audit-logs"),
  ],
};

export const PROFILE_HREF: Record<AppArea, string | null> = {
  teacher: "/teacher/profile",
  student: "/student/profile",
  admin: null,
};

export const COURSE_LIST_HREF: Record<Exclude<AppArea, "admin">, string> = {
  teacher: "/teacher/content/courses",
  student: "/student/content",
};

export function resolveActiveNavId(items: AppNavItem[], activeId: string | undefined, pathname: string | null): string | undefined {
  if (activeId && items.some((i) => i.id === activeId)) return activeId;
  if (!pathname) return activeId;
  let best: AppNavItem | undefined;
  for (const item of items) {
    const match = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (match && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.id ?? activeId;
}
