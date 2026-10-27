"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Circle, Clock, MapPin } from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import {
  HOURS,
  ROW_HEIGHT,
  WD_VI,
  formatGmtHour,
  getDateFromY,
  getCourseColor,
  getTodayKey,
  getYFromDate,
  pad,
  toKey,
} from "./calendar-helpers";
import type { PopoverAnchor } from "./QuickAddPopover";

interface DayEventDragState {
  event: CalendarEventDto;
  startClientY: number;
  initialTop: number;
  currentTop: number;
  height: number;
  durationMs: number;
  hasMoved: boolean;
}

interface CalendarDayViewProps {
  selectedDate: Date;
  events: CalendarEventDto[];
  onSelectEvent?: (event: CalendarEventDto) => void;
  onOpenQuickAdd: (start: Date, end: Date, anchor: PopoverAnchor) => void;
  onToggleTask: (event: CalendarEventDto) => void;
  onMoveEvent?: (eventId: string, newStart: Date, newEnd: Date) => void;
}

export default function CalendarDayView({
  selectedDate,
  events,
  onSelectEvent,
  onOpenQuickAdd,
  onToggleTask,
  onMoveEvent,
}: CalendarDayViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const todayKey = getTodayKey();
  const dayKey = toKey(selectedDate);
  const isToday = dayKey === todayKey;

  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 7.5 * ROW_HEIGHT;
    }
  }, []);

  const [dragSelection, setDragSelection] = useState<{
    startY: number;
    currentY: number;
    colRect: DOMRect | null;
  } | null>(null);

  const [draggedEvent, setDraggedEvent] = useState<DayEventDragState | null>(null);

  const { timed, allDay } = useMemo(() => {
    const timedEvs: CalendarEventDto[] = [];
    const allDayEvs: CalendarEventDto[] = [];

    events.forEach((ev) => {
      const s = new Date(ev.startAt);
      if (toKey(s) === dayKey) {
        if (ev.withoutDuration) {
          allDayEvs.push(ev);
        } else {
          timedEvs.push(ev);
        }
      }
    });

    return { timed: timedEvs, allDay: allDayEvs };
  }, [events, dayKey]);

  const handlePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-event-card]")) return;
    const colEl = e.currentTarget as HTMLElement;
    const rect = colEl.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;

    // Snap start to 15-minute slot (12.5px)
    const slotSnap = ROW_HEIGHT / 4;
    const startY = Math.max(0, Math.min(24 * ROW_HEIGHT - slotSnap, Math.floor(offsetY / slotSnap) * slotSnap));

    setDragSelection({
      startY,
      currentY: startY + slotSnap * 2,
      colRect: rect,
    });
    colEl.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragSelection || !dragSelection.colRect) return;
    const rawY = Math.max(0, Math.min(24 * ROW_HEIGHT, e.clientY - dragSelection.colRect.top));
    const slotSnap = ROW_HEIGHT / 4;
    const snappedY = Math.round(rawY / slotSnap) * slotSnap;

    if (snappedY !== dragSelection.currentY) {
      setDragSelection((prev) => (prev ? { ...prev, currentY: snappedY } : null));
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragSelection || !dragSelection.colRect) return;
    const { startY, currentY, colRect } = dragSelection;

    const minY = Math.min(startY, currentY);
    const maxY = Math.max(startY, currentY);
    const slotSnap = ROW_HEIGHT / 4;
    const height = Math.max(slotSnap * 2, maxY - minY);

    const start = getDateFromY(minY, selectedDate);
    const end = getDateFromY(minY + height, selectedDate);

    const anchor: PopoverAnchor = {
      x: colRect.left + 80,
      y: colRect.top + minY,
      width: 200,
      height: Math.max(ROW_HEIGHT, height),
    };

    setDragSelection(null);
    onOpenQuickAdd(start, end, anchor);

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  // Dragging existing event to reschedule in day view
  const handleEventPointerDown = (
    e: React.PointerEvent,
    ev: CalendarEventDto,
    top: number,
    height: number
  ) => {
    if (ev.canEdit === false) return;
    e.stopPropagation();
    const durationMs = Math.max(
      15 * 60000,
      new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()
    );

    setDraggedEvent({
      event: ev,
      startClientY: e.clientY,
      initialTop: top,
      currentTop: top,
      height,
      durationMs,
      hasMoved: false,
    });
  };

  // Window pointermove & pointerup listeners for day view rescheduling
  useEffect(() => {
    if (!draggedEvent) return;

    const onPointerMove = (e: PointerEvent) => {
      const dy = e.clientY - draggedEvent.startClientY;

      if (!draggedEvent.hasMoved && Math.abs(dy) < 6) {
        return;
      }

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
            }
          : null
      );
    };

    const onPointerUp = () => {
      const { event, hasMoved, currentTop, durationMs } = draggedEvent;
      setDraggedEvent(null);

      if (!hasMoved) return;

      const newStart = getDateFromY(currentTop, selectedDate);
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
  }, [draggedEvent, selectedDate, onMoveEvent]);

  const currentMinuteTop = (now.getHours() + now.getMinutes() / 60) * ROW_HEIGHT;

  return (
    <div className="flex h-full flex-col bg-white select-none">
      {/* Day Header Row */}
      <div className="flex items-center border-b border-slate-200 px-16 py-3 bg-white sticky top-0 z-20">
        <span
          className={`grid h-10 w-10 place-items-center rounded-full text-lg font-bold ${
            isToday
              ? "bg-blue-600 text-white shadow-sm"
              : "border border-slate-200 text-slate-800"
          }`}
        >
          {selectedDate.getDate()}
        </span>
        <div className="ml-3">
          <span className="text-sm font-semibold text-slate-900">
            {WD_VI[selectedDate.getDay()]}
          </span>
          <span className="ml-2 text-xs text-slate-400">
            {selectedDate.toLocaleDateString("vi-VN", {
              month: "long",
              year: "numeric",
            })}
          </span>
        </div>
      </div>

      {/* All-Day Events */}
      {allDay.length > 0 && (
        <div className="flex border-b border-slate-200 bg-slate-50/50 pl-16 pr-6 py-2">
          <div className="w-16 shrink-0 text-[10px] font-semibold text-slate-400 uppercase tracking-wider self-center">
            Cả ngày
          </div>
          <div className="flex flex-wrap gap-1.5 flex-1">
            {allDay.map((ev) => {
              const colors = getCourseColor(ev.courseId || ev.tagCourseId);
              return (
                <div
                  key={ev.id}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold shadow-2xs border ${colors.border} ${colors.lightBg} ${colors.text}`}
                >
                  {ev.itemType === "TASK" && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleTask(ev);
                      }}
                      className="shrink-0 text-slate-400 hover:text-emerald-600 transition"
                    >
                      {ev.isCompleted ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <Circle className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  )}
                  <span className={ev.isCompleted ? "line-through text-slate-400" : ""}>
                    {ev.title}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hourly Grid */}
      <div
        ref={scrollContainerRef}
        className="relative flex-1 overflow-y-auto pl-2 pr-6"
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

          {/* Single Column */}
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`relative flex-1 border-l border-slate-100 ${
              isToday ? "bg-blue-50/15" : ""
            }`}
          >
            {HOURS.map((h) => (
              <div
                key={h}
                className="pointer-events-none absolute inset-x-0 border-t border-slate-100"
                style={{ top: `${h * ROW_HEIGHT}px` }}
              />
            ))}

            {/* Red Current Time Line */}
            {isToday && (
              <div
                className="pointer-events-none absolute inset-x-0 z-10 flex items-center"
                style={{ top: `${currentMinuteTop}px` }}
              >
                <span className="-left-1.5 absolute h-3 w-3 rounded-full bg-red-500 shadow-xs" />
                <span className="h-[2px] w-full bg-red-500" />
              </div>
            )}

            {/* Drag Selection Overlay with Google Calendar-style Live Preview Card */}
            {dragSelection && (() => {
              const minY = Math.min(dragSelection.startY, dragSelection.currentY);
              const maxY = Math.max(dragSelection.startY, dragSelection.currentY);
              const slotSnap = ROW_HEIGHT / 4;
              const height = Math.max(slotSnap * 2, maxY - minY);
              const sDate = getDateFromY(minY, selectedDate);
              const eDate = getDateFromY(minY + height, selectedDate);
              const sH = pad(sDate.getHours());
              const sM = pad(sDate.getMinutes());
              const eH = pad(eDate.getHours());
              const eM = pad(eDate.getMinutes());

              return (
                <div
                  className="pointer-events-none absolute inset-x-2 rounded-lg bg-blue-600/90 border-2 border-blue-600 z-20 px-3 py-1.5 shadow-md flex flex-col justify-between overflow-hidden text-white transition-none will-change-[top,height]"
                  style={{
                    top: `${minY}px`,
                    height: `${height}px`,
                  }}
                >
                  <p className="truncate text-xs font-bold leading-tight">
                    (Chưa có tiêu đề)
                  </p>
                  <span className="text-[11px] font-semibold opacity-90">
                    {sH}:{sM} – {eH}:{eM}
                  </span>
                </div>
              );
            })()}

            {/* Render Timed Events */}
            {timed.map((ev) => {
              const s = new Date(ev.startAt);
              const e = new Date(ev.endAt);
              const top = getYFromDate(s);
              const bottom = getYFromDate(e);
              const height = Math.max(26, bottom - top);
              const colors = getCourseColor(ev.courseId || ev.tagCourseId);
              const isBeingMoved = draggedEvent?.event.id === ev.id;

              return (
                <div
                  key={ev.id}
                  data-event-card
                  onPointerDown={(e) => handleEventPointerDown(e, ev, top, height)}
                  style={{ top: `${top}px`, height: `${height}px` }}
                  className={`absolute inset-x-3 z-1 overflow-hidden rounded-xl border-l-4 px-3 py-1.5 shadow-xs transition hover:brightness-95 select-none ${
                    ev.canEdit !== false ? "cursor-grab active:cursor-grabbing" : "cursor-default"
                  } ${colors.border} ${colors.lightBg} ${colors.text} ${
                    isBeingMoved ? "opacity-30" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className={`truncate text-sm font-bold ${ev.isCompleted ? "line-through text-slate-400" : ""}`}>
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
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Circle className="h-4 w-4 text-slate-400" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 text-xs opacity-85 mt-0.5">
                    <span className="flex items-center gap-1 font-medium">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      {pad(s.getHours())}:{pad(s.getMinutes())} – {pad(e.getHours())}:{pad(e.getMinutes())}
                    </span>
                    {ev.location && (
                      <span className="flex items-center gap-1 truncate">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        {ev.location}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Rescheduling Live Moving Ghost Preview in Day View */}
            {draggedEvent && draggedEvent.hasMoved && (() => {
              const sDate = getDateFromY(draggedEvent.currentTop, selectedDate);
              const eDate = new Date(sDate.getTime() + draggedEvent.durationMs);
              const sH = pad(sDate.getHours());
              const sM = pad(sDate.getMinutes());
              const eH = pad(eDate.getHours());
              const eM = pad(eDate.getMinutes());

              return (
                <div
                  className="pointer-events-none absolute inset-x-3 rounded-xl bg-blue-600 border-2 border-blue-400 z-30 px-3 py-1.5 shadow-2xl flex flex-col justify-between overflow-hidden text-white transition-none will-change-[top]"
                  style={{
                    top: `${draggedEvent.currentTop}px`,
                    height: `${draggedEvent.height}px`,
                  }}
                >
                  <p className="truncate text-sm font-bold leading-tight">
                    {draggedEvent.event.title}
                  </p>
                  <span className="text-xs font-semibold text-blue-100">
                    {sH}:{sM} – {eH}:{eM}
                  </span>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
