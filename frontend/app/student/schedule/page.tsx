"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CalendarDays,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileText,
  ListChecks,
  MapPin,
  Monitor,
  Plus,
  Sparkles,
} from "lucide-react";
import StudentShell, { Toast } from "../components/StudentShell";
import CalendarEventModal from "../../components/calendar/CalendarEventModal";
import CalendarEventDetailModal from "../../components/calendar/CalendarEventDetailModal";
import type { WeekEvent, WeekEventType } from "@/lib/types/student";
import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";
import { fetchCalendarEvents } from "@/lib/api/calendar-api";
import { fetchStudentCourses } from "@/lib/api/course-api";

const pad = (n: number) => String(n).padStart(2, "0");
const monthLabel = (y: number, m: number) => `Tháng ${m + 1}, ${y}`;
const fmtDMY = (key: string) => key.split("-").reverse().join("/");

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const HOURS = Array.from({ length: 13 }, (_, i) => i + 8); // 8..20
const ROW_H = 56;

type ExtendedEventType = WeekEventType | "task";

const TYPE_META: Record<
  ExtendedEventType,
  { label: string; bg: string; border: string; text: string; check: string }
> = {
  class: {
    label: "Lịch học",
    bg: "bg-blue-50",
    border: "border-blue-200",
    text: "text-blue-700",
    check: "bg-blue-600",
  },
  assignment: {
    label: "Bài tập",
    bg: "bg-red-50",
    border: "border-red-200",
    text: "text-red-600",
    check: "bg-red-500",
  },
  quiz: {
    label: "Kiểm tra",
    bg: "bg-orange-50",
    border: "border-orange-200",
    text: "text-orange-600",
    check: "bg-orange-500",
  },
  event: {
    label: "Sự kiện tự học",
    bg: "bg-purple-50",
    border: "border-purple-200",
    text: "text-purple-700",
    check: "bg-purple-600",
  },
  task: {
    label: "Việc cần làm",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
    text: "text-emerald-700",
    check: "bg-emerald-600",
  },
};

