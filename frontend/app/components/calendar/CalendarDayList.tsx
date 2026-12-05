"use client";

import Link from "next/link";
import { CheckCircle2, Circle, MapPin, Plus } from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { useI18n } from "@/lib/i18n";
import { eventSpan } from "./calendar-helpers";
import {
  displayTitle,
  doneLabel,
  fmtDayLong,
  KIND_STYLE,
  kindOf,
  occurrenceTimeLabel,
  type EventKind,
  type Occurrence,
} from "./calendar-model";

/** Thao tác trên một mục lịch — dùng chung cho dòng thời gian, lưới tháng và danh sách trong ngày */
export interface CalendarItemActions {
  openDetail: (evt: CalendarEventDto) => void;
  toggleTask: (evt: CalendarEventDto) => void;
  goHref: (evt: CalendarEventDto) => string | null;
  goLabel: (evt: CalendarEventDto) => string;
  kindLabel: (kind: EventKind) => string;
}

/** Danh sách mục của ngày đang chọn, dưới lưới tháng */
export default function CalendarDayList({
  date,
  occurrences,
  onCreate,
  actions,
}: {
  date: Date;
  occurrences: Occurrence[];
  onCreate: (date: Date) => void;
  actions: CalendarItemActions;
}) {
  const { t } = useI18n();
  return (
    <div id="calendar-day-list" className="scroll-mt-24 px-5 pb-5 pt-3">
      <div className="rounded-xl border border-slate-200">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <h4 className="text-[14px] font-bold">
            {fmtDayLong(date)}
            <span className="ml-2 text-[12.5px] font-medium text-slate-500">
              {t("calendar.dayItemsCount", { count: occurrences.length })}
            </span>
          </h4>
          <button
            type="button"
            onClick={() => onCreate(date)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> {t("calendar.addBtn")}
            <span className="hidden sm:inline">{t("calendar.addOnDaySuffix")}</span>
          </button>
        </div>
        {occurrences.length === 0 ? (
          <p className="px-4 py-5 text-center text-[13px] text-slate-500">{t("calendar.noEventsOnDay")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {occurrences.map((occ) => {
              const { evt, part } = occ;
              const kind = kindOf(evt);
              const style = KIND_STYLE[kind];
              const href = actions.goHref(evt);
              const status = doneLabel(evt);
              return (
                <li key={`${evt.id}-${part}`} className="flex items-center gap-3 px-4 py-2.5">
                  {kind === "TASK" && evt.canEdit ? (
                    <button
                      type="button"
                      onClick={() => actions.toggleTask(evt)}
                      title={evt.isCompleted ? t("calendar.markUndoneTitle") : t("calendar.markDoneTitle")}
                      aria-label={evt.isCompleted ? t("calendar.markUndoneTitle") : t("calendar.markDoneTitle")}
                      aria-pressed={evt.isCompleted}
                      className="shrink-0 text-amber-600 transition hover:text-amber-700"
                    >
                      {evt.isCompleted ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
                    </button>
                  ) : (
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} />
                  )}
                  <span
                    className={`hidden w-[104px] shrink-0 text-[12.5px] tabular-nums sm:block ${part === "single" ? "text-slate-500" : "font-semibold text-slate-700"}`}
                  >
                    {occurrenceTimeLabel(occ)}
                  </span>
                  <button type="button" onClick={() => actions.openDetail(evt)} className="min-w-0 flex-1 text-left">
                    {/* Điện thoại: giờ lên dòng đầu để tiêu đề có đủ chỗ, không bị cột giờ 104px chèn ép */}
                    <span
                      className={`block text-[12px] tabular-nums sm:hidden ${part === "single" ? "text-slate-500" : "font-semibold text-slate-700"}`}
                    >
                      {occurrenceTimeLabel(occ)}
                    </span>
                    <span
                      className={`block truncate text-[13.5px] font-semibold hover:text-brand ${evt.isCompleted ? "text-slate-500 line-through" : "text-slate-800"}`}
                    >
                      {displayTitle(evt)}
                    </span>
                    <span className="flex items-center gap-1 truncate text-[12px] text-slate-500">
                      {actions.kindLabel(kind)}
                      {evt.course && <span>· {evt.course.courseCode ?? evt.course.name}</span>}
                      {!evt.course && evt.tagCourse && <span>· {evt.tagCourse.courseCode ?? evt.tagCourse.name}</span>}
                      {evt.location && (
                        <span className="inline-flex items-center gap-0.5 truncate">
                          · <MapPin className="h-3 w-3" aria-hidden /> {evt.location}
                        </span>
                      )}
                      {part === "start" && <span>· {t("calendar.endsOnPrefix", { date: fmtDayLong(eventSpan(evt).end) })}</span>}
                      {part === "end" && <span>· {t("calendar.startsOnPrefix", { date: fmtDayLong(eventSpan(evt).start) })}</span>}
                      {part === "middle" && <span>· {t("calendar.untilPrefix", { date: fmtDayLong(eventSpan(evt).end) })}</span>}
                    </span>
                  </button>
                  {status && (
                    <span className="shrink-0 rounded-full border border-emerald-200 bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">
                      {status}
                    </span>
                  )}
                  {href && (
                    <Link
                      href={href}
                      className="shrink-0 rounded-lg border border-brand px-3 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft"
                    >
                      {actions.goLabel(evt)}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
