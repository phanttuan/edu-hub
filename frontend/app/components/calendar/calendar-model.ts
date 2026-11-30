import { CalendarDays, CheckCircle2, ClipboardList, ListChecks, User, Users } from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { formatLongDate, formatTime } from "@/lib/format-date";
import { translate } from "@/lib/i18n";
import { eventSpan, pad, toKey } from "./calendar-helpers";

/** Mô hình hiển thị của trang Lịch (loại mục, mốc thời gian, lưới tháng) — tách từ GoogleCalendarView (NC-C3) */

export type EventKind = "ASSIGNMENT" | "QUIZ" | "COURSE" | "PERSONAL" | "TASK";

export const KIND_STYLE: Record<EventKind, { dot: string; chip: string; icon: typeof CalendarDays }> = {
  ASSIGNMENT: { dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 hover:bg-rose-100", icon: ClipboardList },
  QUIZ: { dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700 hover:bg-violet-100", icon: ListChecks },
  COURSE: { dot: "bg-brand", chip: "bg-brand-soft text-brand hover:bg-brand/15", icon: Users },
  PERSONAL: { dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100", icon: User },
  TASK: { dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800 hover:bg-amber-100", icon: CheckCircle2 },
};
export const KIND_ORDER: EventKind[] = ["ASSIGNMENT", "QUIZ", "COURSE", "PERSONAL", "TASK"];

export function kindOf(evt: CalendarEventDto): EventKind {
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return "ASSIGNMENT";
  if (evt.sourceType === "QUIZ_DEADLINE") return "QUIZ";
  if (evt.scope === "COURSE") return "COURSE";
  return evt.itemType === "TASK" ? "TASK" : "PERSONAL";
}

export const WEEKDAY_HEAD_KEYS = [
  "calendar.weekdaysShort.mon",
  "calendar.weekdaysShort.tue",
  "calendar.weekdaysShort.wed",
  "calendar.weekdaysShort.thu",
  "calendar.weekdaysShort.fri",
  "calendar.weekdaysShort.sat",
  "calendar.weekdaysShort.sun",
] as const;

/** NC-C6: định dạng giờ / ngày dùng chung `lib/format-date` (trước đây mỗi file calendar tự viết fmtTime / fmtDate) */
export const fmtTime = (d: Date) => formatTime(d, "");
/** "Thứ Hai, dd/MM/yyyy" */
export const fmtDayLong = (d: Date) => formatLongDate(d, "");

export type Occurrence = { evt: CalendarEventDto; part: "single" | "start" | "middle" | "end" };

export const occurrenceDate = (o: Occurrence) => {
  const span = eventSpan(o.evt);
  return o.part === "start" ? span.start : o.part === "end" ? span.end : o.part === "middle" ? span.start : new Date(o.evt.startAt);
};
export const occurrenceTime = (o: Occurrence) => occurrenceDate(o).getTime();

export function occurrenceTimeLabel(o: Occurrence): string {
  if (o.part === "start") return translate("calendar.occStartAt", { time: fmtTime(occurrenceDate(o)) });
  if (o.part === "end") return translate("calendar.occEndAt", { time: fmtTime(occurrenceDate(o)) });
  if (o.part === "middle") return translate("calendar.occAllDay");
  return timeLabel(o.evt);
}

export function isDone(evt: CalendarEventDto): boolean {
  const my = evt.activity?.my;
  if (!my) return false;
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return my.state === "SUBMITTED" || my.state === "GRADED";
  return my.state === "ATTEMPTED";
}

export function isPendingWork(evt: CalendarEventDto): boolean {
  if (evt.itemType === "TASK") return !evt.isCompleted;
  if (evt.sourceType === "MANUAL" || evt.sourceStatus === "CLOSED") return false;
  return Boolean(evt.activity?.my) && !isDone(evt);
}

export function doneLabel(evt: CalendarEventDto): string | null {
  const my = evt.activity?.my;
  if (!my) return null;
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") {
    if (my.state === "GRADED") return translate("calendar.doneGraded");
    if (my.state === "SUBMITTED") return my.isLate ? translate("calendar.doneSubmittedLate") : translate("calendar.doneSubmitted");
    return null;
  }
  if (my.inProgress) return translate("calendar.doneInProgress");
  if (my.state === "ATTEMPTED") {
    return translate("calendar.doneAttempted", { used: my.attemptsUsed, max: evt.activity?.maxAttempts ?? "?" });
  }
  return null;
}

export const displayTitle = (evt: CalendarEventDto) => evt.activity?.title ?? evt.title.replace(/^Hạn (nộp|làm bài): /, "");

export function timeLabel(evt: CalendarEventDto): string {
  const s = new Date(evt.startAt);
  const e = new Date(evt.endAt);
  if (evt.withoutDuration || s.getTime() === e.getTime()) return fmtTime(s);
  return toKey(s) === toKey(e)
    ? `${fmtTime(s)} – ${fmtTime(e)}`
    : `${fmtTime(s)} – ${fmtTime(e)} ${pad(e.getDate())}/${pad(e.getMonth() + 1)}`;
}

export type MonthCell = { date: Date; key: string; inMonth: boolean };

export function buildMonthGrid(year: number, month: number): MonthCell[] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - lead);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { date, key: toKey(date), inMonth: date.getMonth() === month };
  });
}

