import { getIntlLocale, getLocale, translate } from "./i18n";

export type DateInput = string | number | Date | null | undefined;

const FALLBACK = "—";

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatters(locale = getLocale()) {
  const tag = locale === "en" ? "en-GB" : "vi-VN";
  const weekdayTag = getIntlLocale(locale);
  return {
    date: new Intl.DateTimeFormat(tag, { day: "2-digit", month: "2-digit", year: "numeric" }),
    time: new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", hour12: false }),
    weekday: new Intl.DateTimeFormat(weekdayTag, { weekday: "long" }),
    relative: new Intl.RelativeTimeFormat(weekdayTag, { numeric: "auto" }),
  };
}

export function formatDate(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? formatters().date.format(d) : fallback;
}

export function formatTime(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? formatters().time.format(d) : fallback;
}

export function formatDateTime(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  if (!d) return fallback;
  const fmt = formatters();
  return `${fmt.time.format(d)} ${fmt.date.format(d)}`;
}

export function formatLongDate(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  if (!d) return fallback;
  const fmt = formatters();
  const weekday = fmt.weekday.format(d);
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${fmt.date.format(d)}`;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

export function formatRelative(value: DateInput, now: Date = new Date(), fallback = FALLBACK): string {
  const d = toDate(value);
  if (!d) return fallback;
  const diffSec = Math.round((d.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return translate("common.justNow").toLowerCase();
  const rel = formatters().relative;
  for (const [unit, sec] of UNITS) {
    if (abs >= sec) return rel.format(Math.round(diffSec / sec), unit);
  }
  return rel.format(Math.round(diffSec / 60), "minute");
}

/* ───────────────────── NC-C6: các định dạng trước đây nằm rải rác (assignment-utils, quiz-utils, dashboard…) ───────────────────── */

const pad2 = (n: number) => String(n).padStart(2, "0");
const numericDate = (d: Date) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
const clock = (d: Date) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const capitalize = (s: string) => (s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : s);

/** "dd/MM/yyyy HH:mm" — hạn nộp, thời điểm nộp bài (giống nhau ở mọi ngôn ngữ) */
export function formatDateAndTime(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? `${numericDate(d)} ${clock(d)}` : fallback;
}

/** "HH:mm, dd/MM/yyyy" — dòng thời gian trên trang tổng quan, thông báo */
export function formatTimeAndDate(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  return d ? `${clock(d)}, ${numericDate(d)}` : fallback;
}

/** "Thứ Hai, dd/MM/yyyy HH:mm" — thứ theo ngôn ngữ đang chọn */
export function formatDateTimeLong(value: DateInput, fallback = FALLBACK): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${capitalize(formatters().weekday.format(d))}, ${formatDateAndTime(d)}`;
}

/** Khoảng thời gian dạng chữ: "2 ngày 3 giờ", "45 phút" (tối thiểu 1 phút); dấu của `ms` bị bỏ qua */
export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  const minutes = Math.floor(abs / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) {
    return hours % 24
      ? translate("assignment.durationDaysHours", { days, hours: hours % 24 })
      : translate("assignment.durationDays", { days });
  }
  if (hours >= 1) {
    return minutes % 60
      ? translate("assignment.durationHoursMinutes", { hours, minutes: minutes % 60 })
      : translate("assignment.durationHours", { hours });
  }
  return translate("assignment.durationMinutes", { minutes: Math.max(1, minutes) });
}

/** Đồng hồ đếm ngược "mm:ss" hoặc "h:mm:ss" (âm → 00:00) */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}
