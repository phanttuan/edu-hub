"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Circle, Clock } from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import {
  WD_EN,
  getCourseColor,
  getMonthGrid,
  getTodayKey,
  pad,
  toKey,
} from "./calendar-helpers";
import type { PopoverAnchor } from "./QuickAddPopover";

interface MonthEventDragState {
  event: CalendarEventDto;
  startClientX: number;
  startClientY: number;
  currentClientX: number;
  currentClientY: number;
  targetCellKey: string | null;
  durationMs: number;
  hasMoved: boolean;
}

interface CalendarMonthViewProps {
  selectedDate: Date;
  events: CalendarEventDto[];
  onSelectEvent?: (event: CalendarEventDto) => void;
  onOpenQuickAdd: (start: Date, end: Date, anchor: PopoverAnchor) => void;
  onToggleTask: (event: CalendarEventDto) => void;
  onSelectDate?: (date: Date) => void;
  onMoveEvent?: (eventId: string, newStart: Date, newEnd: Date) => void;
}

export default function CalendarMonthView({
  selectedDate,
  events,
  onSelectEvent,
  onOpenQuickAdd,
  onToggleTask,
  onSelectDate,
  onMoveEvent,
}: CalendarMonthViewProps) {
  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const cells = useMemo(() => getMonthGrid(year, month), [year, month]);
  const todayKey = getTodayKey();

  // Drag state for moving / rescheduling event in month view
  const [draggedEvent, setDraggedEvent] = useState<MonthEventDragState | null>(null);

  // Group events by date key (YYYY-MM-DD)
  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventDto[]>();
    for (const evt of events) {
      const d = new Date(evt.startAt);
      const k = toKey(d);
      const list = map.get(k) || [];
      list.push(evt);
      map.set(k, list);
    }
    // Sort events in each day: Tasks first or earlier startAt
    map.forEach((list) => {
      list.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
    });
    return map;
  }, [events]);

  const handleCellClick = (e: React.MouseEvent<HTMLDivElement>, cellDate: Date) => {
    // Only open quick add if clicking on empty cell area
    const target = e.target as HTMLElement;
    if (target.closest("[data-no-slot-click]")) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const start = new Date(cellDate);
    start.setHours(9, 0, 0, 0);
    const end = new Date(cellDate);
    end.setHours(10, 0, 0, 0);

    onOpenQuickAdd(start, end, {
      x: rect.right - 40,
      y: rect.top + 20,
      width: 20,
      height: 20,
    });
  };

  // Start dragging an event or task across month cells
  const handleEventPointerDown = (e: React.PointerEvent, evt: CalendarEventDto) => {
    if (evt.canEdit === false) return;
    e.stopPropagation();

    const start = new Date(evt.startAt);
    const end = new Date(evt.endAt);
    const durationMs = Math.max(0, end.getTime() - start.getTime());

    setDraggedEvent({
      event: evt,
      startClientX: e.clientX,
      startClientY: e.clientY,
      currentClientX: e.clientX,
      currentClientY: e.clientY,
      targetCellKey: null,
      durationMs,
      hasMoved: false,
    });
  };

  // Global window pointer listeners for month drag and drop
  useEffect(() => {
    if (!draggedEvent) return;

    const onPointerMove = (e: PointerEvent) => {
      const dx = e.clientX - draggedEvent.startClientX;
      const dy = e.clientY - draggedEvent.startClientY;

      if (!draggedEvent.hasMoved && Math.hypot(dx, dy) < 6) {
        return;
      }

      // Identify month cell under cursor
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-month-cell]");
      const targetKey = el?.getAttribute("data-month-cell") || null;

      setDraggedEvent((prev) =>
        prev
          ? {
              ...prev,
              hasMoved: true,
              currentClientX: e.clientX,
              currentClientY: e.clientY,
              targetCellKey: targetKey,
            }
          : null
      );
    };

    const onPointerUp = () => {
      const { event, hasMoved, targetCellKey, durationMs } = draggedEvent;
      setDraggedEvent(null);

      if (!hasMoved || !targetCellKey) return;

      const targetCell = cells.find((c) => c.key === targetCellKey);
      if (!targetCell) return;

      const origStart = new Date(event.startAt);
      const newStart = new Date(targetCell.date);
      newStart.setHours(
        origStart.getHours(),
        origStart.getMinutes(),
        origStart.getSeconds(),
        origStart.getMilliseconds()
      );
      const newEnd = event.withoutDuration
        ? newStart
        : new Date(newStart.getTime() + durationMs);

      if (toKey(newStart) !== toKey(origStart) && onMoveEvent) {
        onMoveEvent(event.id, newStart, newEnd);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  }, [draggedEvent, cells, onMoveEvent]);

  return (
    <div className={`flex h-full flex-col bg-white select-none ${draggedEvent?.hasMoved ? "cursor-grabbing" : ""}`}>
      {/* Day header row (Sun - Sat) */}
      <div className="grid grid-cols-7 border-b border-slate-200 text-center text-xs font-semibold text-slate-500">
        {WD_EN.map((day) => (
          <div key={day} className="py-2 border-r border-slate-100 last:border-r-0">
            {day}
          </div>
        ))}
      </div>

      {/* Month grid cells */}
      <div className="grid flex-1 grid-cols-7 grid-rows-5 md:grid-rows-6 border-b border-slate-200">
        {cells.map((cell) => {
          const dayEvents = eventsByDay.get(cell.key) || [];
          const maxVisible = 3;
          const visibleEvents = dayEvents.slice(0, maxVisible);
          const hiddenCount = dayEvents.length - maxVisible;
          const isDragTarget =
            draggedEvent?.hasMoved && draggedEvent.targetCellKey === cell.key;

          return (
            <div
              key={cell.key}
              data-month-cell={cell.key}
              onClick={(e) => handleCellClick(e, cell.date)}
              className={`group relative flex flex-col border-r border-b border-slate-200 p-1.5 transition-colors min-h-[90px] cursor-pointer ${
                isDragTarget
                  ? "ring-2 ring-inset ring-blue-500 bg-blue-50/70"
                  : !cell.isCurrentMonth
                  ? "bg-slate-50/40 text-slate-400 hover:bg-slate-50/80"
                  : "bg-white text-slate-700 hover:bg-slate-50/70"
              }`}
            >
              {/* Day header */}
              <div className="flex items-center justify-between mb-1">
                <button
                  type="button"
                  data-no-slot-click="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onSelectDate) onSelectDate(cell.date);
                  }}
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                    cell.isToday
                      ? "bg-blue-600 font-bold text-white shadow-xs"
                      : cell.isCurrentMonth
                      ? "hover:bg-slate-200 text-slate-700"
                      : "text-slate-400"
                  }`}
                >
                  {cell.dayNumber}
                </button>
              </div>

              {/* Event list */}
              <div className="flex flex-1 flex-col gap-1 overflow-hidden">
                {visibleEvents.map((evt) => {
                  const isTask = evt.itemType === "TASK";
                  const color = getCourseColor(evt.courseId || evt.tagCourseId);
                  const startTime = new Date(evt.startAt);
                  const timeStr = `${pad(startTime.getHours())}:${pad(startTime.getMinutes())}`;
                  const isBeingMoved = draggedEvent?.event.id === evt.id;

                  if (isTask) {
                    return (
                      <div
                        key={evt.id}
                        data-no-slot-click="true"
                        onPointerDown={(e) => handleEventPointerDown(e, evt)}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectEvent?.(evt);
                        }}
                        className={`group/task flex items-center gap-1.5 rounded px-1.5 py-0.5 text-xs transition-colors hover:bg-slate-100 select-none ${
                          evt.canEdit !== false ? "cursor-grab active:cursor-grabbing" : "cursor-default"
                        } ${isBeingMoved ? "opacity-30" : ""} ${
                          evt.isCompleted ? "text-slate-400 line-through" : "text-slate-700"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleTask(evt);
                          }}
                          className="shrink-0 text-blue-600 hover:text-blue-700"
                          title={evt.isCompleted ? "Đánh dấu chưa hoàn thành" : "Đánh dấu hoàn thành"}
                        >
                          {evt.isCompleted ? (
                            <CheckCircle2 className="h-3.5 w-3.5 fill-blue-600 text-white" />
                          ) : (
                            <Circle className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="truncate font-medium">{evt.title}</span>
                      </div>
                    );
                  }

                  // Event pill
                  return (
                    <div
                      key={evt.id}
                      data-no-slot-click="true"
                      onPointerDown={(e) => handleEventPointerDown(e, evt)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEvent?.(evt);
                      }}
                      className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium transition-shadow hover:shadow-xs hover:brightness-95 select-none ${
                        evt.canEdit !== false ? "cursor-grab active:cursor-grabbing" : "cursor-default"
                      } ${isBeingMoved ? "opacity-30" : ""} ${color.bg} text-white`}
                      title={`${evt.title} (${timeStr})`}
                    >
                      {!evt.withoutDuration && (
                        <span className="shrink-0 opacity-80 text-[10px]">{timeStr}</span>
                      )}
                      <span className="truncate">{evt.title}</span>
                    </div>
                  );
                })}

                {/* Overflow count */}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    data-no-slot-click="true"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onSelectDate) onSelectDate(cell.date);
                    }}
                    className="mt-auto self-start text-[11px] font-semibold text-slate-500 hover:text-blue-600 hover:underline"
                  >
                    +{hiddenCount} sự kiện nữa
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Floating ghost pill following cursor while dragging */}
      {draggedEvent && draggedEvent.hasMoved && (
        <div
          className="pointer-events-none fixed z-50 rounded-lg px-2.5 py-1 text-xs font-semibold shadow-2xl bg-blue-600 text-white flex items-center gap-1.5 opacity-90 -translate-x-1/2 -translate-y-1/2 cursor-grabbing ring-2 ring-white select-none will-change-[left,top]"
          style={{
            left: `${draggedEvent.currentClientX}px`,
            top: `${draggedEvent.currentClientY}px`,
          }}
        >
          <span>{draggedEvent.event.title}</span>
        </div>
      )}
    </div>
  );
}

