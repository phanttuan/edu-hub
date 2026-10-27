"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Plus,
  Users,
} from "lucide-react";
import TeacherShell, { Toast } from "../components/TeacherShell";
import CalendarEventModal from "../../components/calendar/CalendarEventModal";
import CalendarEventDetailModal from "../../components/calendar/CalendarEventDetailModal";
import {
  SCHEDULE_TODAY,
  scheduleClassOptions,
  scheduleCourseOptions,
  scheduleEvents,
  scheduleStatusOptions,
  scheduleTypeOptions,
} from "@/lib/mock/teacher-schedule";
import type { ScheduleItem, ScheduleKind } from "@/lib/types/teacher";
import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";
import { fetchCalendarEvents } from "@/lib/api/calendar-api";
import { fetchTeacherCourses } from "@/lib/api/course-api";

/* ---------- helpers ---------- */
const pad = (n: number) => String(n).padStart(2, "0");
const toKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const fmtDMY = (key: string) => key.split("-").reverse().join("/");
const monthLabel = (y: number, m: number) => `Tháng ${m + 1}, ${y}`;
const WD_FULL = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"];
const WD_MINI = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const KIND_MAP: Record<string, ScheduleKind> = {
  "Bài tập": "assignment",
  "Kiểm tra": "quiz",
  "Hoạt động khóa học": "class",
  "Sự kiện khác": "other",
};

const KIND_META: Record<
  ScheduleKind,
  { label: string; dot: string; pill: string; soft: string; text: string }
> = {
  assignment: {
    label: "Bài tập",
    dot: "bg-red-500",
    pill: "bg-red-50 text-red-600",
    soft: "bg-red-50",
    text: "text-red-600",
  },
  quiz: {
    label: "Kiểm tra",
    dot: "bg-purple-600",
    pill: "bg-purple-50 text-purple-700",
    soft: "bg-purple-50",
    text: "text-purple-700",
  },
  class: {
    label: "Hoạt động khóa học",
    dot: "bg-blue-500",
    pill: "bg-blue-50 text-blue-700",
    soft: "bg-blue-50",
    text: "text-blue-700",
  },
  other: {
    label: "Lịch cá nhân / Việc cần làm",
    dot: "bg-emerald-500",
    pill: "bg-emerald-50 text-emerald-700",
    soft: "bg-emerald-50",
    text: "text-emerald-700",
  },
};

const isDone = (date: string) => date < SCHEDULE_TODAY;

function timeRange(ev: ScheduleItem) {
  return ev.endTime ? `${ev.startTime} - ${ev.endTime}` : ev.startTime;
}

