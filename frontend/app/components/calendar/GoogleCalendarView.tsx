"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardList,
  Clock,
  ListChecks,
  Loader2,
  MapPin,
  Plus,
  Search,
  Users,
  User,
} from "lucide-react";
import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";
import { fetchCalendarEvent, fetchCalendarEvents, updateCalendarEvent } from "@/lib/api/calendar-api";
import { toast } from "@/app/components/common/Toast";
import { translate, useI18n } from "@/lib/i18n";
import CalendarEventModal, { type CalendarDraftPayload } from "./CalendarEventModal";
import CalendarEventDetailModal from "./CalendarEventDetailModal";
import { calendarCourseLabel, deadlineActionLabel, eventSpan, pad, toKey } from "./calendar-helpers";

interface GoogleCalendarViewProps {
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
  isLoadingCourses?: boolean;
  externalSearchQuery?: string;
  focusEventId?: string | null;
  onFocusHandled?: () => void;
}

type EventKind = "ASSIGNMENT" | "QUIZ" | "COURSE" | "PERSONAL" | "TASK";

const KIND_STYLE: Record<EventKind, { dot: string; chip: string; icon: typeof CalendarDays }> = {
  ASSIGNMENT: { dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 hover:bg-rose-100", icon: ClipboardList },
  QUIZ: { dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700 hover:bg-violet-100", icon: ListChecks },
  COURSE: { dot: "bg-brand", chip: "bg-blue-50 text-brand hover:bg-blue-100", icon: Users },
  PERSONAL: { dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100", icon: User },
  TASK: { dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800 hover:bg-amber-100", icon: CheckCircle2 },
};
const KIND_ORDER: EventKind[] = ["ASSIGNMENT", "QUIZ", "COURSE", "PERSONAL", "TASK"];

function kindOf(evt: CalendarEventDto): EventKind {
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return "ASSIGNMENT";
  if (evt.sourceType === "QUIZ_DEADLINE") return "QUIZ";
  if (evt.scope === "COURSE") return "COURSE";
  return evt.itemType === "TASK" ? "TASK" : "PERSONAL";
}

const WEEKDAY_LONG_KEYS = [
  "calendar.weekdaysLong.sun",
  "calendar.weekdaysLong.mon",
  "calendar.weekdaysLong.tue",
  "calendar.weekdaysLong.wed",
  "calendar.weekdaysLong.thu",
  "calendar.weekdaysLong.fri",
  "calendar.weekdaysLong.sat",
] as const;

const WEEKDAY_HEAD_KEYS = [
  "calendar.weekdaysShort.mon",
  "calendar.weekdaysShort.tue",
  "calendar.weekdaysShort.wed",
  "calendar.weekdaysShort.thu",
  "calendar.weekdaysShort.fri",
  "calendar.weekdaysShort.sat",
  "calendar.weekdaysShort.sun",
] as const;

const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtDayLong = (d: Date) => `${translate(WEEKDAY_LONG_KEYS[d.getDay()])}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

type Occurrence = { evt: CalendarEventDto; part: "single" | "start" | "middle" | "end" };

const occurrenceDate = (o: Occurrence) => {
  const span = eventSpan(o.evt);
  return o.part === "start" ? span.start : o.part === "end" ? span.end : o.part === "middle" ? span.start : new Date(o.evt.startAt);
};
const occurrenceTime = (o: Occurrence) => occurrenceDate(o).getTime();

function occurrenceTimeLabel(o: Occurrence): string {
  if (o.part === "start") return translate("calendar.occStartAt", { time: fmtTime(occurrenceDate(o)) });
  if (o.part === "end") return translate("calendar.occEndAt", { time: fmtTime(occurrenceDate(o)) });
  if (o.part === "middle") return translate("calendar.occAllDay");
  return timeLabel(o.evt);
}

function isDone(evt: CalendarEventDto): boolean {
  const my = evt.activity?.my;
  if (!my) return false;
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return my.state === "SUBMITTED" || my.state === "GRADED";
  return my.state === "ATTEMPTED";
}

function isPendingWork(evt: CalendarEventDto): boolean {
  if (evt.itemType === "TASK") return !evt.isCompleted;
  if (evt.sourceType === "MANUAL" || evt.sourceStatus === "CLOSED") return false;
  return Boolean(evt.activity?.my) && !isDone(evt);
}

function doneLabel(evt: CalendarEventDto): string | null {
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

const displayTitle = (evt: CalendarEventDto) => evt.activity?.title ?? evt.title.replace(/^Hạn (nộp|làm bài): /, "");

function timeLabel(evt: CalendarEventDto): string {
  const s = new Date(evt.startAt);
  const e = new Date(evt.endAt);
  if (evt.withoutDuration || s.getTime() === e.getTime()) return fmtTime(s);
  return toKey(s) === toKey(e) ? `${fmtTime(s)} – ${fmtTime(e)}` : `${fmtTime(s)} – ${fmtTime(e)} ${pad(e.getDate())}/${pad(e.getMonth() + 1)}`;
}

function buildMonthGrid(year: number, month: number) {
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

type TimelineRange = "7" | "30" | "90" | "OVERDUE";
type TimelineSort = "DATE" | "COURSE";

const DAY_MS = 24 * 60 * 60 * 1000;

function TimeZoneNote() {
  const { t, locale } = useI18n();
  const [label, setLabel] = useState("");
  useEffect(() => {
    queueMicrotask(() => {
      const offset = -new Date().getTimezoneOffset();
      const h = Math.trunc(Math.abs(offset) / 60);
      const m = Math.abs(offset) % 60;
      const gmt = `GMT${offset >= 0 ? "+" : "-"}${h}${m ? `:${pad(m)}` : ""}`;
      setLabel(offset === 420 ? t("calendar.tzVn", { gmt }) : t("calendar.tzDiffVn", { gmt }));
    });
  }, [locale, t]);
  if (!label) return null;
  return <p className="px-5 pt-2 text-[11.5px] text-slate-500">{t("calendar.tzNote", { tz: label })}</p>;
}

export default function GoogleCalendarView({
  role,
  courses,
  isLoadingCourses = false,
  externalSearchQuery = "",
  focusEventId = null,
  onFocusHandled,
}: GoogleCalendarViewProps) {
  const { t, locale } = useI18n();

  const rangeLabels: Record<TimelineRange, string> = {
    "7": t("calendar.ranges.d7"),
    "30": t("calendar.ranges.d30"),
    "90": t("calendar.ranges.d90"),
    OVERDUE: t("calendar.ranges.overdue"),
  };

  const kindLabel = useCallback((k: EventKind) => t(`calendar.kinds.${k}`), [t]);

  const [courseFilter, setCourseFilter] = useState<string>("ALL");
  const [hiddenKinds, setHiddenKinds] = useState<Set<EventKind>>(() => new Set());
  const [reloadKey, setReloadKey] = useState(0);

  const matchesFilters = useCallback(
    (evt: CalendarEventDto, search: string) => {
      if (hiddenKinds.has(kindOf(evt))) return false;
      if (courseFilter !== "ALL") {
        if (evt.courseId !== courseFilter && evt.tagCourseId !== courseFilter) return false;
      }
      const q = search.trim().toLowerCase();
      if (q) {
        const hay = `${evt.title} ${evt.description ?? ""} ${evt.location ?? ""} ${evt.course?.name ?? ""} ${evt.course?.courseCode ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    },
    [courseFilter, hiddenKinds],
  );

  const [range, setRange] = useState<TimelineRange>("30");
  const [sort, setSort] = useState<TimelineSort>("DATE");
  const [timelineSearch, setTimelineSearch] = useState("");
  const [timelineEvents, setTimelineEvents] = useState<CalendarEventDto[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(true);
  const [timelineNow, setTimelineNow] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        const now = Date.now();
        if (active) {
          setTimelineLoading(true);
          setTimelineNow(now);
        }
        const startOfToday = new Date(now);
        startOfToday.setHours(0, 0, 0, 0);
        const from = range === "OVERDUE" ? new Date(now - 30 * DAY_MS) : startOfToday;
        const to = range === "OVERDUE" ? new Date(now) : new Date(now + Number(range) * DAY_MS);
        from.setSeconds(0, 0);
        to.setSeconds(0, 0);
        return fetchCalendarEvents({ from: from.toISOString(), to: to.toISOString() });
      })
      .then((data) => {
        if (active) setTimelineEvents(data);
      })
      .catch(() => {
        if (active) setTimelineEvents([]);
      })
      .finally(() => {
        if (active) setTimelineLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range, reloadKey]);

  const timelineItems = useMemo(() => {
    const search = timelineSearch || externalSearchQuery;
    return timelineEvents
      .filter((evt) => {
        if (!matchesFilters(evt, search)) return false;
        if (evt.itemType === "TASK" && evt.isCompleted) return false;
        const start = new Date(evt.startAt).getTime();
        if (range === "OVERDUE") {
          const isDeadline = evt.sourceType !== "MANUAL";
          if (isDeadline && (evt.sourceStatus === "CLOSED" || isDone(evt))) return false;
          return (isDeadline || evt.itemType === "TASK") && start < timelineNow;
        }
        if (evt.sourceType !== "MANUAL" && new Date(evt.endAt).getTime() > timelineNow + Number(range) * DAY_MS) return false;
        if (new Date(evt.endAt).getTime() >= timelineNow) return true;
        return isPendingWork(evt);
      })
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  }, [timelineEvents, timelineSearch, externalSearchQuery, matchesFilters, range, timelineNow]);

  const timelineGroups = useMemo(() => {
    void locale;
    const groups = new Map<string, { label: string; items: CalendarEventDto[] }>();
    for (const evt of timelineItems) {
      const key =
        sort === "DATE"
          ? toKey(new Date(evt.startAt))
          : evt.course?.id ?? evt.tagCourse?.id ?? "personal";
      const label =
        sort === "DATE"
          ? fmtDayLong(new Date(evt.startAt))
          : evt.course
            ? calendarCourseLabel(evt.course)
            : evt.tagCourse
              ? calendarCourseLabel(evt.tagCourse)
              : t("dashboard.personalTag");
      const g = groups.get(key) ?? { label, items: [] };
      g.items.push(evt);
      groups.set(key, g);
    }
    return [...groups.values()];
  }, [timelineItems, sort, locale, t]);

  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedKey, setSelectedKey] = useState(() => toKey(new Date()));
  const [todayKey] = useState(() => toKey(new Date()));
  const [monthEvents, setMonthEvents] = useState<CalendarEventDto[]>([]);
  const [monthLoading, setMonthLoading] = useState(true);
  const [monthError, setMonthError] = useState("");

  const cells = useMemo(() => buildMonthGrid(viewMonth.getFullYear(), viewMonth.getMonth()), [viewMonth]);

  useEffect(() => {
    let active = true;
    const first = cells[0].date;
    const last = new Date(cells[cells.length - 1].date);
    last.setHours(23, 59, 59, 999);
    Promise.resolve()
      .then(() => {
        if (active) {
          setMonthLoading(true);
          setMonthError("");
        }
        return fetchCalendarEvents({ from: first.toISOString(), to: last.toISOString() });
      })
      .then((data) => {
        if (active) setMonthEvents(data);
      })
      .catch((err) => {
        if (active) setMonthError(err instanceof Error && err.message ? err.message : t("calendar.loadMonthFailed"));
      })
      .finally(() => {
        if (active) setMonthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cells, reloadKey, t]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    const push = (key: string, occ: Occurrence) => map.set(key, [...(map.get(key) ?? []), occ]);
    for (const evt of monthEvents) {
      if (!matchesFilters(evt, externalSearchQuery)) continue;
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
  }, [monthEvents, matchesFilters, externalSearchQuery]);

  const selectedDate = useMemo(() => {
    const [y, m, d] = selectedKey.split("-").map(Number);
    return new Date(y, m - 1, d);
  }, [selectedKey]);
  const selectedEvents = eventsByDay.get(selectedKey) ?? [];

  const shiftMonth = (delta: number) => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  const goToday = () => {
    const d = new Date();
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelectedKey(toKey(d));
  };

  const [detailEvent, setDetailEvent] = useState<CalendarEventDto | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(null);
  const [draft, setDraft] = useState<CalendarDraftPayload | null>(null);

  const openDetail = (evt: CalendarEventDto) => setDetailEvent(evt);

  useEffect(() => {
    if (!focusEventId) return;
    let active = true;
    fetchCalendarEvent(focusEventId)
      .then((evt) => {
        if (!active) return;
        const d = new Date(evt.startAt);
        setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
        setSelectedKey(toKey(d));
        setDetailEvent(evt);
      })
      .catch(() => {
        if (active) toast.info(t("calendar.eventUnavailableTitle"), t("calendar.eventUnavailableMsg"));
      })
      .finally(() => {
        if (active) onFocusHandled?.();
      });
    return () => {
      active = false;
    };
  }, [focusEventId, onFocusHandled, t]);

  const openCreate = (date?: Date) => {
    const d = date ?? selectedDate;
    const dateStr = toKey(d);
    setEditingEvent(null);
    setDraft({
      startDate: dateStr,
      endDate: dateStr,
      startTime: "08:00",
      endTime: "09:00",
      ...(courseFilter !== "ALL"
        ? role === "TEACHER"
          ? { scope: "COURSE" as const, courseId: courseFilter }
          : { tagCourseId: courseFilter }
        : {}),
    });
    setFormOpen(true);
  };

  const refresh = () => setReloadKey((k) => k + 1);

  const toggleTask = async (evt: CalendarEventDto) => {
    if (!evt.canEdit || evt.itemType !== "TASK") return;
    const next = !evt.isCompleted;
    const patch = (list: CalendarEventDto[]) => list.map((e) => (e.id === evt.id ? { ...e, isCompleted: next } : e));
    setTimelineEvents(patch);
    setMonthEvents(patch);
    try {
      await updateCalendarEvent(evt.id, { isCompleted: next });
    } catch {
      refresh();
    }
  };

  const activityHref = useCallback(
    (evt: CalendarEventDto): string | null => {
      if (!evt.courseId || !evt.sourceId) return null;
      const base = role === "TEACHER" ? "/teacher/content/courses" : "/student/content/courses";
      if (evt.sourceType === "ASSIGNMENT_DEADLINE") return `${base}/${evt.courseId}/assignments/${evt.sourceId}`;
      if (evt.sourceType === "QUIZ_DEADLINE") return `${base}/${evt.courseId}/quizzes/${evt.sourceId}`;
      return null;
    },
    [role],
  );

  const goHref = (evt: CalendarEventDto): string | null => {
    const deadline = activityHref(evt);
    if (deadline) return deadline;
    const linked = evt.linkedActivity;
    if (!linked || !evt.courseId) return null;
    const base = role === "TEACHER" ? "/teacher/content/courses" : "/student/content/courses";
    const seg = linked.type === "LESSON" ? "lessons" : linked.type === "ASSIGNMENT" ? "assignments" : "quizzes";
    return `${base}/${evt.courseId}/${seg}/${linked.id}`;
  };
  const goLabel = (evt: CalendarEventDto): string =>
    evt.sourceType !== "MANUAL"
      ? deadlineActionLabel(evt, role)
      : evt.linkedActivity?.type === "LESSON"
        ? t("calendar.actionOpenLesson")
        : t("calendar.actionGo");

  const toggleKind = (kind: EventKind) =>
    setHiddenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  const prevMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
  const nextMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);

  const selectCls =
    "h-10 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100";

  return (
    <div className="space-y-5 text-slate-800">
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="mr-auto flex items-center gap-2 text-[17px] font-bold">
            <Clock className="h-5 w-5 text-brand" />
            {t("calendar.timelineTitle")}
          </h2>
          <select value={range} onChange={(e) => setRange(e.target.value as TimelineRange)} className={selectCls} aria-label={t("calendar.rangeAria")}>
            {(["7", "30", "90", "OVERDUE"] as TimelineRange[]).map((r) => (
              <option key={r} value={r}>
                {rangeLabels[r]}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as TimelineSort)} className={selectCls} aria-label={t("calendar.sortAria")}>
            <option value="DATE">{t("calendar.sortByDate")}</option>
            <option value="COURSE">{t("calendar.sortByCourse")}</option>
          </select>
          <span className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={timelineSearch}
              onChange={(e) => setTimelineSearch(e.target.value)}
              placeholder={t("calendar.activitySearchPlaceholder")}
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100"
            />
          </span>
        </div>

        <div className="max-h-[360px] overflow-y-auto px-5 py-3">
          {timelineLoading ? (
            <p className="flex items-center justify-center gap-2 py-8 text-[13px] text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-brand" /> {t("common.loading")}
            </p>
          ) : timelineGroups.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-400">
                <ListChecks className="h-6 w-6" />
              </span>
              <p className="mt-2 text-[13.5px] font-semibold text-slate-600">
                {range === "OVERDUE" ? t("calendar.emptyOverdue") : t("calendar.emptyUpcoming")}
              </p>
            </div>
          ) : (
            timelineGroups.map((g) => (
              <div key={g.label} className="py-2">
                <h3 className="mb-1.5 text-[12.5px] font-bold text-slate-500">{g.label}</h3>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {g.items.map((evt) => {
                    const kind = kindOf(evt);
                    const style = KIND_STYLE[kind];
                    const Icon = style.icon;
                    const href = goHref(evt);
                    const start = new Date(evt.startAt);
                    const status = doneLabel(evt);
                    const overdue = start.getTime() < timelineNow && isPendingWork(evt);
                    return (
                      <li key={evt.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap">
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${style.chip}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <button
                          type="button"
                          onClick={() => openDetail(evt)}
                          className="min-w-0 flex-1 basis-[calc(100%-48px)] text-left sm:basis-auto"
                        >
                          <span className="block truncate text-[13.5px] font-semibold text-slate-800 hover:text-brand">{displayTitle(evt)}</span>
                          <span className="block truncate text-[12px] text-slate-500">
                            {kind === "ASSIGNMENT"
                              ? t("calendar.assignmentDueLabel")
                              : kind === "QUIZ"
                                ? t("calendar.quizDueLabel")
                                : kindLabel(kind)}
                            {evt.course ? ` · ${evt.course.courseCode ?? evt.course.name}` : evt.tagCourse ? ` · ${evt.tagCourse.courseCode ?? evt.tagCourse.name}` : ""}
                            {sort === "COURSE" ? ` · ${pad(start.getDate())}/${pad(start.getMonth() + 1)}` : ""}
                          </span>
                        </button>
                        <div className="flex w-full items-center justify-end gap-3 pl-12 sm:w-auto sm:shrink-0 sm:pl-0">
                          {status && (
                            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">
                              {status}
                            </span>
                          )}
                          <span className={`shrink-0 text-[12.5px] tabular-nums ${overdue ? "font-semibold text-rose-600" : "text-slate-500"}`}>
                            {overdue ? t("calendar.overduePrefix") : ""}
                            {timeLabel(evt)}
                          </span>
                          {href ? (
                            <Link
                              href={href}
                              className="w-[104px] shrink-0 rounded-lg border border-brand px-3 py-1.5 text-center text-[12.5px] font-semibold text-brand transition hover:bg-blue-50"
                            >
                              {goLabel(evt)}
                            </Link>
                          ) : evt.itemType === "TASK" && evt.canEdit ? (
                            <button
                              type="button"
                              onClick={() => void toggleTask(evt)}
                              className="w-[104px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-2 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                              {t("calendar.markDoneBtn")}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openDetail(evt)}
                              className="w-[104px] shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                              {t("calendar.detailBtn")}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="mr-auto flex w-full items-center gap-2 text-[17px] font-bold sm:w-auto">
            <CalendarDays className="h-5 w-5 text-brand" />
            {t("calendar.calendarTitle")}
          </h2>
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            disabled={isLoadingCourses}
            className={`${selectCls} min-w-0 flex-1 sm:max-w-[280px] sm:flex-none`}
            aria-label={t("calendar.courseFilterAria")}
          >
            <option value="ALL">{t("calendar.allCourses")}</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {calendarCourseLabel(c)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => openCreate()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" />
            {t("calendar.newEventBtn")}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label={t("calendar.prevMonthAria")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <ChevronLeft className="h-4 w-4" />{" "}
            <span className="hidden sm:inline">{t("calendar.monthShort", { month: prevMonth.getMonth() + 1 })}</span>
          </button>
          <div className="flex items-center gap-3">
            <h3 className="whitespace-nowrap text-[16px] font-bold tabular-nums sm:text-[18px]">
              {t("calendar.monthYearHeading", { month: viewMonth.getMonth() + 1, year: viewMonth.getFullYear() })}
            </h3>
            <button
              type="button"
              onClick={goToday}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              {t("common.today")}
            </button>
            {monthLoading && <Loader2 className="h-4 w-4 animate-spin text-brand" />}
          </div>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label={t("calendar.nextMonthAria")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <span className="hidden sm:inline">{t("calendar.monthShort", { month: nextMonth.getMonth() + 1 })}</span>{" "}
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <TimeZoneNote />

        <div className="flex flex-wrap items-center gap-2 px-5 pt-3">
          {KIND_ORDER.map((kind) => {
            const hidden = hiddenKinds.has(kind);
            return (
              <button
                key={kind}
                type="button"
                onClick={() => toggleKind(kind)}
                aria-pressed={!hidden}
                title={hidden ? t("calendar.clickToShow") : t("calendar.clickToHide")}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition ${
                  hidden ? "border-slate-200 bg-white text-slate-400 line-through" : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${hidden ? "bg-slate-300" : KIND_STYLE[kind].dot}`} />
                {kindLabel(kind)}
              </button>
            );
          })}
        </div>

        {monthError && (
          <p className="mx-5 mt-3 flex items-center justify-between rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-700">
            {monthError}
            <button type="button" onClick={refresh} className="font-semibold underline">
              {t("common.retry")}
            </button>
          </p>
        )}

        <div className="px-5 pb-2 pt-3">
          <div className="overflow-x-auto">
            <div className="overflow-hidden rounded-xl border border-slate-200 sm:min-w-[700px]">
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-500">
                {WEEKDAY_HEAD_KEYS.map((key) => (
                  <div key={key} className="px-1 py-2 text-center sm:px-2.5 sm:text-left">
                    {t(key)}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((cell, idx) => {
                  const dayEvents = eventsByDay.get(cell.key) ?? [];
                  const visible = dayEvents.slice(0, 3);
                  const more = dayEvents.length - visible.length;
                  const isToday = cell.key === todayKey;
                  const isSelected = cell.key === selectedKey;
                  return (
                    <div
                      key={cell.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedKey(cell.key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setSelectedKey(cell.key);
                      }}
                      className={`group relative min-h-[56px] cursor-pointer border-slate-200 p-1 text-left transition sm:min-h-[108px] sm:p-1.5 ${
                        idx % 7 !== 6 ? "border-r" : ""
                      } ${idx < cells.length - 7 ? "border-b" : ""} ${
                        isSelected
                          ? "bg-blue-50/60 ring-2 ring-inset ring-brand/40"
                          : cell.inMonth
                            ? "bg-white hover:bg-slate-50"
                            : "bg-slate-50/60 hover:bg-slate-50"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-center sm:justify-between">
                        <span
                          className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12.5px] font-semibold tabular-nums ${
                            isToday ? "bg-brand text-white" : cell.inMonth ? "text-slate-700" : "text-slate-400"
                          }`}
                        >
                          {cell.date.getDate()}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedKey(cell.key);
                            openCreate(cell.date);
                          }}
                          aria-label={t("calendar.addOnDayAria")}
                          className="hidden h-6 w-6 place-items-center rounded-md text-slate-400 opacity-0 transition hover:bg-slate-200 hover:text-slate-700 group-hover:opacity-100 focus-visible:opacity-100 sm:grid"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap justify-center gap-0.5 sm:hidden">
                        {dayEvents.slice(0, 4).map(({ evt, part }) => (
                          <span key={`${evt.id}-${part}`} className={`h-1.5 w-1.5 rounded-full ${KIND_STYLE[kindOf(evt)].dot}`} />
                        ))}
                      </div>
                      <div className="hidden space-y-1 sm:block">
                        {visible.map((occ) => {
                          const { evt, part } = occ;
                          const style = KIND_STYLE[kindOf(evt)];
                          return (
                            <button
                              key={`${evt.id}-${part}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDetail(evt);
                              }}
                              title={`${occurrenceTimeLabel(occ)} · ${evt.title}`}
                              className={`flex w-full items-center gap-x-1.5 rounded-md px-1.5 py-[3px] text-left text-[11.5px] font-medium transition ${style.chip} ${
                                part !== "single" ? "flex-wrap xl:flex-nowrap" : ""
                              } ${evt.isCompleted ? "line-through opacity-60" : ""}`}
                            >
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />
                              {part !== "single" && (
                                <span className="shrink-0 rounded bg-white/90 px-1 text-[10px] font-bold leading-4">
                                  {part === "start"
                                    ? t("calendar.occStartBadge")
                                    : part === "middle"
                                      ? t("calendar.occMiddleBadge")
                                      : t("calendar.occEndBadge")}
                                </span>
                              )}
                              {part === "single" && <span className="shrink-0 tabular-nums opacity-80">{fmtTime(occurrenceDate(occ))}</span>}
                              <span className={`truncate ${part !== "single" ? "basis-full pl-3 xl:basis-auto xl:pl-0" : ""}`}>{displayTitle(evt)}</span>
                            </button>
                          );
                        })}
                        {more > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedKey(cell.key);
                              document.getElementById("calendar-day-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                            className="block rounded px-1.5 text-left text-[11.5px] font-semibold text-brand hover:underline"
                          >
                            {t("calendar.moreItemsCount", { count: more })}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div id="calendar-day-list" className="scroll-mt-24 px-5 pb-5 pt-3">
          <div className="rounded-xl border border-slate-200">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <h4 className="text-[14px] font-bold">
                {fmtDayLong(selectedDate)}
                <span className="ml-2 text-[12.5px] font-medium text-slate-400">
                  {t("calendar.dayItemsCount", { count: selectedEvents.length })}
                </span>
              </h4>
              <button
                type="button"
                onClick={() => openCreate(selectedDate)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-blue-50"
              >
                <Plus className="h-3.5 w-3.5" /> {t("calendar.addBtn")}
                <span className="hidden sm:inline">{t("calendar.addOnDaySuffix")}</span>
              </button>
            </div>
            {selectedEvents.length === 0 ? (
              <p className="px-4 py-5 text-center text-[13px] text-slate-400">{t("calendar.noEventsOnDay")}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {selectedEvents.map((occ) => {
                  const { evt, part } = occ;
                  const kind = kindOf(evt);
                  const style = KIND_STYLE[kind];
                  const href = goHref(evt);
                  const status = doneLabel(evt);
                  return (
                    <li key={`${evt.id}-${part}`} className="flex items-center gap-3 px-4 py-2.5">
                      {kind === "TASK" && evt.canEdit ? (
                        <button
                          type="button"
                          onClick={() => void toggleTask(evt)}
                          title={evt.isCompleted ? t("calendar.markUndoneTitle") : t("calendar.markDoneTitle")}
                          className="shrink-0 text-amber-600 transition hover:text-amber-700"
                        >
                          {evt.isCompleted ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
                        </button>
                      ) : (
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} />
                      )}
                      <span
                        className={`w-[104px] shrink-0 text-[12.5px] tabular-nums ${part === "single" ? "text-slate-500" : "font-semibold text-slate-700"}`}
                      >
                        {occurrenceTimeLabel(occ)}
                      </span>
                      <button type="button" onClick={() => openDetail(evt)} className="min-w-0 flex-1 text-left">
                        <span className={`block truncate text-[13.5px] font-semibold hover:text-brand ${evt.isCompleted ? "text-slate-400 line-through" : "text-slate-800"}`}>
                          {displayTitle(evt)}
                        </span>
                        <span className="flex items-center gap-2 truncate text-[12px] text-slate-500">
                          {kindLabel(kind)}
                          {evt.course && <span>· {evt.course.courseCode ?? evt.course.name}</span>}
                          {!evt.course && evt.tagCourse && <span>· {evt.tagCourse.courseCode ?? evt.tagCourse.name}</span>}
                          {evt.location && (
                            <span className="inline-flex items-center gap-0.5 truncate">
                              · <MapPin className="h-3 w-3" /> {evt.location}
                            </span>
                          )}
                          {part === "start" && <span>· {t("calendar.endsOnPrefix", { date: fmtDayLong(eventSpan(evt).end) })}</span>}
                          {part === "end" && <span>· {t("calendar.startsOnPrefix", { date: fmtDayLong(eventSpan(evt).start) })}</span>}
                          {part === "middle" && <span>· {t("calendar.untilPrefix", { date: fmtDayLong(eventSpan(evt).end) })}</span>}
                        </span>
                      </button>
                      {status && (
                        <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">
                          {status}
                        </span>
                      )}
                      {href && (
                        <Link
                          href={href}
                          className="shrink-0 rounded-lg border border-brand px-3 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-blue-50"
                        >
                          {goLabel(evt)}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <CalendarEventDetailModal
        event={detailEvent}
        isOpen={detailEvent !== null}
        onClose={() => setDetailEvent(null)}
        onEdit={(evt) => {
          if (!evt.canEdit || evt.sourceType !== "MANUAL") return;
          setDetailEvent(null);
          setEditingEvent(evt);
          setDraft(null);
          setFormOpen(true);
        }}
        onDeleted={() => {
          setDetailEvent(null);
          refresh();
        }}
        onTaskToggled={(updated) => {
          setDetailEvent(updated);
          refresh();
        }}
        activityHref={activityHref}
        courseHref={(id) => `${role === "TEACHER" ? "/teacher" : "/student"}/content/courses/${id}`}
        openedAt={timelineNow}
        role={role}
      />

      {formOpen && (
        <CalendarEventModal
          key={editingEvent ? `edit-${editingEvent.id}` : "new"}
          isOpen={formOpen}
          onClose={() => {
            setFormOpen(false);
            setEditingEvent(null);
            setDraft(null);
          }}
          role={role}
          courses={courses}
          initialEvent={editingEvent}
          initialDraft={draft}
          onSuccess={(saved) => {
            setFormOpen(false);
            setEditingEvent(null);
            setDraft(null);
            const d = new Date(saved.startAt);
            setSelectedKey(toKey(d));
            setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
            refresh();
          }}
        />
      )}
    </div>
  );
}