/** Trải sự kiện ra các ngày của lưới tháng (sự kiện nhiều ngày: bắt đầu / giữa / kết thúc) */
export function groupByDay(events: CalendarEventDto[], keep: (evt: CalendarEventDto) => boolean): Map<string, Occurrence[]> {
  const map = new Map<string, Occurrence[]>();
  const push = (key: string, occ: Occurrence) => map.set(key, [...(map.get(key) ?? []), occ]);
  for (const evt of events) {
    if (!keep(evt)) continue;
    const span = eventSpan(evt);
    if (!span.multiDay) {
      push(toKey(new Date(evt.startAt)), { evt, part: "single" });
    } else {
      push(toKey(span.start), { evt, part: "start" });
      if (evt.sourceType === "MANUAL") {
        const day = new Date(span.start.getFullYear(), span.start.getMonth(), span.start.getDate() + 1);
        const endKey = toKey(span.end);
        for (let guard = 0; toKey(day) !== endKey && day < span.end && guard < 370; guard++) {
          push(toKey(day), { evt, part: "middle" });
          day.setDate(day.getDate() + 1);
        }
      }
      push(toKey(span.end), { evt, part: "end" });
    }
  }
  map.forEach((list) => list.sort((a, b) => occurrenceTime(a) - occurrenceTime(b)));
  return map;
}

export type TimelineRange = "7" | "30" | "90" | "OVERDUE";
export type TimelineSort = "DATE" | "COURSE";

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Khoảng thời gian tải cho dòng thời gian (tính tại `now`) */
export function timelineWindow(range: TimelineRange, now: number): { from: string; to: string } {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const from = range === "OVERDUE" ? new Date(now - 30 * DAY_MS) : startOfToday;
  const to = range === "OVERDUE" ? new Date(now) : new Date(now + Number(range) * DAY_MS);
  from.setSeconds(0, 0);
  to.setSeconds(0, 0);
  return { from: from.toISOString(), to: to.toISOString() };
}

/** Mục còn hiện trên dòng thời gian (ẩn việc đã xong, mục đã qua, bài đã nộp trong chế độ "Quá hạn") */
export function inTimeline(evt: CalendarEventDto, range: TimelineRange, now: number): boolean {
  if (evt.itemType === "TASK" && evt.isCompleted) return false;
  const start = new Date(evt.startAt).getTime();
  if (range === "OVERDUE") {
    const isDeadline = evt.sourceType !== "MANUAL";
    if (isDeadline && (evt.sourceStatus === "CLOSED" || isDone(evt))) return false;
    return (isDeadline || evt.itemType === "TASK") && start < now;
  }
  if (evt.sourceType !== "MANUAL" && new Date(evt.endAt).getTime() > now + Number(range) * DAY_MS) return false;
  if (new Date(evt.endAt).getTime() >= now) return true;
  return isPendingWork(evt);
}
