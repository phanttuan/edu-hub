"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type {
  CalendarCourseRef,
  CalendarEventDto,
  CalendarEventScope,
  CalendarItemType,
} from "@/lib/types/calendar";
import {
  fetchCalendarEvents,
  updateCalendarEvent,
} from "@/lib/api/calendar-api";
import CalendarEventModal, {
  type CalendarDraftPayload,
} from "./CalendarEventModal";
import QuickAddPopover, { type PopoverAnchor } from "./QuickAddPopover";
import CalendarWeekView from "./CalendarWeekView";
import CalendarDayView from "./CalendarDayView";
import CalendarMonthView from "./CalendarMonthView";
import CalendarAgendaView from "./CalendarAgendaView";
import {
  WD_MINI,
  getCourseColor,
  getMonthGrid,
  getSundayOfWeek,
  getTodayKey,
  pad,
  toKey,
} from "./calendar-helpers";

export type CalendarViewMode = "day" | "week" | "month" | "agenda";

interface GoogleCalendarViewProps {
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
  isLoadingCourses?: boolean;
  externalSearchQuery?: string;
}

export default function GoogleCalendarView({
  role,
  courses,
  isLoadingCourses = false,
  externalSearchQuery = "",
}: GoogleCalendarViewProps) {
  // Navigation & View Mode
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [viewMode, setViewMode] = useState<CalendarViewMode>("week");
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // Mini calendar state
  const [miniYear, setMiniYear] = useState(() => selectedDate.getFullYear());
  const [miniMonth, setMiniMonth] = useState(() => selectedDate.getMonth());

  // Filter states
  const [showPersonal, setShowPersonal] = useState(true);
  const [showTasks, setShowTasks] = useState(true);
  const [selectedCourseIds, setSelectedCourseIds] = useState<Set<string>>(
    () => new Set()
  );
  const [searchQuery, setSearchQuery] = useState("");

  // Sync selectedCourseIds when courses load
  useEffect(() => {
    if (courses.length > 0) {
      setSelectedCourseIds(new Set(courses.map((c) => c.id)));
    }
  }, [courses]);

  // Keep mini calendar in sync with selectedDate
  useEffect(() => {
    setMiniYear(selectedDate.getFullYear());
    setMiniMonth(selectedDate.getMonth());
  }, [selectedDate]);

  // Events state
  const [events, setEvents] = useState<CalendarEventDto[]>([]);
  const [isLoadingEvents, setIsLoadingEvents] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Modals state
  const [quickAddAnchor, setQuickAddAnchor] = useState<PopoverAnchor | null>(null);
  const [quickAddStart, setQuickAddStart] = useState<Date>(() => new Date());
  const [quickAddEnd, setQuickAddEnd] = useState<Date>(() => new Date());

  const [isFullModalOpen, setIsFullModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(null);
  const [modalDraft, setModalDraft] = useState<CalendarDraftPayload | null>(null);

  // Fetch events for current visible window (+/- 1 month)
  const loadEvents = useCallback(async () => {
    setIsLoadingEvents(true);
    setLoadError(null);
    try {
      const year = selectedDate.getFullYear();
      const month = selectedDate.getMonth();
      const from = new Date(year, month - 1, 1).toISOString();
      const to = new Date(year, month + 2, 0, 23, 59, 59).toISOString();

      const data = await fetchCalendarEvents({ from, to });
      setEvents(data);
    } catch (err) {
      console.error("Failed to fetch calendar events:", err);
      setLoadError("Không thể tải sự kiện lịch. Vui lòng thử lại.");
    } finally {
      setIsLoadingEvents(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  // Navigation handlers
  const handleToday = () => {
    const today = new Date();
    setSelectedDate(today);
    setMiniYear(today.getFullYear());
    setMiniMonth(today.getMonth());
  };

  const handlePrev = () => {
    const next = new Date(selectedDate);
    if (viewMode === "day") {
      next.setDate(next.getDate() - 1);
    } else if (viewMode === "week") {
      next.setDate(next.getDate() - 7);
    } else {
      next.setMonth(next.getMonth() - 1);
    }
    setSelectedDate(next);
  };

  const handleNext = () => {
    const next = new Date(selectedDate);
    if (viewMode === "day") {
      next.setDate(next.getDate() + 1);
    } else if (viewMode === "week") {
      next.setDate(next.getDate() + 7);
    } else {
      next.setMonth(next.getMonth() + 1);
    }
    setSelectedDate(next);
  };

  // Mini calendar navigation
  const handleMiniPrev = () => {
    if (miniMonth === 0) {
      setMiniYear(miniYear - 1);
      setMiniMonth(11);
    } else {
      setMiniMonth(miniMonth - 1);
    }
  };

  const handleMiniNext = () => {
    if (miniMonth === 11) {
      setMiniYear(miniYear + 1);
      setMiniMonth(0);
    } else {
      setMiniMonth(miniMonth + 1);
    }
  };

  const handleMiniDateClick = (date: Date) => {
    setSelectedDate(date);
  };

  // Header Title Formatting
  const headerTitle = useMemo(() => {
    const year = selectedDate.getFullYear();
    const month = selectedDate.getMonth() + 1;
    if (viewMode === "month") {
      return `Tháng ${month}, ${year}`;
    }
    if (viewMode === "day") {
      return `${selectedDate.getDate()} Tháng ${month}, ${year}`;
    }
    if (viewMode === "week") {
      const sun = getSundayOfWeek(selectedDate);
      const sat = new Date(sun);
      sat.setDate(sun.getDate() + 6);
      if (sun.getMonth() === sat.getMonth()) {
        return `${sun.getDate()} – ${sat.getDate()} Tháng ${month}, ${year}`;
      }
      return `${sun.getDate()} Thg ${sun.getMonth() + 1} – ${sat.getDate()} Thg ${sat.getMonth() + 1}, ${year}`;
    }
    return `Lịch biểu – Tháng ${month}, ${year}`;
  }, [selectedDate, viewMode]);

  // Filtered events
  const filteredEvents = useMemo(() => {
    const q = (externalSearchQuery || searchQuery).trim().toLowerCase();
    return events.filter((evt) => {
      // Search query filter
      if (q) {
        const matchTitle = evt.title.toLowerCase().includes(q);
        const matchDesc = evt.description?.toLowerCase().includes(q) ?? false;
        const matchLoc = evt.location?.toLowerCase().includes(q) ?? false;
        const matchCourse = evt.course?.name.toLowerCase().includes(q) ?? false;
        if (!matchTitle && !matchDesc && !matchLoc && !matchCourse) return false;
      }

      // Task toggle
      if (evt.itemType === "TASK" && !showTasks) return false;

      // Personal toggle
      if (evt.scope === "PERSONAL" && evt.itemType === "EVENT" && !showPersonal) {
        return false;
      }

      // Course toggle
      if (evt.scope === "COURSE" && evt.courseId) {
        if (!selectedCourseIds.has(evt.courseId)) return false;
      }

      return true;
    });
  }, [events, searchQuery, showTasks, showPersonal, selectedCourseIds]);

  // Toggle Course checkbox
  const toggleCourseVisibility = (courseId: string) => {
    setSelectedCourseIds((prev) => {
      const next = new Set(prev);
      if (next.has(courseId)) {
        next.delete(courseId);
      } else {
        next.add(courseId);
      }
      return next;
    });
  };

  // Toggle Task Completion
  const handleToggleTask = async (evt: CalendarEventDto) => {
    const nextCompleted = !evt.isCompleted;
    // Optimistic update
    setEvents((prev) =>
      prev.map((e) => (e.id === evt.id ? { ...e, isCompleted: nextCompleted } : e))
    );

    try {
      await updateCalendarEvent(evt.id, { isCompleted: nextCompleted });
    } catch (err) {
      console.error("Failed to toggle task:", err);
      // Revert optimistic update
      setEvents((prev) =>
        prev.map((e) => (e.id === evt.id ? { ...e, isCompleted: !nextCompleted } : e))
      );
    }
  };

  // Drag and drop event to reschedule time / day
  const handleMoveEvent = async (eventId: string, newStart: Date, newEnd: Date) => {
    const target = events.find((e) => e.id === eventId);
    if (!target) return;

    const startIso = newStart.toISOString();
    const endIso = target.withoutDuration ? startIso : newEnd.toISOString();

    // Optimistically update event position in state
    setEvents((prev) =>
      prev.map((e) =>
        e.id === eventId ? { ...e, startAt: startIso, endAt: endIso } : e
      )
    );

    try {
      const updated = await updateCalendarEvent(eventId, {
        startAt: startIso,
        endAt: target.withoutDuration ? undefined : endIso,
      });
      if (updated) {
        setEvents((prev) =>
          prev.map((e) => (e.id === eventId ? updated : e))
        );
      }
    } catch (err) {
      console.error("Failed to move event:", err);
      // Revert optimistic update
      setEvents((prev) =>
        prev.map((e) =>
          e.id === eventId ? { ...e, startAt: target.startAt, endAt: target.endAt } : e
        )
      );
    }
  };

  // QuickAdd opening
  const handleOpenQuickAdd = (start: Date, end: Date, anchor: PopoverAnchor) => {
    setQuickAddStart(start);
    setQuickAddEnd(end);
    setQuickAddAnchor(anchor);
  };

  // "+ Tạo mới" button click in left sidebar
  const handleCreateButtonClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const now = new Date();
    // Default to the next rounded hour
    const start = new Date(selectedDate);
    start.setHours(now.getHours() + 1, 0, 0, 0);
    const end = new Date(start);
    end.setHours(start.getHours() + 1, 0, 0, 0);

    setQuickAddStart(start);
    setQuickAddEnd(end);
    setQuickAddAnchor({
      x: rect.right + 12,
      y: rect.top,
      width: 20,
      height: 20,
    });
  };

  // Event Created
  const handleEventSaved = (saved: CalendarEventDto) => {
    setEvents((prev) => {
      const idx = prev.findIndex((e) => e.id === saved.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      }
      return [...prev, saved];
    });
  };

  // Event Deleted
  const handleEventDeleted = (id: string) => {
    setEvents((prev) => prev.filter((e) => e.id !== id));
  };

  // Mini calendar cells
  const miniCells = useMemo(
    () => getMonthGrid(miniYear, miniMonth),
    [miniYear, miniMonth]
  );
  const todayKey = getTodayKey();
  const selectedKey = toKey(selectedDate);

  return (
    <div className="flex h-[calc(100vh-140px)] min-h-[700px] flex-col rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden text-slate-800">
      {/* ================= TOP HEADER ================= */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 px-4">
        {/* Left: Brand / Sidebar toggle / Nav */}
        <div className="flex items-center gap-3 md:gap-5">
          <button
            type="button"
            onClick={() => setIsSidebarOpen((prev) => !prev)}
            className="rounded-full p-2 text-slate-600 hover:bg-slate-100 transition-colors"
            title="Mở / đóng bảng điều khiển bên"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Logo & Date badge */}
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white font-bold text-sm shadow-2xs">
              {new Date().getDate()}
            </div>
            <span className="hidden text-lg font-semibold text-slate-900 sm:inline-block">
              Lịch
            </span>
          </div>

          {/* Navigation Controls */}
          <div className="flex items-center gap-1.5 ml-2">
            <button
              type="button"
              onClick={handleToday}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Hôm nay
            </button>

            <div className="flex items-center">
              <button
                type="button"
                onClick={handlePrev}
                className="rounded-full p-1.5 text-slate-600 hover:bg-slate-100 transition-colors"
                title="Trước"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="rounded-full p-1.5 text-slate-600 hover:bg-slate-100 transition-colors"
                title="Tiếp theo"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <h2 className="ml-1 text-sm font-semibold text-slate-800 md:text-base">
              {headerTitle}
            </h2>
          </div>
        </div>

        {/* Right: Search + View Mode Switcher */}
        <div className="flex items-center gap-2 md:gap-4">
          {/* Search box */}
          <div className="relative hidden w-44 lg:block">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-7 text-xs text-slate-700 placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-hidden"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* View switcher dropdown */}
          <div className="relative">
            <select
              value={viewMode}
              onChange={(e) => setViewMode(e.target.value as CalendarViewMode)}
              className="appearance-none rounded-lg border border-slate-300 bg-white py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus:border-blue-500 focus:outline-hidden"
            >
              <option value="day">Ngày</option>
              <option value="week">Tuần</option>
              <option value="month">Tháng</option>
              <option value="agenda">Lịch biểu</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500" />
          </div>
        </div>
      </header>

      {/* ================= MAIN CONTAINER ================= */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Sidebar */}
        {isSidebarOpen && (
          <aside className="w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-white p-4 flex flex-col gap-6">
            {/* Google Calendar-style "+ Tạo mới" button */}
            <div>
              <button
                type="button"
                onClick={handleCreateButtonClick}
                className="flex items-center gap-3 rounded-full border border-slate-200 bg-white px-5 py-2.5 shadow-sm transition-all hover:bg-slate-50 hover:shadow-md active:scale-98"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-white">
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                </div>
                <span className="text-sm font-semibold text-slate-800">
                  Tạo mới
                </span>
                <ChevronDown className="ml-1 h-3.5 w-3.5 text-slate-500" />
              </button>
            </div>

            {/* Mini Month Calendar */}
            <div className="select-none">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-700">
                  Tháng {miniMonth + 1}, {miniYear}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleMiniPrev}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleMiniNext}
                    className="rounded p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Mini Weekday Headers */}
              <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-slate-400 mb-1">
                {WD_MINI.map((wd) => (
                  <div key={wd}>{wd}</div>
                ))}
              </div>

              {/* Mini Month Grid */}
              <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs">
                {miniCells.map((c) => {
                  const isCur = c.key === selectedKey;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => handleMiniDateClick(c.date)}
                      className={`flex h-6 w-6 items-center justify-center rounded-full mx-auto text-[11px] font-medium transition-colors ${
                        isCur
                          ? "bg-blue-600 font-bold text-white shadow-2xs"
                          : c.isToday
                          ? "border border-blue-600 text-blue-600"
                          : c.isCurrentMonth
                          ? "text-slate-700 hover:bg-slate-100"
                          : "text-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      {c.dayNumber}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* "Lịch của tôi" (My Calendars) Section */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                Lịch của tôi
              </h3>

              <div className="space-y-2 text-xs">
                {/* Personal Events Checkbox */}
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900">
                  <input
                    type="checkbox"
                    checked={showPersonal}
                    onChange={(e) => setShowPersonal(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                  />
                  <div className="h-2.5 w-2.5 rounded-full bg-blue-600 shrink-0" />
                  <span className="truncate">Sự kiện cá nhân</span>
                </label>

                {/* Tasks Checkbox */}
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900">
                  <input
                    type="checkbox"
                    checked={showTasks}
                    onChange={(e) => setShowTasks(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 h-3.5 w-3.5"
                  />
                  <div className="h-2.5 w-2.5 rounded-full bg-indigo-600 shrink-0" />
                  <span className="truncate">Việc cần làm (Tasks)</span>
                </label>
              </div>
            </div>

            {/* Courses section */}
            {courses.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    {role === "TEACHER" ? "Khóa học giảng dạy" : "Khóa học đã tham gia"}
                  </h3>
                  <span className="text-[10px] text-slate-400">
                    {selectedCourseIds.size}/{courses.length}
                  </span>
                </div>

                <div className="space-y-2 text-xs max-h-48 overflow-y-auto pr-1">
                  {courses.map((course) => {
                    const color = getCourseColor(course.id);
                    const isChecked = selectedCourseIds.has(course.id);

                    return (
                      <label
                        key={course.id}
                        className="flex items-center gap-2 cursor-pointer text-slate-700 hover:text-slate-900"
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCourseVisibility(course.id)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                        />
                        <div
                          className={`h-2.5 w-2.5 rounded-full ${color.bg} shrink-0`}
                        />
                        <span className="truncate" title={course.name}>
                          {course.courseCode ? `${course.courseCode} - ${course.name}` : course.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>
        )}

        {/* Center Canvas / Active View */}
        <main className="relative flex flex-1 flex-col overflow-hidden bg-white">
          {isLoadingEvents && (
            <div className="absolute top-0 left-0 right-0 z-20 h-0.5 bg-blue-100 overflow-hidden">
              <div className="h-full bg-blue-600 animate-pulse w-1/3" />
            </div>
          )}

          {loadError && (
            <div className="bg-rose-50 border-b border-rose-200 px-4 py-2 text-xs text-rose-700 flex items-center justify-between">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={loadEvents}
                className="font-semibold underline hover:text-rose-900"
              >
                Thử lại
              </button>
            </div>
          )}

          <div className="flex-1 overflow-hidden">
            {viewMode === "week" && (
              <CalendarWeekView
                selectedDate={selectedDate}
                events={filteredEvents}
                onOpenQuickAdd={handleOpenQuickAdd}
                onToggleTask={handleToggleTask}
                onMoveEvent={handleMoveEvent}
              />
            )}

            {viewMode === "day" && (
              <CalendarDayView
                selectedDate={selectedDate}
                events={filteredEvents}
                onOpenQuickAdd={handleOpenQuickAdd}
                onToggleTask={handleToggleTask}
                onMoveEvent={handleMoveEvent}
              />
            )}

            {viewMode === "month" && (
              <CalendarMonthView
                selectedDate={selectedDate}
                events={filteredEvents}
                onOpenQuickAdd={handleOpenQuickAdd}
                onToggleTask={handleToggleTask}
                onMoveEvent={handleMoveEvent}
                onSelectDate={(d) => {
                  setSelectedDate(d);
                  setViewMode("day");
                }}
              />
            )}

            {viewMode === "agenda" && (
              <CalendarAgendaView
                selectedDate={selectedDate}
                events={filteredEvents}
                onToggleTask={handleToggleTask}
              />
            )}
          </div>
        </main>
      </div>

      {/* ================= MODALS & POPOVERS ================= */}
      {/* 1. Anchored Draggable QuickAddPopover */}
      <QuickAddPopover
        isOpen={quickAddAnchor !== null}
        anchor={quickAddAnchor}
        onClose={() => setQuickAddAnchor(null)}
        role={role}
        courses={courses}
        initialStart={quickAddStart}
        initialEnd={quickAddEnd}
        onCreated={(newEvent) => {
          handleEventSaved(newEvent);
          setQuickAddAnchor(null);
        }}
      />

      {/* 2. Full Create / Edit Modal */}
      <CalendarEventModal
        isOpen={isFullModalOpen}
        onClose={() => {
          setIsFullModalOpen(false);
          setEditingEvent(null);
          setModalDraft(null);
        }}
        role={role}
        courses={courses}
        initialEvent={editingEvent}
        initialDraft={modalDraft}
        onSuccess={(saved: CalendarEventDto) => {
          handleEventSaved(saved);
          setIsFullModalOpen(false);
          setEditingEvent(null);
          setModalDraft(null);
        }}
      />
    </div>
  );
}
