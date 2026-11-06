"use client";

import { useEffect, useState } from "react";
import {
  Award,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileText,
  Info,
  Megaphone,
  type LucideIcon,
} from "lucide-react";
import type { NotificationAudience, NotificationItem, NotificationType } from "../types/notification";

export interface NotificationTypeMeta {
  label: string;
  Icon: LucideIcon;
  /** Nền + màu icon tròn */
  tone: string;
  /** Chip nhãn loại */
  chip: string;
}

export const NOTIFICATION_TYPE_META: Record<NotificationType, NotificationTypeMeta> = {
  ASSIGNMENT_NEW: { label: "Bài tập", Icon: FileText, tone: "bg-orange-100 text-orange-600", chip: "bg-orange-50 text-orange-700" },
  QUIZ_NEW: { label: "Kiểm tra", Icon: ClipboardCheck, tone: "bg-violet-100 text-violet-600", chip: "bg-violet-50 text-violet-700" },
  LESSON_NEW: { label: "Học liệu", Icon: BookOpen, tone: "bg-sky-100 text-sky-600", chip: "bg-sky-50 text-sky-700" },
  ANNOUNCEMENT_NEW: { label: "Thông báo lớp", Icon: Megaphone, tone: "bg-blue-100 text-blue-600", chip: "bg-blue-50 text-blue-700" },
  EVENT_NEW: { label: "Sự kiện", Icon: CalendarDays, tone: "bg-teal-100 text-teal-600", chip: "bg-teal-50 text-teal-700" },
  GRADE_POSTED: { label: "Điểm số", Icon: Award, tone: "bg-emerald-100 text-emerald-600", chip: "bg-emerald-50 text-emerald-700" },
  SYSTEM_ALERT: { label: "Hệ thống", Icon: Info, tone: "bg-slate-100 text-slate-600", chip: "bg-slate-100 text-slate-600" },
};

/** Thứ tự các bộ lọc loại trên trang Thông báo */
export const NOTIFICATION_TYPE_ORDER: NotificationType[] = [
  "ANNOUNCEMENT_NEW",
  "ASSIGNMENT_NEW",
  "QUIZ_NEW",
  "LESSON_NEW",
  "EVENT_NEW",
  "GRADE_POSTED",
  "SYSTEM_ALERT",
];

/**
 * Câu chữ theo vai trò. Sinh viên nhận thông báo khi giáo viên đăng nội dung / chấm điểm;
 * hiện chưa có nghiệp vụ nào gửi thông báo cho giáo viên nên câu chữ không hứa hẹn loại thông báo cụ thể.
 */
export const NOTIFICATION_COPY: Record<NotificationAudience, { subtitle: string; empty: string }> = {
  student: {
    subtitle: "Bài tập, đề kiểm tra, học liệu, sự kiện, thông báo lớp và điểm số mới từ các khóa học của bạn.",
    empty:
      "Khi giáo viên đăng bài tập, đề kiểm tra, học liệu, sự kiện, thông báo lớp hoặc chấm điểm, bạn sẽ nhận được thông báo tại đây.",
  },
  teacher: {
    subtitle: "Các thông báo gửi tới tài khoản giáo viên của bạn.",
    empty: "Bạn chưa có thông báo nào. Thông báo gửi tới tài khoản của bạn sẽ hiển thị tại đây.",
  },
};

/** Đường dẫn trang Thông báo đầy đủ theo vai trò */
export const notificationsPageHref = (audience: NotificationAudience) => `/${audience}/notifications`;

/**
 * Đường dẫn tới nội dung gốc của thông báo theo vai trò người xem.
 * null khi nội dung không còn mở được (đã xóa / ẩn / đã rời khóa học — BR-EDU-142).
 */
export function notificationHref(n: NotificationItem, audience: NotificationAudience): string | null {
  if (!n.targetAvailable || !n.targetType || !n.targetId) return null;
  const courseBase = n.course ? `/${audience}/content/courses/${n.course.id}` : null;
  switch (n.targetType) {
    case "COURSE":
      return `/${audience}/content/courses/${n.targetId}`;
    case "ASSIGNMENT":
      return courseBase && `${courseBase}/assignments/${n.targetId}`;
    case "QUIZ":
      // Điểm đề kiểm tra do giáo viên sửa trong sổ điểm chỉ hiện ở tab "Điểm số" của khóa học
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

/** "Vừa xong", "5 phút trước", "3 giờ trước", "Hôm qua lúc 08:30", "3 ngày trước", rồi ngày cụ thể */
export function formatRelativeTime(iso: string, now: number): string {
  const date = new Date(iso);
  const diff = Math.max(0, now - date.getTime());
  if (diff < MINUTE) return "Vừa xong";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)} phút trước`;

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (date >= today) return `${Math.floor(diff / HOUR)} giờ trước`;
  if (date.getTime() >= today.getTime() - DAY) return `Hôm qua lúc ${time}`;
  if (diff < 7 * DAY) return `${Math.ceil((today.getTime() - date.getTime()) / DAY)} ngày trước`;
  const sameYear = date.getFullYear() === today.getFullYear();
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}${sameYear ? "" : `/${date.getFullYear()}`} lúc ${time}`;
}

/** Thời gian đầy đủ cho tooltip: "08:30, 05/11/2026" */
export function formatFullTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

const WEEKDAYS =["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];

/**
 * Nhóm theo đúng ngày của thông báo: "Hôm nay", "Hôm qua", còn lại ghi rõ thứ và ngày
 * ("Thứ Tư, 04/11" — khác năm thì thêm năm: "Thứ Hai, 29/12/2025").
 */
export function dayGroupOf(iso: string, now: number): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const date = new Date(iso);
  const t = date.getTime();
  if (t >= today.getTime()) return "Hôm nay";
  if (t >= today.getTime() - DAY) return "Hôm qua";
  const sameYear = date.getFullYear() === today.getFullYear();
  return `${WEEKDAYS[date.getDay()]}, ${pad(date.getDate())}/${pad(date.getMonth() + 1)}${sameYear ? "" : `/${date.getFullYear()}`}`;
}

/** Chia danh sách (đã sắp mới nhất trước) thành các nhóm theo ngày, giữ đúng thứ tự */
export function groupByDay<T extends { createdAt: string }>(items: T[], now: number): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = dayGroupOf(item.createdAt, now);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()];
}

/** Thời điểm hiện tại, tự cập nhật mỗi phút để "x phút trước" luôn đúng */
export function useNow(intervalMs = MINUTE): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
