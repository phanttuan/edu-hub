/**
 * Định dạng ngày giờ dùng chung cho toàn giao diện (CS-57: thay cho ~5 hàm viết lại ở nhiều nơi).
 * Luôn theo tiếng Việt (vi-VN) và múi giờ của trình duyệt; giá trị rỗng / không hợp lệ trả về `fallback` ("—").
 *
 *   formatDate("2026-11-27T08:00:00Z")      → "27/11/2026"
 *   formatDateTime("2026-11-27T08:00:00Z")  → "15:00 27/11/2026"
 *   formatTime(date)                         → "15:00"
 *   formatRelative(date)                     → "5 phút trước" / "sau 2 ngày"
 */

export type DateInput = string | number | Date | null | undefined;

const FALLBACK = "—";

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dateFmt = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });
const timeFmt = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
const weekdayFmt = new Intl.DateTimeFormat("vi-VN", { weekday: "long" });

/** "27/11/2026" */
export function formatDate(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? dateFmt.format(d) : fallback;
}

/** "15:00" */
export function formatTime(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? timeFmt.format(d) : fallback;
}

/** "15:00 27/11/2026" — giờ trước ngày như cách viết hạn nộp quen thuộc */
export function formatDateTime(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? `${timeFmt.format(d)} ${dateFmt.format(d)}` : fallback;
}

/** "Thứ Sáu, 27/11/2026" */
export function formatLongDate(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  if (!d) return fallback;
  const weekday = weekdayFmt.format(d);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${dateFmt.format(d)}`;
}

const relativeFmt = new Intl.RelativeTimeFormat("vi-VN", { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "5 phút trước", "sau 2 ngày", "vừa xong" (dưới 1 phút) */
export function formatRelative(value: DateInput, now: Date = new Date(), fallback = FALLBACK): string {
  const d = toDate(value);
  if (!d) return fallback;
  const diffSec = Math.round((d.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return "vừa xong";
  for (const [unit, sec] of UNITS) {
    if (abs >= sec) return relativeFmt.format(Math.round(diffSec / sec), unit);
  }
  return relativeFmt.format(Math.round(diffSec / 60), "minute");
}
