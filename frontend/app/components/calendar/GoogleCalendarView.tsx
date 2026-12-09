"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, Plus } from "lucide-react";
import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";
import { fetchCalendarEvent } from "@/lib/api/calendar-api";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";
import CalendarEventModal, { type CalendarDraftPayload } from "./CalendarEventModal";
import CalendarEventDetailModal from "./CalendarEventDetailModal";
import CalendarTimeline, { calendarSelectCls } from "./CalendarTimeline";
import CalendarMonthGrid from "./CalendarMonthGrid";
import CalendarDayList, { type CalendarItemActions } from "./CalendarDayList";
import { calendarCourseLabel, deadlineActionLabel, pad, toKey } from "./calendar-helpers";
import {
  buildMonthGrid,
  groupByDay,
  KIND_ORDER,
  KIND_STYLE,
  kindOf,
  type EventKind,
  type TimelineSort,
} from "./calendar-model";
import { useCalendarData } from "./useCalendarData";

interface GoogleCalendarViewProps {
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
  isLoadingCourses?: boolean;
  externalSearchQuery?: string;
  focusEventId?: string | null;
  onFocusHandled?: () => void;
}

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

/**
 * Trang Lịch (giáo viên / học viên): dòng thời gian + lịch tháng + danh sách trong ngày.
 * NC-C3: phần hiển thị tách thành CalendarTimeline / CalendarMonthGrid / CalendarDayList, dữ liệu ở useCalendarData.
 */
export default function GoogleCalendarView({
  role,
  courses,
  isLoadingCourses = false,
  externalSearchQuery = "",
  focusEventId = null,
  onFocusHandled,
}: GoogleCalendarViewProps) {
  const { t } = useI18n();
  const kindLabel = useCallback((k: EventKind) => t(`calendar.kinds.${k}`), [t]);

  const [courseFilter, setCourseFilter] = useState<string>("ALL");
  const [hiddenKinds, setHiddenKinds] = useState<Set<EventKind>>(() => new Set());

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

  const [sort, setSort] = useState<TimelineSort>("DATE");
  const [timelineSearch, setTimelineSearch] = useState("");

  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedKey, setSelectedKey] = useState(() => toKey(new Date()));
  const [todayKey] = useState(() => toKey(new Date()));
  const cells = useMemo(() => buildMonthGrid(viewMonth.getFullYear(), viewMonth.getMonth()), [viewMonth]);

  const data = useCalendarData(cells);
  const monthError = data.monthError
    ? data.monthError instanceof Error && data.monthError.message
      ? data.monthError.message
      : t("calendar.loadMonthFailed")
    : "";

  const eventsByDay = useMemo(
    () => groupByDay(data.monthEvents, (evt) => matchesFilters(evt, externalSearchQuery)),
    [data.monthEvents, matchesFilters, externalSearchQuery],
  );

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
    const dateStr = toKey(date ?? selectedDate);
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

  const actions: CalendarItemActions = {
    openDetail: setDetailEvent,
    toggleTask: data.toggleTask,
    kindLabel,
    goHref: (evt) => {
      const deadline = activityHref(evt);
      if (deadline) return deadline;
      const linked = evt.linkedActivity;
      if (!linked || !evt.courseId) return null;
      const base = role === "TEACHER" ? "/teacher/content/courses" : "/student/content/courses";
      const seg = linked.type === "LESSON" ? "lessons" : linked.type === "ASSIGNMENT" ? "assignments" : "quizzes";
      return `${base}/${evt.courseId}/${seg}/${linked.id}`;
    },
    goLabel: (evt) =>
      evt.sourceType !== "MANUAL"
        ? deadlineActionLabel(evt, role)
        : evt.linkedActivity?.type === "LESSON"
          ? t("calendar.actionOpenLesson")
          : t("calendar.actionGo"),
  };

  const toggleKind = (kind: EventKind) =>
    setHiddenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  const prevMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
  const nextMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);
  const closeForm = () => {
    setFormOpen(false);
    setEditingEvent(null);
    setDraft(null);
  };

  return (
    <div className="space-y-5 text-slate-800">
      <CalendarTimeline
        range={data.range}
        onRangeChange={data.setRange}
        sort={sort}
        onSortChange={setSort}
        search={timelineSearch}
        onSearchChange={setTimelineSearch}
        externalSearchQuery={externalSearchQuery}
        events={data.timelineEvents}
        loading={data.timelineLoading}
        now={data.timelineNow}
        matchesFilters={matchesFilters}
        actions={actions}
      />

      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="mr-auto flex w-full items-center gap-2 text-[17px] font-bold sm:w-auto">
            <CalendarDays className="h-5 w-5 text-brand" aria-hidden />
            {t("calendar.calendarTitle")}
          </h2>
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            disabled={isLoadingCourses}
            className={`${calendarSelectCls} min-w-0 flex-1 sm:max-w-[280px] sm:flex-none`}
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
            <Plus className="h-4 w-4" aria-hidden />
            {t("calendar.newEventBtn")}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label={t("calendar.prevMonthAria")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />{" "}
            <span className="hidden sm:inline">{t("calendar.monthShort", { month: prevMonth.getMonth() + 1 })}</span>
          </button>
          <div className="flex items-center gap-3">
            <h3 className="whitespace-nowrap text-[16px] font-bold tabular-nums sm:text-[18px]" aria-live="polite">
              {t("calendar.monthYearHeading", { month: viewMonth.getMonth() + 1, year: viewMonth.getFullYear() })}
            </h3>
            <button
              type="button"
              onClick={goToday}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              {t("common.today")}
            </button>
            {data.monthLoading && <Loader2 className="h-4 w-4 animate-spin text-brand" aria-label={t("common.loading")} />}
          </div>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label={t("calendar.nextMonthAria")}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            <span className="hidden sm:inline">{t("calendar.monthShort", { month: nextMonth.getMonth() + 1 })}</span>{" "}
            <ChevronRight className="h-4 w-4" aria-hidden />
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
                  hidden ? "border-slate-200 bg-white text-slate-500 line-through" : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${hidden ? "bg-slate-300" : KIND_STYLE[kind].dot}`} />
                {kindLabel(kind)}
              </button>
            );
          })}
        </div>

        {monthError && (
          <p role="alert" className="mx-5 mt-3 flex items-center justify-between rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger-hover">
            {monthError}
            <button type="button" onClick={data.refresh} className="font-semibold underline">
              {t("common.retry")}
            </button>
          </p>
        )}

        <CalendarMonthGrid
          cells={cells}
          eventsByDay={eventsByDay}
          todayKey={todayKey}
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          onCreate={openCreate}
          actions={actions}
        />

        <CalendarDayList date={selectedDate} occurrences={selectedEvents} onCreate={openCreate} actions={actions} />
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
          data.refresh();
        }}
        onTaskToggled={(updated) => {
          setDetailEvent(updated);
          data.refresh();
        }}
        activityHref={activityHref}
        courseHref={(id) => `${role === "TEACHER" ? "/teacher" : "/student"}/content/courses/${id}`}
        openedAt={data.timelineNow}
        role={role}
      />

      {formOpen && (
        <CalendarEventModal
          key={editingEvent ? `edit-${editingEvent.id}` : "new"}
          isOpen={formOpen}
          onClose={closeForm}
          role={role}
          courses={courses}
          initialEvent={editingEvent}
          initialDraft={draft}
          onSuccess={(saved) => {
            closeForm();
            const d = new Date(saved.startAt);
            setSelectedKey(toKey(d));
            setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
            data.refresh();
          }}
        />
      )}
    </div>
  );
}
