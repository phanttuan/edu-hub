import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";
import { translate } from "@/lib/i18n";

export function calendarCourseLabel(course: CalendarCourseRef) {
  return course.courseCode ? `${course.courseCode} · ${course.name}` : course.name;
}

export const pad = (n: number) => String(n).padStart(2, "0");

export const toKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function deadlineActionLabel(evt: CalendarEventDto, role: "TEACHER" | "STUDENT"): string {
  if (evt.sourceStatus === "CLOSED") return translate("calendar.actionView");
  const isAssignment = evt.sourceType === "ASSIGNMENT_DEADLINE";
  if (role === "TEACHER") return isAssignment ? translate("calendar.actionViewSubmissions") : translate("calendar.actionViewResults");
  const my = evt.activity?.my;
  if (isAssignment) {
    if (my?.state === "GRADED") return translate("calendar.actionViewScore");
    if (my?.state === "SUBMITTED") return translate("calendar.actionViewMySubmission");
    return translate("calendar.actionSubmit");
  }
  if (my?.inProgress) return translate("calendar.actionContinue");
  if (my?.state === "ATTEMPTED") {
    const left = (evt.activity?.maxAttempts ?? 1) - (my.attemptsUsed ?? 0);
    return left > 0 ? translate("calendar.actionRetry") : translate("calendar.actionViewResults");
  }
  return translate("calendar.actionAttempt");
}

export function eventSpan(evt: CalendarEventDto): { start: Date; end: Date; multiDay: boolean } {
  const isDeadline = evt.sourceType !== "MANUAL";
  const start = new Date(isDeadline && evt.activity?.openAt ? evt.activity.openAt : evt.startAt);
  const end = new Date(evt.endAt);
  const differentDay = toKey(start) !== toKey(end);
  return { start, end, multiDay: differentDay && (isDeadline || !evt.withoutDuration) };
}