function downloadICS(events: DisplayEvent[]) {
  const stamp = "20260915T000000";
  const body = events
    .map((e) => {
      const d = e.date.replaceAll("-", "");
      const s = e.startTime.replace(":", "") + "00";
      const end = e.endTime
        ? e.endTime.replace(":", "") + "00"
        : `${e.startTime.slice(0, 2)}0000`;
      return [
        "BEGIN:VEVENT",
        `UID:${e.id}@edulearn`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${d}T${s}`,
        `DTEND:${d}T${end}`,
        `SUMMARY:${e.title}`,
        `DESCRIPTION:${e.classCode} - ${e.className}`,
        "END:VEVENT",
      ].join("\r\n");
    })
    .join("\r\n");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//EduLearn//Teacher Schedule//VI",
    "CALSCALE:GREGORIAN",
    body,
    "END:VCALENDAR",
  ].join("\r\n");
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "lich-giang-day.ics";
  a.click();
  URL.revokeObjectURL(url);
}

interface DisplayEvent extends ScheduleItem {
  rawEvent?: CalendarEventDto;
}

function dtoToDisplayEvent(dto: CalendarEventDto): DisplayEvent {
  const start = new Date(dto.startAt);
  const end = new Date(dto.endAt);
  const sH = String(start.getHours()).padStart(2, "0");
  const sM = String(start.getMinutes()).padStart(2, "0");
  const eH = String(end.getHours()).padStart(2, "0");
  const eM = String(end.getMinutes()).padStart(2, "0");
  const dateKey = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;

  let kind: ScheduleKind = "other";
  if (dto.sourceType === "ASSIGNMENT_DEADLINE") kind = "assignment";
  else if (dto.sourceType === "QUIZ_DEADLINE") kind = "quiz";
  else if (dto.scope === "COURSE") kind = "class";
  else kind = "other";

  const courseName = dto.course
    ? dto.course.name
    : dto.tagCourse
      ? `[Thẻ] ${dto.tagCourse.name}`
      : "Lịch cá nhân";
  const classCode = dto.course
    ? dto.course.courseCode
    : dto.tagCourse
      ? dto.tagCourse.courseCode
      : "PERSONAL";

  return {
    id: dto.id,
    title: dto.title,
    date: dateKey,
    startTime: `${sH}:${sM}`,
    endTime:
      dto.withoutDuration || start.getTime() === end.getTime()
        ? undefined
        : `${eH}:${eM}`,
    kind,
    classCode,
    className: courseName,
    courseName,
    location: dto.location ?? undefined,
    rawEvent: dto,
  };
}

type ViewMode = "month" | "week" | "day" | "list";

export default function TeacherSchedulePage() {
  const [topSearch, setTopSearch] = useState("");
  const [classCode, setClassCode] = useState("WEB301");
  const [classOpen, setClassOpen] = useState(false);
  const [courseFilter, setCourseFilter] = useState(scheduleCourseOptions[0]);
  const [typeFilter, setTypeFilter] = useState(scheduleTypeOptions[0]);
  const [statusFilter, setStatusFilter] = useState(scheduleStatusOptions[0]);
  const [view, setView] = useState<ViewMode>("month");
  const [viewYM, setViewYM] = useState({ y: 2026, m: 9 }); // Tháng 10/2026
  const [selectedKey, setSelectedKey] = useState(SCHEDULE_TODAY);

  // Real backend events & courses
  const [events, setEvents] = useState<DisplayEvent[]>([]);
  const [courses, setCourses] = useState<CalendarCourseRef[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(null);
  const [detailEvent, setDetailEvent] = useState<CalendarEventDto | null>(null);

  const [toast, setToast] = useState("");
  const timer = useRef<number | undefined>(undefined);
  const showToast = (m: string) => {
    setToast(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(""), 2500);
  };

  const loadData = async () => {
    try {
      const [apiEvents, courseListRes] = await Promise.all([
        fetchCalendarEvents().catch(() => []),
        fetchTeacherCourses({ limit: 100 }).catch(() => ({ items: [] })),
      ]);

      const courseRefs: CalendarCourseRef[] = (courseListRes?.items || []).map(
        (c: any) => ({
          id: String(c.id),
          name: c.name,
          courseCode: c.courseCode,
        }),
      );
      setCourses(courseRefs);

      const mappedApiEvents = (apiEvents || []).map(dtoToDisplayEvent);
      // Combine API events with initial mock schedule events for items that aren't in DB yet
      const apiIds = new Set(mappedApiEvents.map((e) => e.id));
      const fallbackMocks = scheduleEvents
        .filter((m) => !apiIds.has(m.id))
        .map((m) => ({ ...m, rawEvent: undefined }));
      setEvents([...mappedApiEvents, ...fallbackMocks]);
    } catch {
      setEvents(scheduleEvents);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  /* ---- lọc ---- */
  const filtered = useMemo(() => {
    const q = topSearch.trim().toLowerCase();
    let list = [...events];
    if (classCode !== "ALL") list = list.filter((e) => e.classCode === classCode);
    if (courseFilter !== "Tất cả khóa học")
      list = list.filter((e) => e.courseName === courseFilter);
    if (typeFilter !== "Tất cả loại")
      list = list.filter((e) => e.kind === KIND_MAP[typeFilter]);
    if (statusFilter === "Sắp diễn ra") list = list.filter((e) => !isDone(e.date));
    if (statusFilter === "Đã kết thúc") list = list.filter((e) => isDone(e.date));
    if (q)
      list = list.filter((e) =>
        `${e.title} ${e.classCode} ${e.className}`.toLowerCase().includes(q),
      );
    return list.sort((a, b) =>
      (a.date + a.startTime).localeCompare(b.date + b.startTime),
    );
  }, [events, classCode, courseFilter, typeFilter, statusFilter, topSearch]);

  const stats = useMemo(
    () => ({
      total: events.length,
      assignment: events.filter((e) => e.kind === "assignment").length,
      quiz: events.filter((e) => e.kind === "quiz").length,
      class: events.filter((e) => e.kind === "class").length,
    }),
    [events],
  );

  const byDate = useMemo(() => {
    const map = new Map<string, DisplayEvent[]>();
    for (const e of filtered) {
      const arr = map.get(e.date) ?? [];
      arr.push(e);
      map.set(e.date, arr);
    }
    for (const arr of map.values())
      arr.sort((a, b) => a.startTime.localeCompare(b.startTime));
    return map;
  }, [filtered]);

  const selParts = selectedKey.split("-").map(Number);
  const selY = selParts[0];
  const selM = selParts[1] - 1;
  const selD = selParts[2];
  const dayEvents = byDate.get(selectedKey) ?? [];
  const upcoming = filtered
    .filter(
      (e) =>
        e.date + e.startTime >= selectedKey + "00:00" && e.date !== selectedKey,
    )
    .slice(0, 3);

  /* ---- lưới tháng ---- */
  const monthCells = useMemo(() => {
    const { y, m } = viewYM;
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7; // Thứ 2 đầu tuần
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const daysInPrev = new Date(y, m, 0).getDate();
    const cells: { key: string; day: number; inMonth: boolean }[] = [];
    for (let i = lead - 1; i >= 0; i--) {
      const d = daysInPrev - i;
      const pm = m === 0 ? 11 : m - 1;
      const py = m === 0 ? y - 1 : y;
      cells.push({ key: toKey(py, pm, d), day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++)
      cells.push({ key: toKey(y, m, d), day: d, inMonth: true });
    let nd = 1;
    while (cells.length % 7 !== 0) {
      const nm = m === 11 ? 0 : m + 1;
      const ny = m === 11 ? y + 1 : y;
      cells.push({ key: toKey(ny, nm, nd), day: nd, inMonth: false });
      nd++;
    }
    return cells;
  }, [viewYM]);

  /* ---- tuần chứa ngày chọn ---- */
  const weekKeys = useMemo(() => {
    const base = new Date(selY, selM, selD);
    const monday = new Date(base);
    monday.setDate(base.getDate() - ((base.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      return toKey(d.getFullYear(), d.getMonth(), d.getDate());
    });
  }, [selY, selM, selD]);

  const shift = (dir: 1 | -1) => {
    if (view === "month")
      setViewYM((v) => ({
        y: v.m + dir < 0 ? v.y - 1 : v.m + dir > 11 ? v.y + 1 : v.y,
        m: (v.m + dir + 12) % 12,
      }));
    else if (view === "week" || view === "day") {
      const step = view === "week" ? 7 * dir : dir;
      const d = new Date(selY, selM, selD + step);
      const key = toKey(d.getFullYear(), d.getMonth(), d.getDate());
      setSelectedKey(key);
      setViewYM({ y: d.getFullYear(), m: d.getMonth() });
    }
  };
  const goToday = () => {
    setSelectedKey(SCHEDULE_TODAY);
    setViewYM({ y: 2026, m: 9 });
  };
  const pickDate = (key: string) => {
    setSelectedKey(key);
    const [y, m] = key.split("-").map(Number);
    setViewYM({ y, m: m - 1 });
  };

  const openEventDetail = (e: DisplayEvent) => {
    if (e.rawEvent) {
      setDetailEvent(e.rawEvent);
    } else {
      // Mock event conversion
      setDetailEvent({
        id: e.id,
        title: e.title,
        description: null,
        location: e.location ?? null,
        scope: e.kind === "class" ? "COURSE" : "PERSONAL",
        itemType: "EVENT",
        isCompleted: false,
        startAt: new Date(`${e.date}T${e.startTime}:00`).toISOString(),
        endAt: new Date(`${e.date}T${e.endTime || e.startTime}:00`).toISOString(),
        withoutDuration: !e.endTime,
        sourceType:
          e.kind === "assignment"
            ? "ASSIGNMENT_DEADLINE"
            : e.kind === "quiz"
              ? "QUIZ_DEADLINE"
              : "MANUAL",
        sourceId: null,
        courseId: null,
        course: { id: "1", name: e.className, courseCode: e.classCode },
        tagCourseId: null,
        tagCourse: null,
        createdBy: "10",
        canEdit: e.kind === "class" || e.kind === "other",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const clsOpt =
    scheduleClassOptions.find((o) => o.code === classCode) ??
    scheduleClassOptions[0];

  const viewTitle =
    view === "month"
      ? monthLabel(viewYM.y, viewYM.m)
      : view === "week"
        ? `Tuần ${fmtDMY(weekKeys[0])} - ${fmtDMY(weekKeys[6])}`
        : view === "day"
          ? fmtDMY(selectedKey)
          : "Danh sách sự kiện";

  const statCards = [
    {
      label: "Tổng sự kiện",
      value: stats.total,
      icon: CalendarDays,
      cls: "bg-blue-50 text-blue-600",
    },
    {
      label: "Hạn nộp bài tập",
      value: stats.assignment,
      icon: FileText,
      cls: "bg-red-50 text-red-500",
    },
    {
      label: "Hạn kiểm tra",
      value: stats.quiz,
      icon: FileText,
      cls: "bg-purple-50 text-purple-600",
    },
    {
      label: "Hoạt động khóa học",
      value: stats.class,
      icon: Users,
      cls: "bg-blue-50 text-blue-500",
    },
  ];

  const pill = (e: DisplayEvent) => {
    const meta = KIND_META[e.kind];
    return (
      <span
        key={e.id}
        role="button"
        tabIndex={0}
        onClick={(ev) => {
          ev.stopPropagation();
          openEventDetail(e);
        }}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            ev.stopPropagation();
            openEventDetail(e);
          }
        }}
        className={`block w-full cursor-pointer truncate rounded-md px-1.5 py-1 text-left text-[11px] leading-tight transition hover:brightness-95 ${meta.soft} ${meta.text}`}
      >
        <span className="flex items-center gap-1 font-medium">
          <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
          <span className="truncate">{e.title}</span>
        </span>
        <span className="mt-0.5 block pl-2.5 text-[10.5px] opacity-80">
          {timeRange(e)}
        </span>
      </span>
    );
  };

  return (
    <TeacherShell
      activeId="schedule"
      searchPlaceholder="Tìm kiếm học sinh, khóa học, bài tập, kiểm tra..."
      searchValue={topSearch}
      onSearchChange={setTopSearch}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight">Lịch</h1>
          <p className="mt-0.5 text-[14px] text-slate-500">
            Xem và quản lý các sự kiện, thời hạn của bài tập, kiểm tra và các hoạt
            động khóa học
          </p>
        </div>
        <div className="flex gap-2.5">
          <button
            onClick={() => {
              downloadICS(filtered);
              showToast(`Đã xuất ${filtered.length} sự kiện (ICS)`);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-4 py-2.5 text-[13.5px] font-semibold text-blue-600 hover:bg-blue-50"
          >
            <Download className="h-4 w-4" /> Xuất lịch (ICS)
          </button>
          <button
            onClick={() => {
              setEditingEvent(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-[13.5px] font-semibold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> Thêm sự kiện / việc cần làm
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statCards.map((s) => (
          <div
            key={s.label}
            className="flex items-center gap-3 rounded-xl border border-slate-200/70 bg-white p-4"
          >
            <span
              className={`grid h-12 w-12 place-items-center rounded-xl ${s.cls}`}
            >
              <s.icon className="h-6 w-6" />
            </span>
            <span>
              <span className="block text-[13px] text-slate-500">{s.label}</span>
              <span className="block text-[22px] font-extrabold">{s.value}</span>
            </span>
          </div>
        ))}
      </div>

      {/* Bộ lọc */}
      <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200/70 bg-white p-4 sm:grid-cols-2 xl:grid-cols-4">
        <span className="relative block">
          <span className="mb-1 block text-[12.5px] text-slate-500">Khóa học</span>
          <button
            onClick={() => setClassOpen((v) => !v)}
            className="flex w-full items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-2 text-left hover:border-blue-300"
          >
            <span className="grid h-9 w-12 shrink-0 place-items-center rounded-md bg-gradient-to-br from-amber-100 to-stone-300 text-lg">
              💻
            </span>
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[13px]">{clsOpt.name}</b>
              <span className="block truncate text-[11.5px] text-slate-400">
                {clsOpt.code === "ALL" ? "Mọi khóa học" : clsOpt.desc}
              </span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          </button>
          {classOpen && (
            <button
              type="button"
              aria-label="Đóng menu"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                setClassOpen(false);
              }}
              className="fixed inset-0 z-10 cursor-default"
            />
          )}
          {classOpen && (
            <span className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
              {scheduleClassOptions.map((o) => (
                <button
                  key={o.code}
                  onClick={() => {
                    setClassCode(o.code);
                    setClassOpen(false);
                  }}
                  className={`block w-full px-3.5 py-2 text-left hover:bg-slate-50 ${
                    o.code === classCode ? "bg-blue-50/60" : ""
                  }`}
                >
                  <span
                    className={`block text-[13px] font-bold ${
                      o.code === classCode ? "text-blue-700" : "text-slate-700"
                    }`}
                  >
                    {o.name}
                  </span>
                  {o.desc && (
                    <span className="block text-[11.5px] text-slate-400">
                      {o.desc}
                    </span>
                  )}
                </button>
              ))}
            </span>
          )}
        </span>
        {(
          [
            ["Khóa học", courseFilter, setCourseFilter, scheduleCourseOptions],
            ["Loại sự kiện", typeFilter, setTypeFilter, scheduleTypeOptions],
            ["Trạng thái", statusFilter, setStatusFilter, scheduleStatusOptions],
          ] as const
        ).map(([label, value, set, options]) => (
          <label key={label} className="block text-[12.5px] text-slate-500">
            <span className="mb-1 block">{label}</span>
            <select
              value={value}
              onChange={(e) => set(e.target.value)}
              className="h-[58px] w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-700 outline-none"
            >
              {options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        {/* Lịch chính */}
        <section className="min-w-0 rounded-xl border border-slate-200/70 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1">
              <button
                onClick={() => shift(-1)}
                aria-label="Trước"
                className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() => shift(1)}
                aria-label="Sau"
                className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </span>
            <button
              onClick={goToday}
              className="rounded-lg border border-slate-200 px-3.5 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
            >
              Hôm nay
            </button>
            <h2 className="ml-1 text-[17px] font-extrabold">{viewTitle}</h2>
            <span className="ml-auto flex overflow-hidden rounded-lg border border-slate-200">
              {(["month", "week", "day", "list"] as ViewMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setView(m)}
                  className={`px-3.5 py-2 text-[13px] font-medium transition ${
                    view === m
                      ? "bg-blue-600 text-white"
                      : "bg-white text-slate-500 hover:bg-slate-50"
                  }`}
                >
                  {m === "month"
                    ? "Tháng"
                    : m === "week"
                      ? "Tuần"
                      : m === "day"
                        ? "Ngày"
                        : "Danh sách"}
                </button>
              ))}
            </span>
          </div>

          {view === "month" && (
            <div className="mt-3 overflow-hidden rounded-xl border border-slate-200/80">
              <div className="grid grid-cols-7 bg-white">
                {WD_FULL.map((w) => (
                  <span
                    key={w}
                    className="border-b border-slate-200/80 px-2 py-2.5 text-center text-[12.5px] font-medium text-slate-500"
                  >
                    {w}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {monthCells.map((c) => {
                  const evs = byDate.get(c.key) ?? [];
                  const isSel = c.key === selectedKey;
                  return (
                    <button
                      key={c.key}
                      onClick={() => pickDate(c.key)}
                      className={`min-h-[96px] border-b border-r border-slate-100 p-1.5 text-left align-top transition last:border-r-0 hover:bg-blue-50/40 [&:nth-child(7n)]:border-r-0 ${
                        isSel
                          ? "bg-blue-50/70"
                          : c.inMonth
                            ? "bg-white"
                            : "bg-slate-50/60"
                      }`}
                    >
                      <span
                        className={`inline-grid h-6 min-w-6 place-items-center rounded-md px-1 text-[12px] font-medium ${
                          isSel
                            ? "bg-blue-600 font-bold text-white"
                            : c.inMonth
                              ? "text-slate-600"
                              : "text-slate-300"
                        }`}
                      >
                        {c.day}
                      </span>
                      <span className="mt-1 space-y-1">
                        {evs.slice(0, 2).map((e) => pill(e))}
                        {evs.length > 2 && (
                          <span
                            onClick={(ev) => {
                              ev.stopPropagation();
                              pickDate(c.key);
                              setView("day");
                            }}
                            className="block cursor-pointer px-1.5 text-[11px] font-medium text-blue-600 hover:underline"
                          >
                            +{evs.length - 2} nữa
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 px-3 py-3 text-[12.5px] text-slate-500">
                {(Object.keys(KIND_META) as ScheduleKind[]).map((k) => (
                  <span key={k} className="flex items-center gap-1.5">
                    <span className={`h-2.5 w-2.5 rounded-full ${KIND_META[k].dot}`} />{" "}
                    {KIND_META[k].label}
                  </span>
                ))}
              </div>
            </div>
          )}

          {view === "week" && (
            <div className="mt-3 overflow-hidden rounded-xl border border-slate-200/80">
              <div className="grid grid-cols-7 bg-white">
                {weekKeys.map((k, i) => {
                  const [y, m, d] = k.split("-").map(Number);
                  const isSel = k === selectedKey;
                  return (
                    <button
                      key={k}
                      onClick={() => pickDate(k)}
                      className={`border-b border-slate-200/80 px-2 py-2 text-center transition hover:bg-slate-50 ${
                        isSel ? "bg-blue-50" : ""
                      }`}
                    >
                      <span className="block text-[11.5px] text-slate-400">
                        {WD_FULL[i]}
                      </span>
                      <span
                        className={`inline-grid h-7 w-7 place-items-center rounded-full text-[13px] font-bold ${
                          isSel ? "bg-blue-600 text-white" : "text-slate-700"
                        }`}
                      >
                        {d}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="grid min-h-[300px] grid-cols-7 divide-x divide-slate-100 bg-white">
                {weekKeys.map((k) => {
                  const evs = byDate.get(k) ?? [];
                  return (
                    <div key={k} className="p-1.5 space-y-1">
                      {evs.map((e) => pill(e))}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {view === "day" && (
            <div className="mt-3 rounded-xl border border-slate-200/80 p-4">
              <h3 className="text-sm font-bold text-slate-800">
                Sự kiện ngày {fmtDMY(selectedKey)}
              </h3>
              <div className="mt-3 space-y-2">
                {dayEvents.length === 0 && (
                  <p className="py-8 text-center text-xs text-slate-400">
                    Không có sự kiện nào trong ngày này.
                  </p>
                )}
                {dayEvents.map((e) => pill(e))}
              </div>
            </div>
          )}

          {view === "list" && (
            <div className="mt-3 space-y-2">
              {filtered.length === 0 && (
                <p className="py-8 text-center text-xs text-slate-400">
                  Không tìm thấy sự kiện nào.
                </p>
              )}
              {filtered.map((e) => (
                <div
                  key={e.id}
                  onClick={() => openEventDetail(e)}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 p-3 hover:bg-slate-50 transition"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${KIND_META[e.kind].dot}`}
                    />
                    <div>
                      <h4 className="text-sm font-bold text-slate-800">{e.title}</h4>
                      <p className="text-xs text-slate-500">
                        {fmtDMY(e.date)} • {timeRange(e)} • {e.className}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs font-semibold ${KIND_META[e.kind].pill}`}
                  >
                    {KIND_META[e.kind].label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Cột phải: Mini calendar & Sự kiện hôm nay */}
        <div className="space-y-4">
          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold">
                {monthLabel(viewYM.y, viewYM.m)}
              </h2>
              <span className="flex gap-1">
                <button
                  onClick={() => shift(-1)}
                  className="grid h-7 w-7 place-items-center rounded-md border border-slate-200 hover:bg-slate-50 text-slate-600"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => shift(1)}
                  className="grid h-7 w-7 place-items-center rounded-md border border-slate-200 hover:bg-slate-50 text-slate-600"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </span>
            </div>
            <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs">
              {WD_MINI.map((w) => (
                <span key={w} className="font-semibold text-slate-400 py-1">
                  {w}
                </span>
              ))}
              {monthCells.map((c) => {
                const isSel = c.key === selectedKey;
                const hasEv = (byDate.get(c.key) ?? []).length > 0;
                return (
                  <button
                    key={c.key}
                    onClick={() => pickDate(c.key)}
                    className={`relative py-1.5 rounded-lg text-xs font-medium transition ${
                      isSel
                        ? "bg-blue-600 text-white font-bold"
                        : c.inMonth
                          ? "text-slate-700 hover:bg-slate-100"
                          : "text-slate-300"
                    }`}
                  >
                    {c.day}
                    {hasEv && !isSel && (
                      <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-blue-600" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200/70 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold">Sự kiện trong ngày</h2>
              <span className="text-[12px] text-blue-600">
                {fmtDMY(selectedKey)}
              </span>
            </div>
            <ul className="mt-3 space-y-3">
              {dayEvents.length === 0 && (
                <li className="text-[13px] text-slate-400">Không có sự kiện nào.</li>
              )}
              {dayEvents.map((e) => {
                const meta = KIND_META[e.kind];
                return (
                  <li key={e.id}>
                    <button
                      onClick={() => openEventDetail(e)}
                      className="flex w-full items-start gap-2.5 text-left"
                    >
                      <span
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${meta.soft} ${meta.text}`}
                      >
                        {e.kind === "class" ? (
                          <Users className="h-5 w-5" />
                        ) : e.kind === "other" ? (
                          <CalendarPlus className="h-5 w-5" />
                        ) : (
                          <FileText className="h-5 w-5" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2">
                          <b className="text-[13px] leading-snug">{e.title}</b>
                          <span className="shrink-0 text-[11.5px] text-slate-400">
                            {e.startTime}
                            {e.endTime ? ` - ${e.endTime}` : ""}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] text-slate-400">
                          {e.className}
                        </span>
                        <span
                          className={`mt-1 inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-medium ${meta.pill}`}
                        >
                          {meta.label}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>

      {/* Modal Thêm / Sửa Google Calendar × Moodle */}
      <CalendarEventModal
        isOpen={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEvent(null);
        }}
        role="TEACHER"
        courses={courses}
        initialEvent={editingEvent}
        presetDate={selectedKey}
        onSuccess={(saved) => {
          showToast(editingEvent ? "Đã cập nhật sự kiện" : "Đã tạo sự kiện mới");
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
          showToast("Đã hủy sự kiện");
          setEvents((prev) => prev.filter((e) => e.id !== deletedId));
          loadData();
        }}
        onTaskToggled={(updated) => {
          showToast(
            updated.isCompleted
              ? "Đã đánh dấu hoàn thành"
              : "Đã đánh dấu chưa hoàn thành",
          );
          setDetailEvent(updated);
          loadData();
        }}
      />

      <Toast message={toast} />
    </TeacherShell>
  );
}
