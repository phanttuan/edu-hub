"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Circle, Clock, MapPin } from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import {
  HOURS,
  ROW_HEIGHT,
  WD_EN,
  formatGmtHour,
  getDateFromY,
  getCourseColor,
  getTodayKey,
  getWeekDays,
  getYFromDate,
  pad,
  toKey,
} from "./calendar-helpers";
import type { PopoverAnchor } from "./QuickAddPopover";

interface DragSelection {
  dayDate: Date;
  dayIndex: number;
  startY: number;
  currentY: number;
  colRect: DOMRect | null;
}

interface EventDragState {
  event: CalendarEventDto;
  startClientX: number;
  startClientY: number;
  initialTop: number;
  initialDayIndex: number;
  currentTop: number;
  currentDayIndex: number;
  height: number;
  durationMs: number;
  hasMoved: boolean;
}

interface CalendarWeekViewProps {
  selectedDate: Date;
  events: CalendarEventDto[];
  onSelectEvent?: (event: CalendarEventDto) => void;
  onOpenQuickAdd: (start: Date, end: Date, anchor: PopoverAnchor) => void;
  onToggleTask: (event: CalendarEventDto) => void;
  onMoveEvent?: (eventId: string, newStart: Date, newEnd: Date) => void;
}

export default function CalendarWeekView({
  selectedDate,
  events,
  onSelectEvent,
  onOpenQuickAdd,
  onToggleTask,
  onMoveEvent,
}: CalendarWeekViewProps) {
  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);
  const todayKey = getTodayKey();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  // Current real-time indicator
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  // Scroll to 08:00 AM on initial mount
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 7.5 * ROW_HEIGHT;
    }
  }, []);

  // Drag selection state for creating new event
  const [dragSelection, setDragSelection] = useState<DragSelection | null>(null);

  // Drag state for moving / rescheduling an existing event
  const [draggedEvent, setDraggedEvent] = useState<EventDragState | null>(null);

  // Group events by day key (all-day vs timed)
  const eventsByDay = useMemo(() => {
    const map = new Map<
      string,
      { allDay: CalendarEventDto[]; timed: CalendarEventDto[] }
    >();

    weekDays.forEach((d) => {
      map.set(toKey(d), { allDay: [], timed: [] });
    });

    events.forEach((ev) => {
      const s = new Date(ev.startAt);
      const k = toKey(s);
      const dayGroup = map.get(k);
      if (dayGroup) {
        if (ev.withoutDuration) {
          dayGroup.allDay.push(ev);
        } else {
          dayGroup.timed.push(ev);
        }
      }
    });

    return map;
  }, [weekDays, events]);

  // Handle slot drag selection for creating a new event
  const handleColPointerDown = (e: React.PointerEvent, dayDate: Date, dayIndex: number) => {
    if ((e.target as HTMLElement).closest("[data-event-card]")) return;
    const colEl = e.currentTarget as HTMLElement;
    const rect = colEl.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;

    // Snap start to 15-minute slot (12.5px)
    const slotSnap = ROW_HEIGHT / 4;
    const startY = Math.max(0, Math.min(24 * ROW_HEIGHT - slotSnap, Math.floor(offsetY / slotSnap) * slotSnap));

    setDragSelection({
      dayDate,
      dayIndex,
      startY,
      currentY: startY + slotSnap * 2,
      colRect: rect,
    });
    colEl.setPointerCapture(e.pointerId);
  };

  const handleColPointerMove = (e: React.PointerEvent) => {
    if (!dragSelection || !dragSelection.colRect) return;
    const rawY = Math.max(0, Math.min(24 * ROW_HEIGHT, e.clientY - dragSelection.colRect.top));
    const slotSnap = ROW_HEIGHT / 4;
    const snappedY = Math.round(rawY / slotSnap) * slotSnap;

    if (snappedY !== dragSelection.currentY) {
      setDragSelection((prev) => (prev ? { ...prev, currentY: snappedY } : null));
    }
  };

  const handleColPointerUp = (e: React.PointerEvent) => {
    if (!dragSelection || !dragSelection.colRect) return;
    const { dayDate, startY, currentY, colRect } = dragSelection;

    const minY = Math.min(startY, currentY);
    const maxY = Math.max(startY, currentY);
    const slotSnap = ROW_HEIGHT / 4;
    const height = Math.max(slotSnap * 2, maxY - minY);

    const start = getDateFromY(minY, dayDate);
    const end = getDateFromY(minY + height, dayDate);

    const anchor: PopoverAnchor = {
      x: colRect.left,
      y: colRect.top + minY,
      width: colRect.width,
      height: Math.max(ROW_HEIGHT, height),
    };

    setDragSelection(null);
    onOpenQuickAdd(start, end, anchor);

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  // Dragging existing event to reschedule
  const handleEventPointerDown = (
    e: React.PointerEvent,
    ev: CalendarEventDto,
    top: number,
    height: number,
    dayIndex: number
  ) => {
    if (ev.canEdit === false) return;
    e.stopPropagation();
    const durationMs = Math.max(
      15 * 60000,
      new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()
    );

    setDraggedEvent({
      event: ev,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialTop: top,
      initialDayIndex: dayIndex,
      currentTop: top,
      currentDayIndex: dayIndex,
      height,
      durationMs,
      hasMoved: false,
    });
  };

  // Window pointermove & pointerup listeners for butter-smooth rescheduling
  useEffect(() => {
    if (!draggedEvent) return;

    const onPointerMove = (e: PointerEvent) => {
      if (!gridContainerRef.current) return;
      const dy = e.clientY - draggedEvent.startClientY;
      const dx = e.clientX - draggedEvent.startClientX;

      if (!draggedEvent.hasMoved && Math.hypot(dx, dy) < 6) {
        return;
      }

      const gridRect = gridContainerRef.current.getBoundingClientRect();
      const colWidth = gridRect.width / 7;
      const targetDayIndex = Math.max(
        0,
        Math.min(6, Math.floor((e.clientX - gridRect.left) / colWidth))
      );

      const slotSnap = ROW_HEIGHT / 4;
      const rawTop = draggedEvent.initialTop + dy;
      const snappedTop = Math.max(
        0,
        Math.min(24 * ROW_HEIGHT - draggedEvent.height, Math.round(rawTop / slotSnap) * slotSnap)
      );

      setDraggedEvent((prev) =>
        prev
          ? {
              ...prev,
              hasMoved: true,
              currentTop: snappedTop,
              currentDayIndex: targetDayIndex,
            }
          : null
      );
    };

    const onPointerUp = () => {
      const { event, hasMoved, currentTop, currentDayIndex, durationMs } = draggedEvent;
      setDraggedEvent(null);

      if (!hasMoved) return;

      const targetDate = weekDays[currentDayIndex];
      const newStart = getDateFromY(currentTop, targetDate);
      const newEnd = new Date(newStart.getTime() + durationMs);

      if (onMoveEvent) {
        onMoveEvent(event.id, newStart, newEnd);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [draggedEvent, weekDays, onMoveEvent]);

  const currentMinuteTop = (now.getHours() + now.getMinutes() / 60) * ROW_HEIGHT;

  return (
    <div className="flex h-full flex-col bg-white select-none">
      {/* Week Header Row */}
      <div className="flex border-b border-slate-200 pl-16 pr-4 bg-white sticky top-0 z-20">
        <div className="grid flex-1 grid-cols-7 text-center">
          {weekDays.map((d, idx) => {
            const isToday = toKey(d) === todayKey;
            return (
              <div
                key={idx}
                className="flex flex-col items-center py-2 border-r border-slate-100 last:border-r-0"
              >
                <span
                  className={`text-[11px] font-semibold tracking-wider ${
                    isToday ? "text-blue-600 font-bold" : "text-slate-400"
                  }`}
                >
                  {WD_EN[idx]}
                </span>
                <span
                  className={`mt-1 grid h-9 w-9 place-items-center rounded-full text-base font-bold transition ${
                    isToday
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {d.getDate()}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Top All-Day / Tasks Row */}
      <div className="flex border-b border-slate-200 bg-slate-50/40 pl-16 pr-4 py-1.5 min-h-[46px]">
        <div className="w-16 shrink-0 text-[10px] font-semibold text-slate-400 uppercase tracking-wider self-center">
          Cả ngày
        </div>
        <div className="grid flex-1 grid-cols-7 gap-1">
          {weekDays.map((d, idx) => {
            const dayEvents = eventsByDay.get(toKey(d))?.allDay || [];
            return (
              <div key={idx} className="flex flex-col gap-1 overflow-hidden px-1">
                {dayEvents.map((ev) => {
                  const colors = getCourseColor(ev.courseId || ev.tagCourseId);
                  const isTask = ev.itemType === "TASK";
                  return (
                    <div
                      key={ev.id}
                      className={`flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold truncate shadow-2xs border ${colors.border} ${colors.lightBg} ${colors.text}`}
                      title={ev.title}
                    >
                      {isTask && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleTask(ev);
                          }}
                          className="shrink-0 text-slate-400 hover:text-emerald-600 transition"
                        >
                          {ev.isCompleted ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Circle className="h-3.5 w-3.5 text-slate-400" />
                          )}
                        </button>
                      )}
                      <span className={`truncate ${ev.isCompleted ? "line-through text-slate-400" : ""}`}>
                        {ev.title}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Hourly Grid with Scroll */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 overflow-y-auto pl-2 pr-4"
        style={{ height: "calc(100vh - 220px)" }}
      >
        <div className="relative flex" style={{ height: `${24 * ROW_HEIGHT}px` }}>
          {/* Time Gutter */}
          <div className="w-14 shrink-0 select-none pr-2 text-right">
            <div className="h-4 text-[10px] font-bold text-slate-400">GMT+07</div>
            {HOURS.map((h) => (
              <div
                key={h}
                className="relative"
                style={{ height: `${ROW_HEIGHT}px` }}
              >
                {h > 0 && (
                  <span className="-top-2.5 absolute right-2 text-[11px] font-medium text-slate-400">
                    {formatGmtHour(h)}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* 7 Columns Container */}
          <div
            ref={gridContainerRef}
            className="grid flex-1 grid-cols-7 border-l border-slate-100 relative"
          >
            {/* Horizontal Grid lines */}
            {HOURS.map((h) => (
              <div
                key={h}
                className="pointer-events-none absolute inset-x-0 border-t border-slate-100"
                style={{ top: `${h * ROW_HEIGHT}px` }}
              />
            ))}

            {weekDays.map((day, dayIndex) => {
              const dayKey = toKey(day);
              const isToday = dayKey === todayKey;
              const dayTimedEvents = eventsByDay.get(dayKey)?.timed || [];

              return (
                <div
                  key={dayIndex}
                  onPointerDown={(e) => handleColPointerDown(e, day, dayIndex)}
                  onPointerMove={handleColPointerMove}
                  onPointerUp={handleColPointerUp}
                  className={`relative h-full select-none ${
                    isToday ? "bg-blue-50/20" : ""
                  }`}
                >
                  {/* Red Current-Time Line on Today */}
                  {isToday && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                      style={{ top: `${currentMinuteTop}px` }}
                    >
                      <span className="-left-1.5 absolute h-3 w-3 rounded-full bg-red-500 shadow-xs" />
                      <span className="h-[2px] w-full bg-red-500" />
                    </div>
                  )}

                  {/* Drag Selection Overlay for Creating New Event */}
                  {dragSelection && dragSelection.dayIndex === dayIndex && (() => {
                    const minY = Math.min(dragSelection.startY, dragSelection.currentY);
                    const maxY = Math.max(dragSelection.startY, dragSelection.currentY);
                    const slotSnap = ROW_HEIGHT / 4;
                    const height = Math.max(slotSnap * 2, maxY - minY);
                    const sDate = getDateFromY(minY, dragSelection.dayDate);
                    const eDate = getDateFromY(minY + height, dragSelection.dayDate);
                    const sH = pad(sDate.getHours());
                    const sM = pad(sDate.getMinutes());
                    const eH = pad(eDate.getHours());
                    const eM = pad(eDate.getMinutes());

                    return (
                      <div
                        className="pointer-events-none absolute inset-x-1 rounded-lg bg-blue-600/90 border-2 border-blue-600 z-20 px-2 py-1 shadow-md flex flex-col justify-between overflow-hidden text-white transition-none will-change-[top,height]"
                        style={{
                          top: `${minY}px`,
                          height: `${height}px`,
                        }}
                      >
                        <p className="truncate text-xs font-bold leading-tight">
                          (Chưa có tiêu đề)
                        </p>
                        <span className="text-[10px] font-semibold opacity-90">
                          {sH}:{sM} – {eH}:{eM}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Render Timed Events & Tasks */}
                  {dayTimedEvents.map((ev) => {
                    const s = new Date(ev.startAt);
                    const e = new Date(ev.endAt);
                    const top = getYFromDate(s);
                    const bottom = getYFromDate(e);
                    const height = Math.max(24, bottom - top);
                    const colors = getCourseColor(ev.courseId || ev.tagCourseId);
                    const isBeingMoved = draggedEvent?.event.id === ev.id;

                    return (
                      <div
                        key={ev.id}
                        data-event-card
                        onPointerDown={(e) =>
                          handleEventPointerDown(e, ev, top, height, dayIndex)
                        }
                        style={{ top: `${top}px`, height: `${height}px` }}
                        className={`absolute inset-x-1 z-1 overflow-hidden rounded-lg border-l-4 px-2 py-1 shadow-xs transition hover:brightness-95 select-none ${
                          ev.canEdit !== false ? "cursor-grab active:cursor-grabbing" : "cursor-default"
                        } ${colors.border} ${colors.lightBg} ${colors.text} ${
                          isBeingMoved ? "opacity-30" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <p className={`truncate text-xs font-bold ${ev.isCompleted ? "line-through text-slate-400" : ""}`}>
                            {ev.title}
                          </p>
                          {ev.itemType === "TASK" && (
                            <button
                              type="button"
                              onClick={(btnEvent) => {
                                btnEvent.stopPropagation();
                                onToggleTask(ev);
                              }}
                              className="shrink-0 text-slate-400 hover:text-emerald-600 transition"
                            >
                              {ev.isCompleted ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Circle className="h-3.5 w-3.5 text-slate-400" />
                              )}
                            </button>
                          )}
                        </div>

                        {height >= 38 && (
                          <div className="flex items-center gap-1 text-[10.5px] opacity-80">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>
                              {pad(s.getHours())}:{pad(s.getMinutes())} – {pad(e.getHours())}:{pad(e.getMinutes())}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Rescheduling Live Moving Ghost Preview */}
                  {draggedEvent && draggedEvent.hasMoved && draggedEvent.currentDayIndex === dayIndex && (() => {
                    const targetDate = weekDays[dayIndex];
                    const sDate = getDateFromY(draggedEvent.currentTop, targetDate);
                    const eDate = new Date(sDate.getTime() + draggedEvent.durationMs);
                    const sH = pad(sDate.getHours());
                    const sM = pad(sDate.getMinutes());
                    const eH = pad(eDate.getHours());
                    const eM = pad(eDate.getMinutes());

                    return (
                      <div
                        className="pointer-events-none absolute inset-x-1 rounded-lg bg-blue-600 border-2 border-blue-400 z-30 px-2 py-1 shadow-2xl flex flex-col justify-between overflow-hidden text-white transition-none will-change-[top]"
                        style={{
                          top: `${draggedEvent.currentTop}px`,
                          height: `${draggedEvent.height}px`,
                        }}
                      >
                        <p className="truncate text-xs font-bold leading-tight">
                          {draggedEvent.event.title}
                        </p>
                        <span className="text-[10px] font-semibold text-blue-100">
                          {sH}:{sM} – {eH}:{eM}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
