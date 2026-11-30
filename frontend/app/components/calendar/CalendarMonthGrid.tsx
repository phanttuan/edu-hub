"use client";

import { Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  displayTitle,
  fmtDayLong,
  fmtTime,
  KIND_STYLE,
  kindOf,
  occurrenceDate,
  occurrenceTimeLabel,
  WEEKDAY_HEAD_KEYS,
  type MonthCell,
  type Occurrence,
} from "./calendar-model";
import type { CalendarItemActions } from "./CalendarDayList";

/** Lưới tháng: mỗi ô là một ngày (chọn ngày, thêm sự kiện, mở nhanh tối đa 3 mục) */
export default function CalendarMonthGrid({
  cells,
  eventsByDay,
  todayKey,
  selectedKey,
  onSelect,
  onCreate,
  actions,
}: {
  cells: MonthCell[];
  eventsByDay: Map<string, Occurrence[]>;
  todayKey: string;
  selectedKey: string;
  onSelect: (key: string) => void;
  onCreate: (date: Date) => void;
  actions: CalendarItemActions;
}) {
  const { t } = useI18n();
  return (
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
                // Cả ô bấm được bằng chuột cho tiện; bàn phím / trình đọc màn hình dùng nút số ngày bên trong
                // (không lồng nút trong role="button" — NC-C8)
                <div
                  key={cell.key}
                  role="presentation"
                  onClick={() => onSelect(cell.key)}
                  className={`group relative min-h-[56px] cursor-pointer border-slate-200 p-1 text-left transition sm:min-h-[108px] sm:p-1.5 ${
                    idx % 7 !== 6 ? "border-r" : ""
                  } ${idx < cells.length - 7 ? "border-b" : ""} ${
                    isSelected
                      ? "bg-brand-soft/60 ring-2 ring-inset ring-brand/40"
                      : cell.inMonth
                        ? "bg-white hover:bg-slate-50"
                        : "bg-slate-50/60 hover:bg-slate-50"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-center sm:justify-between">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(cell.key);
                      }}
                      aria-pressed={isSelected}
                      aria-current={isToday ? "date" : undefined}
                      aria-label={`${fmtDayLong(cell.date)} · ${t("calendar.dayItemsCount", { count: dayEvents.length })}`}
                      className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12.5px] font-semibold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                        isToday ? "bg-brand text-white" : cell.inMonth ? "text-slate-700" : "text-slate-500"
                      }`}
                    >
                      {cell.date.getDate()}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(cell.key);
                        onCreate(cell.date);
                      }}
                      aria-label={t("calendar.addOnDayAria")}
                      className="hidden h-6 w-6 place-items-center rounded-md text-slate-400 opacity-0 transition hover:bg-slate-200 hover:text-slate-700 group-hover:opacity-100 focus-visible:opacity-100 sm:grid"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                  <div className="flex flex-wrap justify-center gap-0.5 sm:hidden" aria-hidden>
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
                            actions.openDetail(evt);
                          }}
                          title={`${occurrenceTimeLabel(occ)} · ${evt.title}`}
                          className={`flex w-full items-center gap-x-1.5 rounded-md px-1.5 py-[3px] text-left text-[11.5px] font-medium transition ${
                            evt.isCompleted ? "bg-slate-100 text-slate-600 line-through hover:bg-slate-200" : style.chip
                          } ${
                            part !== "single" ? "flex-wrap xl:flex-nowrap" : ""
                          }`}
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
                          {part === "single" && (
                            <span className="shrink-0 tabular-nums opacity-80">{fmtTime(occurrenceDate(occ))}</span>
                          )}
                          <span className={`truncate ${part !== "single" ? "basis-full pl-3 xl:basis-auto xl:pl-0" : ""}`}>
                            {displayTitle(evt)}
                          </span>
                        </button>
                      );
                    })}
                    {more > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(cell.key);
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
  );
}
