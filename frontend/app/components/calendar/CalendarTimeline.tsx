"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Clock, ListChecks, Loader2, Search } from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { useI18n } from "@/lib/i18n";
import { calendarCourseLabel, pad, toKey } from "./calendar-helpers";
import {
  displayTitle,
  doneLabel,
  fmtDayLong,
  inTimeline,
  isPendingWork,
  KIND_STYLE,
  kindOf,
  timeLabel,
  type TimelineRange,
  type TimelineSort,
} from "./calendar-model";
import type { CalendarItemActions } from "./CalendarDayList";

export const calendarSelectCls =
  "h-10 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand-soft";

/** Dòng thời gian "Sắp tới / Quá hạn" phía trên lịch tháng */
export default function CalendarTimeline({
  range,
  onRangeChange,
  sort,
  onSortChange,
  search,
  onSearchChange,
  externalSearchQuery,
  events,
  loading,
  now,
  matchesFilters,
  actions,
}: {
  range: TimelineRange;
  onRangeChange: (range: TimelineRange) => void;
  sort: TimelineSort;
  onSortChange: (sort: TimelineSort) => void;
  search: string;
  onSearchChange: (value: string) => void;
  externalSearchQuery: string;
  events: CalendarEventDto[];
  loading: boolean;
  now: number;
  matchesFilters: (evt: CalendarEventDto, search: string) => boolean;
  actions: CalendarItemActions;
}) {
  const { t, locale } = useI18n();
  const rangeLabels: Record<TimelineRange, string> = {
    "7": t("calendar.ranges.d7"),
    "30": t("calendar.ranges.d30"),
    "90": t("calendar.ranges.d90"),
    OVERDUE: t("calendar.ranges.overdue"),
  };

  const items = useMemo(() => {
    const q = search || externalSearchQuery;
    return events
      .filter((evt) => matchesFilters(evt, q) && inTimeline(evt, range, now))
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  }, [events, search, externalSearchQuery, matchesFilters, range, now]);

  const groups = useMemo(() => {
    void locale;
    const map = new Map<string, { label: string; items: CalendarEventDto[] }>();
    for (const evt of items) {
      const key = sort === "DATE" ? toKey(new Date(evt.startAt)) : (evt.course?.id ?? evt.tagCourse?.id ?? "personal");
      const label =
        sort === "DATE"
          ? fmtDayLong(new Date(evt.startAt))
          : evt.course
            ? calendarCourseLabel(evt.course)
            : evt.tagCourse
              ? calendarCourseLabel(evt.tagCourse)
              : t("dashboard.personalTag");
      const g = map.get(key) ?? { label, items: [] };
      g.items.push(evt);
      map.set(key, g);
    }
    return [...map.values()];
  }, [items, sort, locale, t]);

  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
        <h2 className="flex w-full items-center gap-2 text-[17px] font-bold sm:mr-auto sm:w-auto">
          <Clock className="h-5 w-5 text-brand" aria-hidden />
          {t("calendar.timelineTitle")}
        </h2>
        {/* Điện thoại: hai ô chọn chia đôi một hàng thay vì một ô lẻ loi nửa hàng */}
        <div className="flex w-full gap-2 sm:w-auto sm:gap-3">
          <select
            value={range}
            onChange={(e) => onRangeChange(e.target.value as TimelineRange)}
            className={`${calendarSelectCls} min-w-0 flex-1 sm:flex-none`}
            aria-label={t("calendar.rangeAria")}
          >
            {(["7", "30", "90", "OVERDUE"] as TimelineRange[]).map((r) => (
              <option key={r} value={r}>
                {rangeLabels[r]}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as TimelineSort)}
            className={`${calendarSelectCls} min-w-0 flex-1 sm:flex-none`}
            aria-label={t("calendar.sortAria")}
          >
            <option value="DATE">{t("calendar.sortByDate")}</option>
            <option value="COURSE">{t("calendar.sortByCourse")}</option>
          </select>
        </div>
        <span className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("calendar.activitySearchPlaceholder")}
            aria-label={t("calendar.activitySearchPlaceholder")}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none transition focus:border-brand focus:ring-2 focus:ring-brand-soft"
          />
        </span>
      </div>

      <div className="max-h-[360px] overflow-y-auto px-5 py-3">
        {loading ? (
          <p className="flex items-center justify-center gap-2 py-8 text-[13px] text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-brand" aria-hidden /> {t("common.loading")}
          </p>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center py-8 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-400">
              <ListChecks className="h-6 w-6" aria-hidden />
            </span>
            <p className="mt-2 text-[13.5px] font-semibold text-slate-600">
              {range === "OVERDUE" ? t("calendar.emptyOverdue") : t("calendar.emptyUpcoming")}
            </p>
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.label} className="py-2">
              <h3 className="mb-1.5 text-[12.5px] font-bold text-slate-500">{g.label}</h3>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                {g.items.map((evt) => {
                  const kind = kindOf(evt);
                  const style = KIND_STYLE[kind];
                  const Icon = style.icon;
                  const href = actions.goHref(evt);
                  const start = new Date(evt.startAt);
                  const status = doneLabel(evt);
                  const overdue = start.getTime() < now && isPendingWork(evt);
                  return (
                    <li key={evt.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap">
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${style.chip}`}>
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      <button
                        type="button"
                        onClick={() => actions.openDetail(evt)}
                        className="min-w-0 flex-1 basis-[calc(100%-48px)] text-left sm:basis-auto"
                      >
                        <span className="block truncate text-[13.5px] font-semibold text-slate-800 hover:text-brand">
                          {displayTitle(evt)}
                        </span>
                        <span className="block truncate text-[12px] text-slate-500">
                          {kind === "ASSIGNMENT"
                            ? t("calendar.assignmentDueLabel")
                            : kind === "QUIZ"
                              ? t("calendar.quizDueLabel")
                              : actions.kindLabel(kind)}
                          {evt.course
                            ? ` · ${evt.course.courseCode ?? evt.course.name}`
                            : evt.tagCourse
                              ? ` · ${evt.tagCourse.courseCode ?? evt.tagCourse.name}`
                              : ""}
                          {sort === "COURSE" ? ` · ${pad(start.getDate())}/${pad(start.getMonth() + 1)}` : ""}
                        </span>
                      </button>
                      <div className="flex w-full items-center justify-end gap-3 pl-12 sm:w-auto sm:shrink-0 sm:pl-0">
                        {status && (
                          <span className="shrink-0 rounded-full border border-emerald-200 bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">
                            {status}
                          </span>
                        )}
                        <span
                          className={`shrink-0 text-[12.5px] tabular-nums ${overdue ? "font-semibold text-rose-600" : "text-slate-500"}`}
                        >
                          {overdue ? t("calendar.overduePrefix") : ""}
                          {timeLabel(evt)}
                        </span>
                        {href ? (
                          <Link
                            href={href}
                            className="w-[104px] shrink-0 rounded-lg border border-brand px-3 py-1.5 text-center text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft"
                          >
                            {actions.goLabel(evt)}
                          </Link>
                        ) : evt.itemType === "TASK" && evt.canEdit ? (
                          <button
                            type="button"
                            onClick={() => actions.toggleTask(evt)}
                            className="w-[104px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-2 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
                          >
                            {t("calendar.markDoneBtn")}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => actions.openDetail(evt)}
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
  );
}
