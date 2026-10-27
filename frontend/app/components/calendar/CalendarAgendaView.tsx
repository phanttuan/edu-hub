"use client";

import { useMemo } from "react";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  Circle,
  Clock,
  MapPin,
  Tag,
} from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import {
  WD_VI,
  formatQuickAddTime,
  getCourseColor,
  getTodayKey,
  pad,
  toKey,
} from "./calendar-helpers";

interface CalendarAgendaViewProps {
  selectedDate: Date;
  events: CalendarEventDto[];
  onSelectEvent?: (event: CalendarEventDto) => void;
  onToggleTask: (event: CalendarEventDto) => void;
  onOpenQuickAddAtDate?: (date: Date) => void;
}

export default function CalendarAgendaView({
  selectedDate,
  events,
  onSelectEvent,
  onToggleTask,
  onOpenQuickAddAtDate,
}: CalendarAgendaViewProps) {
  const todayKey = getTodayKey();

  // Group events by day key and sort chronologically
  const groupedAgenda = useMemo(() => {
    const groups: {
      date: Date;
      key: string;
      label: string;
      isToday: boolean;
      items: CalendarEventDto[];
    }[] = [];

    // Filter events starting around the selected month/week
    const sorted = [...events].sort(
      (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime()
    );

    const map = new Map<string, CalendarEventDto[]>();
    for (const evt of sorted) {
      const d = new Date(evt.startAt);
      const k = toKey(d);
      const list = map.get(k) || [];
      list.push(evt);
      map.set(k, list);
    }

    // Convert map to sorted list of groups
    map.forEach((items, key) => {
      const firstDate = new Date(items[0].startAt);
      const isToday = key === todayKey;
      const dayW = WD_VI[firstDate.getDay()];
      const label = `${isToday ? "Hôm nay, " : ""}${dayW}, ${firstDate.getDate()} thg ${firstDate.getMonth() + 1}, ${firstDate.getFullYear()}`;
      groups.push({
        date: firstDate,
        key,
        label,
        isToday,
        items,
      });
    });

    return groups;
  }, [events, todayKey]);

  if (groupedAgenda.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center text-slate-500">
        <CalendarIcon className="mb-3 h-12 w-12 text-slate-300 stroke-[1.5]" />
        <p className="text-base font-medium text-slate-700">Không có lịch biểu nào trong khoảng thời gian này</p>
        <p className="mt-1 text-sm text-slate-400">
          Nhấp vào nút &ldquo;+ Tạo mới&rdquo; ở góc trái để lên lịch sự kiện hoặc việc cần làm.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-white p-4 md:p-6 space-y-6">
      {groupedAgenda.map((group) => (
        <div key={group.key} className="space-y-2">
          {/* Date section header */}
          <div className="sticky top-0 z-10 flex items-center gap-3 bg-white/95 py-1.5 backdrop-blur-xs border-b border-slate-100">
            <span
              className={`text-sm font-bold ${
                group.isToday ? "text-blue-600" : "text-slate-700"
              }`}
            >
              {group.label}
            </span>
            <span className="text-xs text-slate-400 font-normal">
              ({group.items.length} mục)
            </span>
          </div>

          {/* Agenda items for this day */}
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-2xs overflow-hidden">
            {group.items.map((evt) => {
              const isTask = evt.itemType === "TASK";
              const color = getCourseColor(evt.courseId || evt.tagCourseId);
              const start = new Date(evt.startAt);
              const end = new Date(evt.endAt);
              const sH = pad(start.getHours());
              const sM = pad(start.getMinutes());
              const eH = pad(end.getHours());
              const eM = pad(end.getMinutes());

              return (
                <div
                  key={evt.id}
                  onClick={() => onSelectEvent?.(evt)}
                  className="group flex cursor-pointer items-start gap-4 p-3.5 transition-colors hover:bg-slate-50/80"
                >
                  {/* Color dot/bar */}
                  <div
                    className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${color.bg}`}
                    title={evt.course?.name || "Lịch cá nhân"}
                  />

                  {/* Task checkbox or Clock */}
                  {isTask ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleTask(evt);
                      }}
                      className="mt-0.5 shrink-0 text-blue-600 hover:text-blue-700"
                    >
                      {evt.isCompleted ? (
                        <CheckCircle2 className="h-4 w-4 fill-blue-600 text-white" />
                      ) : (
                        <Circle className="h-4 w-4 text-slate-400 hover:text-blue-600" />
                      )}
                    </button>
                  ) : (
                    <Clock className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  )}

                  {/* Main content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-semibold truncate ${
                          evt.isCompleted ? "text-slate-400 line-through" : "text-slate-800"
                        }`}
                      >
                        {evt.title}
                      </span>

                      {/* Course badge */}
                      {evt.course && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${color.lightBg} ${color.text}`}
                        >
                          {evt.course.courseCode || evt.course.name}
                        </span>
                      )}

                      {/* Tag course badge */}
                      {evt.tagCourse && !evt.course && (
                        <span className="flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                          <Tag className="h-3 w-3" />
                          {evt.tagCourse.courseCode || evt.tagCourse.name}
                        </span>
                      )}

                      {/* Scope tag */}
                      <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                        {evt.scope === "COURSE" ? "Khóa học" : "Cá nhân"}
                      </span>
                    </div>

                    {/* Time & Location */}
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>
                        {evt.withoutDuration
                          ? "Không có thời lượng"
                          : `${sH}:${sM} – ${eH}:${eM}`}
                      </span>

                      {evt.location && (
                        <span className="flex items-center gap-1 text-slate-500">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          <span className="truncate">{evt.location}</span>
                        </span>
                      )}
                    </div>

                    {/* Description preview */}
                    {evt.description && (
                      <p className="mt-1 text-xs text-slate-600 line-clamp-1">
                        {evt.description}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