function toMin(t: string) {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function addDays(key: string, n: number) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

function mondayOf(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const diff = (dt.getDay() + 6) % 7;
  dt.setDate(dt.getDate() - diff);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

const WD = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
const WD_MINI = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

interface StudentDisplayEvent extends Omit<WeekEvent, "type"> {
  type: ExtendedEventType;
  rawEvent?: CalendarEventDto;
}

function dtoToStudentEvent(dto: CalendarEventDto): StudentDisplayEvent {
  const start = new Date(dto.startAt);
  const end = new Date(dto.endAt);
  const sH = pad(start.getHours());
  const sM = pad(start.getMinutes());
  const eH = pad(end.getHours());
  const eM = pad(end.getMinutes());
  const dateKey = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;

  let type: ExtendedEventType = "event";
  if (dto.sourceType === "ASSIGNMENT_DEADLINE") type = "assignment";
  else if (dto.sourceType === "QUIZ_DEADLINE") type = "quiz";
  else if (dto.itemType === "TASK") type = "task";
  else if (dto.scope === "COURSE") type = "class";

  const courseTitle = dto.course
    ? dto.course.courseCode
    : dto.tagCourse
      ? `[Thẻ] ${dto.tagCourse.courseCode}`
      : "Cá nhân";

  return {
    id: dto.id,
    title: dto.title,
    date: dateKey,
    start: `${sH}:${sM}`,
    end:
      dto.withoutDuration || start.getTime() === end.getTime()
        ? `${sH}:${sM}`
        : `${eH}:${eM}`,
    type,
    course: courseTitle,
    room: dto.location || (dto.scope === "COURSE" ? "Khóa học" : "Cá nhân"),
    rawEvent: dto,
  };
}

export default function StudentSchedulePage() {
  const [topSearch, setTopSearch] = useState("");
  const [pill, setPill] = useState<"all" | ExtendedEventType>("all");
  const [mode, setMode] = useState<"week" | "day">("week");

  // Dynamic real date
  const [weekStart, setWeekStart] = useState(() => mondayOf(getTodayKey()));
  const [selDay, setSelDay] = useState(() => getTodayKey());
  const [miniYM, setMiniYM] = useState(() => {
    const now = new Date();
    return { y: now.getFullYear(), m: now.getMonth() };
  });

  const [visible, setVisible] = useState<Record<ExtendedEventType, boolean>>({
    class: true,
    assignment: true,
    quiz: true,
    event: true,
    task: true,
  });

  // Real backend events & courses (no mock mixing)
  const [events, setEvents] = useState<StudentDisplayEvent[]>([]);
  const [courses, setCourses] = useState<CalendarCourseRef[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(null);
  const [detailEvent, setDetailEvent] = useState<CalendarEventDto | null>(null);

  const [toast, setToast] = useState("");
  const showToast = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(""), 2500);
  };

  const loadData = async () => {
    try {
      const [apiEvents, courseListRes] = await Promise.all([
        fetchCalendarEvents().catch(() => []),
        fetchStudentCourses({ limit: 100 }).catch(() => ({ items: [] })),
      ]);

      const courseRefs: CalendarCourseRef[] = (courseListRes?.items || []).map(
        (c: any) => ({
          id: String(c.id),
          name: c.name,
          courseCode: c.courseCode,
        }),
      );
      setCourses(courseRefs);

      const mappedApiEvents = (apiEvents || []).map(dtoToStudentEvent);
      setEvents(mappedApiEvents);
    } catch {
      setEvents([]);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const weekKeys = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const title = useMemo(() => {
    const d0Parts = weekKeys[0].split("-").map(Number);
    const d6Parts = weekKeys[6].split("-").map(Number);
    return `${pad(d0Parts[2])}/${pad(d0Parts[1])} - ${pad(d6Parts[2])}/${pad(d6Parts[1])}, ${d6Parts[0]}`;
  }, [weekKeys]);

  const shown = useMemo(() => {
    const q = topSearch.trim().toLowerCase();
    return events.filter((e) => {
      if (!visible[e.type]) return false;
      if (pill !== "all" && e.type !== pill) return false;
      if (q && !`${e.title} ${e.course} ${e.room}`.toLowerCase().includes(q))
        return false;
      return true;
    });
  }, [events, visible, pill, topSearch]);

  const byDay = useMemo(() => {
    const map = new Map<string, StudentDisplayEvent[]>();
    for (const e of shown) {
      const arr = map.get(e.date) ?? [];
      arr.push(e);
      map.set(e.date, arr);
    }
    return map;
  }, [shown]);

  const todayKey = getTodayKey();

  const upcoming = useMemo(
    () =>
      [...shown]
        .filter((e) => e.date >= todayKey)
        .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
        .slice(0, 5),
    [shown, todayKey],
  );

  const dayList = useMemo(
    () =>
      [...shown]
        .filter((e) => e.date === selDay)
        .sort((a, b) => a.start.localeCompare(b.start)),
    [shown, selDay],
  );

  const miniCells = useMemo(() => {
    const { y, m } = miniYM;
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < lead; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [miniYM]);

  const shiftMiniMonth = (dir: 1 | -1) => {
    setMiniYM((v) => ({
      y: v.m + dir < 0 ? v.y - 1 : v.m + dir > 11 ? v.y + 1 : v.y,
      m: (v.m + dir + 12) % 12,
    }));
  };

  const dotDays = useMemo(() => {
    const ymPrefix = `${miniYM.y}-${pad(miniYM.m + 1)}-`;
    const set = new Set<number>();
    for (const e of shown) {
      if (e.date.startsWith(ymPrefix)) {
        set.add(Number(e.date.slice(8, 10)));
      }
    }
    return set;
  }, [shown, miniYM]);

  const openDetail = (e: StudentDisplayEvent) => {
    if (e.rawEvent) {
      setDetailEvent(e.rawEvent);
    }
  };

  const block = (e: StudentDisplayEvent) => {
    const meta = TYPE_META[e.type];
    const deadline = e.start === "23:59";
    const top = deadline
      ? (20 - 8) * ROW_H + 4
      : (toMin(e.start) / 60 - 8) * ROW_H + 2;
    const h = deadline
      ? 26
      : Math.max(30, ((toMin(e.end) - toMin(e.start)) / 60) * ROW_H - 4);
    return (
      <button
        key={e.id}
        onClick={() => openDetail(e)}
        title={`${e.title} (${e.start} - ${e.end})`}
        className={`absolute left-1 right-1 overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 text-left transition hover:brightness-95 ${meta.bg} ${meta.border} ${
          deadline ? "border" : ""
        }`}
        style={{ top, height: h }}
      >
        <p className="truncate text-[10.5px] font-medium text-slate-500">
          {e.start}
          {e.end !== e.start && e.end !== "23:59" ? ` - ${e.end}` : ""}
        </p>
        <p className={`truncate text-[11px] font-bold leading-tight ${meta.text}`}>
          {e.title}
        </p>
        {h > 44 && e.room && (
          <p className="truncate text-[10px] text-slate-500">📍 {e.room}</p>
        )}
      </button>
    );
  };

  return (
    <StudentShell
      activeId="schedule"
      searchPlaceholder="Tìm kiếm lịch học, bài kiểm tra, hạn nộp bài..."
      searchValue={topSearch}
      onSearchChange={setTopSearch}
    >
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[26px] font-extrabold tracking-tight">
                Lịch học & Cá nhân
              </h1>
              <p className="mt-0.5 text-[14px] text-slate-500">
                Xem lịch học, hạn nộp bài và quản lý lịch tự học cá nhân
              </p>
            </div>
            <button
              onClick={() => {
                setEditingEvent(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-[13.5px] font-semibold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-700 transition"
            >
              <Plus className="h-4 w-4" /> Thêm lịch tự học / việc cần làm
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {(
              [
                "all",
                "class",
                "assignment",
                "quiz",
                "event",
                "task",
              ] as const
            ).map((t) => (
              <button
                key={t}
                onClick={() => setPill(t)}
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition ${
                  pill === t
                    ? "bg-blue-50 text-blue-600 ring-1 ring-blue-200"
                    : "bg-white text-slate-500 ring-1 ring-slate-200/70 hover:bg-slate-50"
                }`}
              >
                {t === "all" ? (
                  "Tất cả"
                ) : (
                  <>
                    {t === "class" ? (
                      <BookOpen className="h-4 w-4" />
                    ) : t === "assignment" ? (
                      <FileText className="h-4 w-4" />
                    ) : t === "quiz" ? (
                      <ListChecks className="h-4 w-4" />
                    ) : t === "task" ? (
                      <CheckSquare className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    {TYPE_META[t].label}
                  </>
                )}
              </button>
            ))}
            <span className="ml-auto flex items-center gap-2">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as "week" | "day")}
                className="h-10 rounded-lg bg-white px-3 text-[13px] outline-none ring-1 ring-slate-200"
                aria-label="Chế độ xem"
              >
                <option value="week">Tuần</option>
                <option value="day">Ngày</option>
              </select>
              <button
                onClick={() => setWeekStart(addDays(weekStart, -7))}
                aria-label="Tuần trước"
                className="grid h-10 w-9 place-items-center rounded-lg bg-white text-slate-500 ring-1 ring-slate-200"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() => setWeekStart(addDays(weekStart, 7))}
                aria-label="Tuần sau"
                className="grid h-10 w-9 place-items-center rounded-lg bg-white text-slate-500 ring-1 ring-slate-200"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <span className="hidden text-[13px] font-medium text-slate-600 sm:block">
                {title}
              </span>
              <button
                onClick={() => {
                  const today = getTodayKey();
                  const now = new Date();
                  setWeekStart(mondayOf(today));
                  setSelDay(today);
                  setMiniYM({ y: now.getFullYear(), m: now.getMonth() });
                }}
                className="h-10 rounded-lg bg-white px-3.5 text-[13px] font-medium text-blue-600 ring-1 ring-blue-200 hover:bg-blue-50"
              >
                Hôm nay
              </button>
            </span>
          </div>

          {mode === "week" ? (
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200/70 bg-white">
              <div
                className="grid min-w-[760px]"
                style={{ gridTemplateColumns: "52px repeat(7, 1fr)" }}
              >
                <div className="border-b border-slate-100" />
                {weekKeys.map((k, i) => {
                  const isToday = k === todayKey;
                  const parts = k.split("-");
                  return (
                    <div
                      key={k}
                      className={`border-b border-slate-100 px-1 py-2 text-center ${
                        isToday ? "bg-blue-50/70" : ""
                      }`}
                    >
                      <p
                        className={`text-[12px] font-medium ${
                          isToday ? "text-blue-600" : "text-slate-500"
                        }`}
                      >
                        {WD[i]}
                      </p>
                      <p
                        className={`text-[12px] ${
                          isToday ? "font-bold text-blue-600" : "text-slate-400"
                        }`}
                      >
                        {parts[2]}/{parts[1]}
                      </p>
                    </div>
                  );
                })}
                <div className="relative">
                  {HOURS.map((h) => (
                    <p
                      key={h}
                      className="pr-1 text-right text-[10.5px] text-slate-400"
                      style={{ height: ROW_H }}
                    >
                      {pad(h)}:00
                    </p>
                  ))}
                </div>
                {weekKeys.map((k) => {
                  const evs = byDay.get(k) ?? [];
                  const isToday = k === todayKey;
                  return (
                    <div
                      key={k}
                      className={`relative border-l border-slate-100 ${
                        isToday ? "bg-blue-50/50" : ""
                      }`}
                      style={{ height: HOURS.length * ROW_H }}
                    >
                      {HOURS.map((h) => (
                        <span
                          key={h}
                          className="absolute inset-x-0 border-t border-slate-100"
                          style={{ top: (h - 8) * ROW_H }}
                        />
                      ))}
                      {isToday && (
                        <span
                          className="absolute inset-x-0 z-10 flex items-center gap-1"
                          style={{ top: 4 * ROW_H }}
                        >
                          <span className="h-2 w-2 rounded-full bg-red-500" />
                          <span className="h-px flex-1 bg-red-400" />
                        </span>
                      )}
                      {evs.map(block)}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mt-3 rounded-xl border border-slate-200/70 bg-white p-4">
              <h2 className="text-[15px] font-extrabold">
                Lịch ngày {selDay.split("-").reverse().join("/")}
              </h2>
              <ul className="mt-3 space-y-2.5">
                {dayList.length === 0 && (
                  <li className="rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
                    Không có sự kiện nào trong ngày này.
                  </li>
                )}
                {dayList.map((e) => {
                  const meta = TYPE_META[e.type];
                  return (
                    <li key={e.id}>
                      <button
                        onClick={() => openDetail(e)}
                        className="flex w-full items-center gap-3 rounded-xl border border-slate-200/70 p-3 text-left hover:border-blue-200 transition"
                      >
                        <span className="w-24 shrink-0 text-[12px] font-medium text-slate-500">
                          {e.start} - {e.end}
                        </span>
                        <span
                          className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${meta.bg} ${meta.text}`}
                        >
                          {e.type === "class" ? (
                            <Monitor className="h-5 w-5" />
                          ) : e.type === "assignment" ? (
                            <FileText className="h-5 w-5" />
                          ) : e.type === "quiz" ? (
                            <ListChecks className="h-5 w-5" />
                          ) : e.type === "task" ? (
                            <CheckSquare className="h-5 w-5" />
                          ) : (
                            <Sparkles className="h-5 w-5" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <b className="block truncate text-[13.5px]">{e.title}</b>
                          <span className="block text-[12px] text-slate-400">
                            {e.course} • {e.room || "Trực tuyến"}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium ${meta.bg} ${meta.text}`}
                        >
                          {meta.label}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-5">
          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-extrabold">
                {monthLabel(miniYM.y, miniYM.m)}
              </h2>
              <span className="flex gap-1">
                <button
                  onClick={() => shiftMiniMonth(-1)}
                  aria-label="Trước"
                  className="grid h-7 w-7 place-items-center rounded-lg text-blue-600 hover:bg-blue-50"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  onClick={() => shiftMiniMonth(1)}
                  aria-label="Sau"
                  className="grid h-7 w-7 place-items-center rounded-lg text-blue-600 hover:bg-blue-50"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </span>
            </div>
            <div className="mt-1 grid grid-cols-7 text-center text-[11px] font-medium text-slate-400">
              {WD_MINI.map((w) => (
                <span key={w} className="py-1">
                  {w}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 text-center text-[12.5px]">
              {miniCells.map((d, i) =>
                d === null ? (
                  <span
                    key={`e${i}`}
                    className="grid h-8 place-items-center text-slate-300"
                  />
                ) : (
                  <button
                    key={d}
                    onClick={() => {
                      const dayKey = `${miniYM.y}-${pad(miniYM.m + 1)}-${pad(d)}`;
                      setSelDay(dayKey);
                      setMode("day");
                    }}
                    className={`relative mx-auto grid h-8 w-8 place-items-center rounded-full transition ${
                      `${miniYM.y}-${pad(miniYM.m + 1)}-${pad(d)}` === todayKey
                        ? "bg-blue-600 font-bold text-white"
                        : `${miniYM.y}-${pad(miniYM.m + 1)}-${pad(d)}` === selDay
                          ? "bg-blue-100 text-blue-700 font-semibold"
                          : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {d}
                    {dotDays.has(d) && (
                      <span className="absolute bottom-1 h-1 w-1 rounded-full bg-blue-500" />
                    )}
                  </button>
                ),
              )}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-extrabold">Sự kiện sắp tới</h2>
            </div>
            <ul className="mt-3 space-y-3.5">
              {upcoming.length === 0 && (
                <li className="text-[13px] text-slate-400 py-4 text-center">
                  Không có sự kiện nào sắp tới.
                </li>
              )}
              {upcoming.map((e) => {
                const meta = TYPE_META[e.type];
                const when =
                  e.date === todayKey
                    ? "Hôm nay"
                    : e.date === addDays(todayKey, 1)
                      ? "Ngày mai"
                      : fmtDMY(e.date);
                return (
                  <li key={e.id}>
                    <button
                      onClick={() => openDetail(e)}
                      className="flex w-full gap-2.5 text-left"
                    >
                      <span
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${meta.bg} ${meta.text}`}
                      >
                        {e.type === "class" ? (
                          <Monitor className="h-5 w-5" />
                        ) : e.type === "assignment" ? (
                          <FileText className="h-5 w-5" />
                        ) : e.type === "quiz" ? (
                          <CalendarDays className="h-5 w-5" />
                        ) : e.type === "task" ? (
                          <CheckSquare className="h-5 w-5" />
                        ) : (
                          <BookOpen className="h-5 w-5" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <b className="block truncate text-[12.5px]">{e.title}</b>
                        <span className="block text-[11px] text-slate-400">
                          {when}, {e.start}
                          {e.end !== e.start && e.end !== "23:59"
                            ? ` - ${e.end}`
                            : e.end === "23:59"
                              ? " 23:59"
                              : ""}
                        </span>
                        <span className="flex items-center gap-1 text-[11px] text-slate-400">
                          <MapPin className="h-3 w-3" /> {e.room || e.course}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <h2 className="text-[15px] font-extrabold">Hiển thị trên lịch</h2>
            <ul className="mt-2.5 space-y-2.5">
              {(Object.keys(TYPE_META) as ExtendedEventType[]).map((t) => (
                <li key={t}>
                  <button
                    onClick={() => setVisible((v) => ({ ...v, [t]: !v[t] }))}
                    className="flex w-full items-center gap-2.5 text-[13px] font-medium"
                  >
                    <span
                      className={`grid h-5 w-5 place-items-center rounded-md text-[11px] font-bold text-white ${
                        visible[t] ? TYPE_META[t].check : "bg-slate-200"
                      }`}
                    >
                      {visible[t] ? "✓" : ""}
                    </span>
                    {TYPE_META[t].label}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {/* Modal Thêm / Sửa Google Calendar × Moodle cho Học sinh */}
      <CalendarEventModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEvent(null);
        }}
        role="STUDENT"
        courses={courses}
        initialEvent={editingEvent}
        presetDate={selDay}
        onSuccess={() => {
          showToast(
            editingEvent
              ? "Đã cập nhật lịch tự học"
              : "Đã thêm lịch tự học / việc cần làm",
          );
          loadData();
        }}
      />

      {/* Modal Chi tiết */}
      <CalendarEventDetailModal
        isOpen={Boolean(detailEvent)}
        event={detailEvent}
        onClose={() => setDetailEvent(null)}
        onEdit={(ev) => {
          setDetailEvent(null);
          setEditingEvent(ev);
          setModalOpen(true);
        }}
        onDeleted={(deletedId) => {
          showToast("Đã hủy mục lịch");
          setEvents((prev) => prev.filter((e) => e.id !== deletedId));
          loadData();
        }}
        onTaskToggled={(updated) => {
          showToast(
            updated.isCompleted
              ? "Đã đánh dấu hoàn thành việc cần làm"
              : "Đã đánh dấu chưa hoàn thành",
          );
          setDetailEvent(updated);
          loadData();
        }}
      />

      <Toast message={toast} />
    </StudentShell>
  );
}
