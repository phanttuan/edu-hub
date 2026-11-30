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
