import type {
  CalendarCourseRef,
  CalendarEventDto,
  CalendarEventScope,
  CalendarItemType,
  DurationMode,
} from "@/lib/types/calendar";
import { pad, toKey } from "./calendar-helpers";

/** Giá trị khởi tạo của form tạo / sửa sự kiện — tách từ CalendarEventModal (NC-C3) */

export interface CalendarDraftPayload {
  title?: string;
  itemType?: CalendarItemType;
  scope?: CalendarEventScope;
  courseId?: string | null;
  tagCourseId?: string | null;
  startDate?: string;
  startTime?: string;
  endDate?: string;
  endTime?: string;
  durationMode?: DurationMode;
  durationMinutes?: number;
  location?: string | null;
  description?: string | null;
}

const dateKey = toKey;
/** "HH:mm" cho ô <input type="time"> */
const timeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function buildInitialForm({
  initialEvent,
  initialDraft,
  presetDate,
  role,
  courses,
}: {
  initialEvent?: CalendarEventDto | null;
  initialDraft?: CalendarDraftPayload | null;
  presetDate?: string;
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
}) {
  const today = dateKey(new Date());
  const defaultScope: CalendarEventScope = role === "TEACHER" ? "COURSE" : "PERSONAL";

  if (initialEvent) {
    const s = new Date(initialEvent.startAt);
    const e = new Date(initialEvent.endAt);
    const instant = initialEvent.withoutDuration || s.getTime() === e.getTime();
    const diffMins = Math.round((e.getTime() - s.getTime()) / 60000);
    const sameDay = dateKey(s) === dateKey(e);
    const durationMode: DurationMode = instant ? "WITHOUT_DURATION" : sameDay ? "DURATION_MINUTES" : "UNTIL";
    return {
      title: initialEvent.title,
      itemType: initialEvent.itemType,
      scope: initialEvent.scope,
      courseId: initialEvent.courseId ?? "",
      tagCourseId: initialEvent.tagCourseId ?? "",
      startDate: dateKey(s),
      startTime: timeKey(s),
      durationMode,
      endDate: dateKey(e),
      endTime: timeKey(e),
      durationMinutes: !instant && diffMins > 0 ? diffMins : 60,
      location: initialEvent.location ?? "",
      description: initialEvent.description ?? "",
      linkKey: initialEvent.linkedActivity ? `${initialEvent.linkedActivity.type}:${initialEvent.linkedActivity.id}` : "",
    };
  }

  const d = initialDraft ?? {};
  const startDate = d.startDate || presetDate || today;
  return {
    title: d.title ?? "",
    itemType: d.itemType ?? ("EVENT" as CalendarItemType),
    scope: d.scope ?? defaultScope,
    courseId: d.courseId ?? (courses[0]?.id || ""),
    tagCourseId: d.tagCourseId ?? "",
    startDate,
    startTime: d.startTime ?? "08:00",
    durationMode: d.durationMode ?? ("WITHOUT_DURATION" as DurationMode),
    endDate: d.endDate ?? startDate,
    endTime: d.endTime ?? "09:00",
    durationMinutes: d.durationMinutes ?? 60,
    location: d.location ?? "",
    description: d.description ?? "",
    linkKey: "",
  };
}
