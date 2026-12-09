"use client";

import { useEffect, useState } from "react";
import {
  Award,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarX,
  ClipboardCheck,
  FileText,
  Inbox,
  Info,
  Megaphone,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { NotificationAudience, NotificationItem, NotificationType } from "../types/notification";
import { getIntlLocale, translate } from "../i18n";
import { formatTimeAndDate } from "../format-date";

export interface NotificationTypeMeta {
  label: string;
  Icon: LucideIcon;
  tone: string;
  chip: string;
}

function typeMeta(type: NotificationType, Icon: LucideIcon, tone: string, chip: string): NotificationTypeMeta {
  return {
    Icon,
    tone,
    chip,
    get label() {
      return translate(`notifications.types.${type}`);
    },
  };
}

export const NOTIFICATION_TYPE_META: Record<NotificationType, NotificationTypeMeta> = {
  ASSIGNMENT_NEW: typeMeta("ASSIGNMENT_NEW", FileText, "bg-orange-100 text-orange-600", "bg-orange-50 text-orange-700"),
  QUIZ_NEW: typeMeta("QUIZ_NEW", ClipboardCheck, "bg-violet-100 text-violet-600", "bg-violet-50 text-violet-700"),
  LESSON_NEW: typeMeta("LESSON_NEW", BookOpen, "bg-sky-100 text-sky-600", "bg-sky-50 text-sky-700"),
  ANNOUNCEMENT_NEW: typeMeta("ANNOUNCEMENT_NEW", Megaphone, "bg-blue-100 text-blue-600", "bg-blue-50 text-blue-700"),
  EVENT_NEW: typeMeta("EVENT_NEW", CalendarDays, "bg-teal-100 text-teal-600", "bg-teal-50 text-teal-700"),
  GRADE_POSTED: typeMeta("GRADE_POSTED", Award, "bg-emerald-100 text-emerald-600", "bg-emerald-50 text-emerald-700"),
  SYSTEM_ALERT: typeMeta("SYSTEM_ALERT", Info, "bg-slate-100 text-slate-600", "bg-slate-100 text-slate-600"),
  ACTIVITY_UPDATED: typeMeta("ACTIVITY_UPDATED", CalendarClock, "bg-amber-100 text-amber-600", "bg-amber-50 text-amber-700"),
  EVENT_CANCELLED: typeMeta("EVENT_CANCELLED", CalendarX, "bg-rose-100 text-rose-600", "bg-rose-50 text-rose-700"),
  SUBMISSION_NEW: typeMeta("SUBMISSION_NEW", Inbox, "bg-orange-100 text-orange-600", "bg-orange-50 text-orange-700"),
  ENROLLMENT_NEW: typeMeta("ENROLLMENT_NEW", UserPlus, "bg-indigo-100 text-indigo-600", "bg-indigo-50 text-indigo-700"),
  ENROLLMENT_UPDATED: typeMeta("ENROLLMENT_UPDATED", Users, "bg-slate-100 text-slate-600", "bg-slate-100 text-slate-700"),
};

export const NOTIFICATION_TYPE_ORDER: NotificationType[] = [
  "ANNOUNCEMENT_NEW",
  "SUBMISSION_NEW",
  "ENROLLMENT_NEW",
  "ASSIGNMENT_NEW",
  "QUIZ_NEW",
  "LESSON_NEW",
  "EVENT_NEW",
  "ACTIVITY_UPDATED",
  "EVENT_CANCELLED",
  "GRADE_POSTED",
  "ENROLLMENT_UPDATED",
  "SYSTEM_ALERT",
];

export const NOTIFICATION_COPY: Record<NotificationAudience, { subtitle: string; empty: string }> = {
  student: {
    get subtitle() { return translate("notifications.studentSubtitle"); },
    get empty() { return translate("notifications.studentEmpty"); },
  },
  teacher: {
    get subtitle() { return translate("notifications.teacherSubtitle"); },
    get empty() { return translate("notifications.teacherEmpty"); },
  },
};

export const notificationsPageHref = (audience: NotificationAudience) => `/${audience}/notifications`;

/**
 * Nội dung gốc đã vào thùng rác / bị gỡ hoặc người xem không còn trong khóa (`targetAvailable=false`) →
 * hiển thị thông báo không kèm liên kết, có chú thích nhẹ. Thông báo không gắn mục nào (hệ thống) không tính.
 */
export function isNotificationTargetGone(n: NotificationItem): boolean {
  return n.type !== "EVENT_CANCELLED" && !!n.targetType && !n.targetAvailable;
}

export function notificationHref(n: NotificationItem, audience: NotificationAudience): string | null {
  if (n.type === "EVENT_CANCELLED") return `/${audience}/schedule`;
  if (!n.targetAvailable || !n.targetType || !n.targetId) return null;
  const courseBase = n.course ? `/${audience}/content/courses/${n.course.id}` : null;
  switch (n.targetType) {
    case "COURSE":
      if (audience === "teacher" && (n.type === "ENROLLMENT_NEW" || n.type === "ENROLLMENT_UPDATED")) {
        return `/${audience}/content/courses/${n.targetId}?tab=members`;
      }
      return `/${audience}/content/courses/${n.targetId}`;
    case "ANNOUNCEMENT":
      return courseBase && `${courseBase}?announcement=${n.targetId}`;
    case "ASSIGNMENT":
      return courseBase && `${courseBase}/assignments/${n.targetId}`;
    case "QUIZ":
      if (n.type === "GRADE_POSTED") return courseBase && `${courseBase}?tab=grades`;
      return courseBase && `${courseBase}/quizzes/${n.targetId}`;
    case "LESSON":
      return courseBase && `${courseBase}/lessons/${n.targetId}`;
    case "CALENDAR_EVENT":
      return `/${audience}/schedule?event=${n.targetId}`;
    default:
      return null;
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const pad = (n: number) => String(n).padStart(2, "0");

export function formatRelativeTime(iso: string, now: number): string {
  const date = new Date(iso);
  const diff = Math.max(0, now - date.getTime());
  if (diff < MINUTE) return translate("common.justNow");
  if (diff < HOUR) return translate("notifications.minutesAgo", { count: Math.floor(diff / MINUTE) });

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date >= today) return translate("notifications.hoursAgo", { count: Math.floor(diff / HOUR) });
  if (date.getTime() >= today.getTime() - DAY) return translate("notifications.yesterdayAt", { time });
  if (diff < 7 * DAY) return translate("notifications.daysAgo", { count: Math.ceil((today.getTime() - date.getTime()) / DAY) });
  const sameYear = date.getFullYear() === today.getFullYear();
  const dateLabel = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}${sameYear ? "" : `/${date.getFullYear()}`}`;
  return translate("notifications.dateAt", { date: dateLabel, time });
}

/** "HH:mm, dd/MM/yyyy" — NC-C6: dùng chung lib/format-date.ts */
export function formatFullTime(iso: string): string {
  return formatTimeAndDate(iso, "");
}

export function dayGroupOf(iso: string, now: number): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const date = new Date(iso);
  const t = date.getTime();
  if (t >= today.getTime()) return translate("common.today");
  if (t >= today.getTime() - DAY) return translate("common.yesterday");
  const sameYear = date.getFullYear() === today.getFullYear();
  const weekdayRaw = date.toLocaleDateString(getIntlLocale(), { weekday: "long" });
  const weekday = `${weekdayRaw.charAt(0).toUpperCase()}${weekdayRaw.slice(1)}`;
  return `${weekday}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}${sameYear ? "" : `/${date.getFullYear()}`}`;
}

export function groupByDay<T extends { createdAt: string }>(items: T[], now: number): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = dayGroupOf(item.createdAt, now);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()];
}

export function useNow(intervalMs = MINUTE): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
