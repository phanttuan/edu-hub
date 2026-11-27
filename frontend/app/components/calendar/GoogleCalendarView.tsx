"use client";


import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  ClipboardList,
  Clock,
  ListChecks,
  Loader2,
  MapPin,
  Plus,
  Search,
  Users,
  User,
} from "lucide-react";
import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";
import { fetchCalendarEvent, fetchCalendarEvents, updateCalendarEvent } from "@/lib/api/calendar-api";
import { toast } from "@/app/components/common/Toast";
import CalendarEventModal, { type CalendarDraftPayload } from "./CalendarEventModal";
import CalendarEventDetailModal from "./CalendarEventDetailModal";
import { calendarCourseLabel, deadlineActionLabel, eventSpan, pad, toKey } from "./calendar-helpers";

interface GoogleCalendarViewProps {
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
  isLoadingCourses?: boolean;
  externalSearchQuery?: string;
  /** Mở sẵn một sự kiện (vd. bấm thông báo "Sự kiện mới"): chuyển tới ngày của nó và hiện chi tiết */
  focusEventId?: string | null;
  /** Gọi sau khi đã xử lý focusEventId (để trang xóa tham số khỏi URL) */
  onFocusHandled?: () => void;
}

// =============================================================================
// Phân loại mục lịch theo kiểu Moodle: mỗi loại một màu cố định, dễ nhận biết
// =============================================================================

type EventKind = "ASSIGNMENT" | "QUIZ" | "COURSE" | "PERSONAL" | "TASK";

const KIND_META: Record<EventKind, { label: string; dot: string; chip: string; icon: typeof CalendarDays }> = {
  ASSIGNMENT: { label: "Bài tập", dot: "bg-rose-500", chip: "bg-rose-50 text-rose-700 hover:bg-rose-100", icon: ClipboardList },
  QUIZ: { label: "Đề kiểm tra", dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700 hover:bg-violet-100", icon: ListChecks },
  COURSE: { label: "Sự kiện khóa học", dot: "bg-brand", chip: "bg-blue-50 text-brand hover:bg-blue-100", icon: Users },
  PERSONAL: { label: "Sự kiện cá nhân", dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100", icon: User },
  TASK: { label: "Việc cần làm", dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800 hover:bg-amber-100", icon: CheckCircle2 },
};
const KIND_ORDER: EventKind[] = ["ASSIGNMENT", "QUIZ", "COURSE", "PERSONAL", "TASK"];

function kindOf(evt: CalendarEventDto): EventKind {
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return "ASSIGNMENT";
  if (evt.sourceType === "QUIZ_DEADLINE") return "QUIZ";
  if (evt.scope === "COURSE") return "COURSE";
  return evt.itemType === "TASK" ? "TASK" : "PERSONAL";
}

const WEEKDAY_LONG = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const WEEKDAY_HEAD = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

const fmtTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmtDayLong = (d: Date) => `${WEEKDAY_LONG[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

/** Một lần xuất hiện của sự kiện trong một ngày: cả sự kiện / ngày bắt đầu / ngày kết thúc (sự kiện nhiều ngày) */
type Occurrence = { evt: CalendarEventDto; part: "single" | "start" | "middle" | "end" };

/** Mốc thời gian của một lần xuất hiện: ngày bắt đầu → lúc bắt đầu (hạn nộp: lúc mở), ngày kết thúc → lúc kết thúc */
const occurrenceDate = (o: Occurrence) => {
  const span = eventSpan(o.evt);
  return o.part === "start" ? span.start : o.part === "end" ? span.end : o.part === "middle" ? span.start : new Date(o.evt.startAt);
};
const occurrenceTime = (o: Occurrence) => occurrenceDate(o).getTime();

/** Nhãn giờ của một lần xuất hiện */
function occurrenceTimeLabel(o: Occurrence): string {
  if (o.part === "start") return `Bắt đầu ${fmtTime(occurrenceDate(o))}`;
  if (o.part === "end") return `Kết thúc ${fmtTime(occurrenceDate(o))}`;
  if (o.part === "middle") return "Cả ngày";
  return timeLabel(o.evt);
}

/** Học viên đã hoàn thành hoạt động của hạn nộp (đã nộp bài / đã có lượt làm đề) */
function isDone(evt: CalendarEventDto): boolean {
  const my = evt.activity?.my;
  if (!my) return false;
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return my.state === "SUBMITTED" || my.state === "GRADED";
  return my.state === "ATTEMPTED";
}

/**
 * Việc người xem còn phải làm: việc cần làm chưa xong, hoặc hạn nộp còn mở mà học viên chưa nộp / chưa làm.
 * Giáo viên không có tình trạng cá nhân (activity.my) nên hạn nộp không tính là việc của giáo viên.
 */
function isPendingWork(evt: CalendarEventDto): boolean {
  if (evt.itemType === "TASK") return !evt.isCompleted;
  if (evt.sourceType === "MANUAL" || evt.sourceStatus === "CLOSED") return false;
  return Boolean(evt.activity?.my) && !isDone(evt);
}

/** Nhãn tình trạng ngắn cho học viên (hiện cạnh hạn nộp ở mốc thời gian / danh sách ngày) */
function doneLabel(evt: CalendarEventDto): string | null {
  const my = evt.activity?.my;
  if (!my) return null;
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") {
    if (my.state === "GRADED") return "Đã chấm";
    if (my.state === "SUBMITTED") return my.isLate ? "Đã nộp trễ" : "Đã nộp";
    return null;
  }
  if (my.inProgress) return "Đang làm dở";
  if (my.state === "ATTEMPTED") return `Đã làm ${my.attemptsUsed}/${evt.activity?.maxAttempts ?? "?"}`;
  return null;
}

/** Tiêu đề hiển thị trong danh sách: bỏ tiền tố "Hạn nộp: / Hạn làm bài:" (màu + dòng phụ đã cho biết loại) */
const displayTitle = (evt: CalendarEventDto) => evt.activity?.title ?? evt.title.replace(/^Hạn (nộp|làm bài): /, "");

function timeLabel(evt: CalendarEventDto): string {
  const s = new Date(evt.startAt);
  const e = new Date(evt.endAt);
  if (evt.withoutDuration || s.getTime() === e.getTime()) return fmtTime(s);
  return toKey(s) === toKey(e) ? `${fmtTime(s)} – ${fmtTime(e)}` : `${fmtTime(s)} – ${fmtTime(e)} ${pad(e.getDate())}/${pad(e.getMonth() + 1)}`;
}

/** Lưới tháng bắt đầu từ Thứ hai (theo thói quen lịch Việt Nam / Moodle) */
function buildMonthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month, 1 - lead);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    return { date, key: toKey(date), inMonth: date.getMonth() === month };
  });
}

type TimelineRange = "7" | "30" | "90" | "OVERDUE";
type TimelineSort = "DATE" | "COURSE";

const RANGE_LABEL: Record<TimelineRange, string> = {
  "7": "7 ngày tới",
  "30": "30 ngày tới",
  "90": "3 tháng tới",
  OVERDUE: "Quá hạn",
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Nhãn múi giờ của trình duyệt, vd. "GMT+7" — tính sau khi gắn vào trang để không lệch với bản dựng phía máy chủ */
function TimeZoneNote() {
  const [label, setLabel] = useState("");
  useEffect(() => {
    queueMicrotask(() => {
      const offset = -new Date().getTimezoneOffset();
      const h = Math.trunc(Math.abs(offset) / 60);
      const m = Math.abs(offset) % 60;
      const gmt = `GMT${offset >= 0 ? "+" : "-"}${h}${m ? `:${pad(m)}` : ""}`;
      setLabel(offset === 420 ? `${gmt} (giờ Việt Nam)` : `${gmt} — khác giờ Việt Nam (GMT+7) ghi trong nội dung thông báo`);
    });
  }, []);
  if (!label) return null;
  return <p className="px-5 pt-2 text-[11.5px] text-slate-500">Giờ hiển thị theo múi giờ của bạn: {label}</p>;
}

export default function GoogleCalendarView({
  role,
  courses,
  isLoadingCourses = false,
  externalSearchQuery = "",
  focusEventId = null,
  onFocusHandled,
}: GoogleCalendarViewProps) {
  // ---------------- Bộ lọc chung ----------------
  const [courseFilter, setCourseFilter] = useState<string>("ALL");
  const [hiddenKinds, setHiddenKinds] = useState<Set<EventKind>>(() => new Set());
  const [reloadKey, setReloadKey] = useState(0);

  const matchesFilters = useCallback(
    (evt: CalendarEventDto, search: string) => {
      if (hiddenKinds.has(kindOf(evt))) return false;
      if (courseFilter !== "ALL") {
        // Lọc theo khóa học: sự kiện / hạn của khóa + lịch cá nhân gắn thẻ khóa đó
        if (evt.courseId !== courseFilter && evt.tagCourseId !== courseFilter) return false;
      }
      const q = search.trim().toLowerCase();
      if (q) {
        const hay = `${evt.title} ${evt.description ?? ""} ${evt.location ?? ""} ${evt.course?.name ?? ""} ${evt.course?.courseCode ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    },
    [courseFilter, hiddenKinds],
  );

  // ---------------- Mốc thời gian ----------------
  const [range, setRange] = useState<TimelineRange>("30");
  const [sort, setSort] = useState<TimelineSort>("DATE");
  const [timelineSearch, setTimelineSearch] = useState("");
  const [timelineEvents, setTimelineEvents] = useState<CalendarEventDto[]>([]);
  const [timelineLoading, setTimelineLoading] = useState(true);
  const [timelineNow, setTimelineNow] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        const now = Date.now();
        if (active) {
          setTimelineLoading(true);
          setTimelineNow(now);
        }
        // Sắp tới: lấy từ đầu ngày hôm nay để việc của hôm nay đã qua giờ mà chưa xong vẫn được nhắc
        const startOfToday = new Date(now);
        startOfToday.setHours(0, 0, 0, 0);
        const from = range === "OVERDUE" ? new Date(now - 30 * DAY_MS) : startOfToday;
        const to = range === "OVERDUE" ? new Date(now) : new Date(now + Number(range) * DAY_MS);
        // Làm tròn tới phút: hai lần gọi cách nhau vài ms (StrictMode / đổi bộ lọc) cùng URL → dùng chung bộ đệm
        from.setSeconds(0, 0);
        to.setSeconds(0, 0);
        return fetchCalendarEvents({ from: from.toISOString(), to: to.toISOString() });
      })
      .then((data) => {
        if (active) setTimelineEvents(data);
      })
      .catch(() => {
        if (active) setTimelineEvents([]);
      })
      .finally(() => {
        if (active) setTimelineLoading(false);
      });
    return () => {
      active = false;
    };
  }, [range, reloadKey]);

  const timelineItems = useMemo(() => {
    const search = timelineSearch || externalSearchQuery;
    return timelineEvents
      .filter((evt) => {
        if (!matchesFilters(evt, search)) return false;
        // Mốc thời gian chỉ liệt kê việc còn phải làm: bỏ việc đã xong
        if (evt.itemType === "TASK" && evt.isCompleted) return false;
        const start = new Date(evt.startAt).getTime();
        if (range === "OVERDUE") {
          // Quá hạn: hạn nộp / hạn kiểm tra còn mở mà học viên CHƯA nộp / chưa làm, và việc cần làm chưa xong đã qua giờ
          const isDeadline = evt.sourceType !== "MANUAL";
          if (isDeadline && (evt.sourceStatus === "CLOSED" || isDone(evt))) return false;
          return (isDeadline || evt.itemType === "TASK") && start < timelineNow;
        }
        // Máy chủ trả cả hoạt động MỞ trong khoảng → mốc thời gian chỉ giữ hạn chót nằm trong khoảng đã chọn
        if (evt.sourceType !== "MANUAL" && new Date(evt.endAt).getTime() > timelineNow + Number(range) * DAY_MS) return false;
        if (new Date(evt.endAt).getTime() >= timelineNow) return true;
        // Việc của hôm nay đã qua giờ: chỉ giữ thứ còn phải làm (việc chưa xong, hạn nộp chưa nộp)
        return isPendingWork(evt);
      })
      .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime());
  }, [timelineEvents, timelineSearch, externalSearchQuery, matchesFilters, range, timelineNow]);

  const timelineGroups = useMemo(() => {
    const groups = new Map<string, { label: string; items: CalendarEventDto[] }>();
    for (const evt of timelineItems) {
      const key =
        sort === "DATE"
          ? toKey(new Date(evt.startAt))
          : evt.course?.id ?? evt.tagCourse?.id ?? "personal";
      const label =
        sort === "DATE"
          ? fmtDayLong(new Date(evt.startAt))
          : evt.course
            ? calendarCourseLabel(evt.course)
            : evt.tagCourse
              ? calendarCourseLabel(evt.tagCourse)
              : "Cá nhân";
      const g = groups.get(key) ?? { label, items: [] };
      g.items.push(evt);
      groups.set(key, g);
    }
    return [...groups.values()];
  }, [timelineItems, sort]);

  // ---------------- Lịch tháng ----------------
  const [viewMonth, setViewMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedKey, setSelectedKey] = useState(() => toKey(new Date()));
  const [todayKey] = useState(() => toKey(new Date()));
  const [monthEvents, setMonthEvents] = useState<CalendarEventDto[]>([]);
  const [monthLoading, setMonthLoading] = useState(true);
  const [monthError, setMonthError] = useState("");

  const cells = useMemo(() => buildMonthGrid(viewMonth.getFullYear(), viewMonth.getMonth()), [viewMonth]);

  useEffect(() => {
    let active = true;
    const first = cells[0].date;
    const last = new Date(cells[cells.length - 1].date);
    last.setHours(23, 59, 59, 999);
    Promise.resolve()
      .then(() => {
        if (active) {
          setMonthLoading(true);
          setMonthError("");
        }
        return fetchCalendarEvents({ from: first.toISOString(), to: last.toISOString() });
      })
      .then((data) => {
        if (active) setMonthEvents(data);
      })
      .catch((err) => {
        // Hiện đúng lý do của máy chủ (vd. khoảng ngày có quá nhiều sự kiện — CS-37)
        if (active) setMonthError(err instanceof Error && err.message ? err.message : "Không thể tải lịch. Vui lòng thử lại.");
      })
      .finally(() => {
        if (active) setMonthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [cells, reloadKey]);

  // Mỗi mục xuất hiện ở ngày bắt đầu; mục kéo dài sang ngày khác xuất hiện thêm ở ngày kết thúc (gắn nhãn).
  // Bài tập / đề kiểm tra: ngày mở = "Bắt đầu", hạn chót = "Kết thúc".
  const eventsByDay = useMemo(() => {
    const map = new Map<string, Occurrence[]>();
    const push = (key: string, occ: Occurrence) => map.set(key, [...(map.get(key) ?? []), occ]);
    for (const evt of monthEvents) {
      if (!matchesFilters(evt, externalSearchQuery)) continue;
      const span = eventSpan(evt);
      if (!span.multiDay) {
        push(toKey(new Date(evt.startAt)), { evt, part: "single" });
      } else {
        push(toKey(span.start), { evt, part: "start" });
        // CS-37: sự kiện nhiều ngày hiện ở MỌI ngày nó diễn ra (không chỉ ngày đầu và ngày cuối).
        // Hạn bài tập / đề kiểm tra (mở → hạn chót, có thể kéo dài cả tháng) chỉ đánh dấu ngày mở và hạn chót như Moodle.
        if (evt.sourceType === "MANUAL") {
          const day = new Date(span.start.getFullYear(), span.start.getMonth(), span.start.getDate() + 1);
          const endKey = toKey(span.end);
          for (let guard = 0; toKey(day) !== endKey && day < span.end && guard < 370; guard++) {
            push(toKey(day), { evt, part: "middle" });
            day.setDate(day.getDate() + 1);
          }
        }
        push(toKey(span.end), { evt, part: "end" });
      }
    }
    map.forEach((list) => list.sort((a, b) => occurrenceTime(a) - occurrenceTime(b)));
    return map;
  }, [monthEvents, matchesFilters, externalSearchQuery]);

  const selectedDate = useMemo(() => {
    const [y, m, d] = selectedKey.split("-").map(Number);
    return new Date(y, m - 1, d);
  }, [selectedKey]);
  const selectedEvents = eventsByDay.get(selectedKey) ?? [];

  const shiftMonth = (delta: number) => setViewMonth((m) => new Date(m.getFullYear(), m.getMonth() + delta, 1));
  const goToday = () => {
    const d = new Date();
    setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setSelectedKey(toKey(d));
  };

  // ---------------- Chi tiết / tạo / sửa ----------------
  const [detailEvent, setDetailEvent] = useState<CalendarEventDto | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventDto | null>(null);
  const [draft, setDraft] = useState<CalendarDraftPayload | null>(null);

  const openDetail = (evt: CalendarEventDto) => setDetailEvent(evt);

  // Mở từ thông báo: tải sự kiện theo id → nhảy tới tháng / ngày của nó và mở chi tiết
  useEffect(() => {
    if (!focusEventId) return;
    let active = true;
    fetchCalendarEvent(focusEventId)
      .then((evt) => {
        if (!active) return;
        const d = new Date(evt.startAt);
        setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
        setSelectedKey(toKey(d));
        setDetailEvent(evt);
      })
      .catch(() => {
        if (active) toast.info("Sự kiện không còn khả dụng", "Sự kiện có thể đã bị xóa hoặc bạn không còn quyền xem.");
      })
      .finally(() => {
        if (active) onFocusHandled?.();
      });
    return () => {
      active = false;
    };
  }, [focusEventId, onFocusHandled]);

  const openCreate = (date?: Date) => {
    const d = date ?? selectedDate;
    const dateStr = toKey(d);
    setEditingEvent(null);
    setDraft({
      startDate: dateStr,
      endDate: dateStr,
      startTime: "08:00",
      endTime: "09:00",
      ...(courseFilter !== "ALL"
        ? role === "TEACHER"
          ? { scope: "COURSE" as const, courseId: courseFilter }
          : { tagCourseId: courseFilter }
        : {}),
    });
    setFormOpen(true);
  };

  const refresh = () => setReloadKey((k) => k + 1);

  const toggleTask = async (evt: CalendarEventDto) => {
    if (!evt.canEdit || evt.itemType !== "TASK") return;
    const next = !evt.isCompleted;
    const patch = (list: CalendarEventDto[]) => list.map((e) => (e.id === evt.id ? { ...e, isCompleted: next } : e));
    setTimelineEvents(patch);
    setMonthEvents(patch);
    try {
      await updateCalendarEvent(evt.id, { isCompleted: next });
    } catch {
      refresh();
    }
  };

  const activityHref = useCallback(
    (evt: CalendarEventDto): string | null => {
      if (!evt.courseId || !evt.sourceId) return null;
      const base = role === "TEACHER" ? "/teacher/content/courses" : "/student/content/courses";
      if (evt.sourceType === "ASSIGNMENT_DEADLINE") return `${base}/${evt.courseId}/assignments/${evt.sourceId}`;
      if (evt.sourceType === "QUIZ_DEADLINE") return `${base}/${evt.courseId}/quizzes/${evt.sourceId}`;
      return null;
    },
    [role],
  );

  /** Đường dẫn cho nút hành động trong danh sách: hạn nộp → hoạt động; sự kiện khóa học có gắn hoạt động → hoạt động đó */
  const goHref = (evt: CalendarEventDto): string | null => {
    const deadline = activityHref(evt);
    if (deadline) return deadline;
    const linked = evt.linkedActivity;
    if (!linked || !evt.courseId) return null;
    const base = role === "TEACHER" ? "/teacher/content/courses" : "/student/content/courses";
    const seg = linked.type === "LESSON" ? "lessons" : linked.type === "ASSIGNMENT" ? "assignments" : "quizzes";
    return `${base}/${evt.courseId}/${seg}/${linked.id}`;
  };
  const goLabel = (evt: CalendarEventDto): string =>
    evt.sourceType !== "MANUAL"
      ? deadlineActionLabel(evt, role)
      : evt.linkedActivity?.type === "LESSON"
        ? "Vào bài học"
        : "Đi tới";

  const toggleKind = (kind: EventKind) =>
    setHiddenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });

  const prevMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() - 1, 1);
  const nextMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 1);

  const selectCls =
    "h-10 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100";

  return (
    <div className="space-y-5 text-slate-800">
      {/* ======================= MỐC THỜI GIAN ======================= */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="mr-auto flex items-center gap-2 text-[17px] font-bold">
            <Clock className="h-5 w-5 text-brand" />
            Mốc thời gian
          </h2>
          <select value={range} onChange={(e) => setRange(e.target.value as TimelineRange)} className={selectCls} aria-label="Khoảng thời gian">
            {(Object.keys(RANGE_LABEL) as TimelineRange[]).map((r) => (
              <option key={r} value={r}>
                {RANGE_LABEL[r]}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as TimelineSort)} className={selectCls} aria-label="Sắp xếp">
            <option value="DATE">Sắp xếp theo ngày</option>
            <option value="COURSE">Sắp xếp theo khóa học</option>
          </select>
          <span className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={timelineSearch}
              onChange={(e) => setTimelineSearch(e.target.value)}
              placeholder="Tìm theo tên hoạt động..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100"
            />
          </span>
        </div>

        <div className="max-h-[360px] overflow-y-auto px-5 py-3">
          {timelineLoading ? (
            <p className="flex items-center justify-center gap-2 py-8 text-[13px] text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-brand" /> Đang tải...
            </p>
          ) : timelineGroups.length === 0 ? (
            <div className="flex flex-col items-center py-8 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full bg-slate-100 text-slate-400">
                <ListChecks className="h-6 w-6" />
              </span>
              <p className="mt-2 text-[13.5px] font-semibold text-slate-600">
                {range === "OVERDUE" ? "Không có hoạt động nào quá hạn" : "Không có hoạt động nào cần thực hiện"}
              </p>
            </div>
          ) : (
            timelineGroups.map((g) => (
              <div key={g.label} className="py-2">
                <h3 className="mb-1.5 text-[12.5px] font-bold text-slate-500">{g.label}</h3>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                  {g.items.map((evt) => {
                    const kind = kindOf(evt);
                    const meta = KIND_META[kind];
                    const Icon = meta.icon;
                    const href = goHref(evt);
                    const start = new Date(evt.startAt);
                    const status = doneLabel(evt);
                    const overdue = start.getTime() < timelineNow && isPendingWork(evt);
                    return (
                      <li key={evt.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap">
                        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${meta.chip}`}>
                          <Icon className="h-4 w-4" />
                        </span>
                        <button
                          type="button"
                          onClick={() => openDetail(evt)}
                          className="min-w-0 flex-1 basis-[calc(100%-48px)] text-left sm:basis-auto"
                        >
                          <span className="block truncate text-[13.5px] font-semibold text-slate-800 hover:text-brand">{displayTitle(evt)}</span>
                          <span className="block truncate text-[12px] text-slate-500">
                            {/* Mốc thời gian liệt kê theo hạn chót → ghi rõ là hạn */}
                            {kind === "ASSIGNMENT" ? "Hạn nộp bài tập" : kind === "QUIZ" ? "Hạn làm đề kiểm tra" : meta.label}
                            {evt.course ? ` · ${evt.course.courseCode ?? evt.course.name}` : evt.tagCourse ? ` · ${evt.tagCourse.courseCode ?? evt.tagCourse.name}` : ""}
                            {sort === "COURSE" ? ` · ${pad(start.getDate())}/${pad(start.getMonth() + 1)}` : ""}
                          </span>
                        </button>
                        {/* Màn hình hẹp: trạng thái + giờ + nút xuống dòng riêng dưới tiêu đề */}
                        <div className="flex w-full items-center justify-end gap-3 pl-12 sm:w-auto sm:shrink-0 sm:pl-0">
                          {status && (
                            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">
                              {status}
                            </span>
                          )}
                          <span className={`shrink-0 text-[12.5px] tabular-nums ${overdue ? "font-semibold text-rose-600" : "text-slate-500"}`}>
                            {overdue ? "Quá hạn · " : ""}
                            {timeLabel(evt)}
                          </span>
                          {href ? (
                            <Link
                              href={href}
                              className="w-[104px] shrink-0 rounded-lg border border-brand px-3 py-1.5 text-center text-[12.5px] font-semibold text-brand transition hover:bg-blue-50"
                            >
                              {goLabel(evt)}
                            </Link>
                          ) : evt.itemType === "TASK" && evt.canEdit ? (
                            <button
                              type="button"
                              onClick={() => void toggleTask(evt)}
                              className="w-[104px] shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-2 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                              Đánh dấu xong
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openDetail(evt)}
                              className="w-[104px] shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                              Chi tiết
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

      {/* ======================= LỊCH THÁNG ======================= */}
      <section className="rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <h2 className="mr-auto flex w-full items-center gap-2 text-[17px] font-bold sm:w-auto">
            <CalendarDays className="h-5 w-5 text-brand" />
            Lịch
          </h2>
          <select
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            disabled={isLoadingCourses}
            className={`${selectCls} min-w-0 flex-1 sm:max-w-[280px] sm:flex-none`}
            aria-label="Lọc theo khóa học"
          >
            <option value="ALL">Tất cả các khóa học</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {calendarCourseLabel(c)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => openCreate()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand px-4 text-[13px] font-semibold text-white shadow-sm transition hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" />
            Sự kiện mới
          </button>
        </div>

        {/* Điều hướng tháng kiểu Moodle */}
        <div className="flex items-center justify-between gap-2 px-5 pt-4">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            aria-label="Tháng trước"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <ChevronLeft className="h-4 w-4" /> <span className="hidden sm:inline">Tháng {prevMonth.getMonth() + 1}</span>
          </button>
          <div className="flex items-center gap-3">
            <h3 className="whitespace-nowrap text-[16px] font-bold tabular-nums sm:text-[18px]">
              Tháng {viewMonth.getMonth() + 1}, {viewMonth.getFullYear()}
            </h3>
            <button
              type="button"
              onClick={goToday}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Hôm nay
            </button>
            {monthLoading && <Loader2 className="h-4 w-4 animate-spin text-brand" />}
          </div>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            aria-label="Tháng sau"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <span className="hidden sm:inline">Tháng {nextMonth.getMonth() + 1}</span> <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* CS-37: ghi rõ múi giờ đang hiển thị (nội dung thông báo ghi giờ GMT+7) */}
        <TimeZoneNote />

        {/* Chú thích màu — bấm để ẩn / hiện từng loại */}
        <div className="flex flex-wrap items-center gap-2 px-5 pt-3">
          {KIND_ORDER.map((kind) => {
            const hidden = hiddenKinds.has(kind);
            return (
              <button
                key={kind}
                type="button"
                onClick={() => toggleKind(kind)}
                aria-pressed={!hidden}
                title={hidden ? "Bấm để hiện" : "Bấm để ẩn"}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition ${
                  hidden ? "border-slate-200 bg-white text-slate-400 line-through" : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${hidden ? "bg-slate-300" : KIND_META[kind].dot}`} />
                {KIND_META[kind].label}
              </button>
            );
          })}
        </div>

        {monthError && (
          <p className="mx-5 mt-3 flex items-center justify-between rounded-lg bg-rose-50 px-3 py-2 text-[12.5px] text-rose-700">
            {monthError}
            <button type="button" onClick={refresh} className="font-semibold underline">
              Thử lại
            </button>
          </p>
        )}

        {/* Lưới tháng */}
        <div className="px-5 pb-2 pt-3">
          <div className="overflow-x-auto">
            <div className="overflow-hidden rounded-xl border border-slate-200 sm:min-w-[700px]">
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-[12px] font-bold text-slate-500">
                {WEEKDAY_HEAD.map((d) => (
                  <div key={d} className="px-1 py-2 text-center sm:px-2.5 sm:text-left">
                    {d}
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
                    <div
                      key={cell.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedKey(cell.key)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") setSelectedKey(cell.key);
                      }}
                      className={`group relative min-h-[56px] cursor-pointer border-slate-200 p-1 text-left transition sm:min-h-[108px] sm:p-1.5 ${
                        idx % 7 !== 6 ? "border-r" : ""
                      } ${idx < cells.length - 7 ? "border-b" : ""} ${
                        isSelected ? "bg-blue-50/60 ring-2 ring-inset ring-brand/40" : cell.inMonth ? "bg-white hover:bg-slate-50" : "bg-slate-50/60 hover:bg-slate-50"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-center sm:justify-between">
                        <span
                          className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[12.5px] font-semibold tabular-nums ${
                            isToday ? "bg-brand text-white" : cell.inMonth ? "text-slate-700" : "text-slate-400"
                          }`}
                        >
                          {cell.date.getDate()}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedKey(cell.key);
                            openCreate(cell.date);
                          }}
                          aria-label="Thêm sự kiện vào ngày này"
                          className="hidden h-6 w-6 place-items-center rounded-md text-slate-400 opacity-0 transition hover:bg-slate-200 hover:text-slate-700 group-hover:opacity-100 focus-visible:opacity-100 sm:grid"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {/* Màn hình hẹp: chỉ hiện chấm màu, bấm ngày để xem danh sách bên dưới */}
                      <div className="flex flex-wrap justify-center gap-0.5 sm:hidden">
                        {dayEvents.slice(0, 4).map(({ evt, part }) => (
                          <span key={`${evt.id}-${part}`} className={`h-1.5 w-1.5 rounded-full ${KIND_META[kindOf(evt)].dot}`} />
                        ))}
                      </div>
                      <div className="hidden space-y-1 sm:block">
                        {visible.map((occ) => {
                          const { evt, part } = occ;
                          const meta = KIND_META[kindOf(evt)];
                          return (
                            <button
                              key={`${evt.id}-${part}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDetail(evt);
                              }}
                              title={`${occurrenceTimeLabel(occ)} · ${evt.title}`}
                              className={`flex w-full items-center gap-x-1.5 rounded-md px-1.5 py-[3px] text-left text-[11.5px] font-medium transition ${meta.chip} ${
                                part !== "single" ? "flex-wrap xl:flex-nowrap" : ""
                              } ${
                                evt.isCompleted ? "line-through opacity-60" : ""
                              }`}
                            >
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
                              {/* Sự kiện nhiều ngày: ghi rõ đây là ngày bắt đầu hay ngày kết thúc */}
                              {part !== "single" && (
                                <span className="shrink-0 rounded bg-white/90 px-1 text-[10px] font-bold leading-4">
                                  {part === "start" ? "Bắt đầu" : part === "middle" ? "Tiếp diễn" : "Kết thúc"}
                                </span>
                              )}
                              {/* Ô có nhãn Bắt đầu / Kết thúc bỏ giờ để nhường chỗ cho tên (giờ có ở tooltip, popup, danh sách ngày) */}
                              {part === "single" && <span className="shrink-0 tabular-nums opacity-80">{fmtTime(occurrenceDate(occ))}</span>}
                              {/* Màu đã cho biết loại → bỏ tiền tố "Hạn nộp:" để tên bài không bị cắt sớm */}
                              {/* Ô ngày hẹp (dưới 1280px): tên xuống dòng riêng dưới nhãn Bắt đầu / Kết thúc để không bị cắt còn 1 chữ */}
                              <span className={`truncate ${part !== "single" ? "basis-full pl-3 xl:basis-auto xl:pl-0" : ""}`}>{displayTitle(evt)}</span>
                            </button>
                          );
                        })}
                        {/* Ngày nhiều mục: bấm "+N mục khác" → chọn ngày và cuộn tới danh sách đầy đủ bên dưới */}
                        {more > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedKey(cell.key);
                              document.getElementById("calendar-day-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                            className="block rounded px-1.5 text-left text-[11.5px] font-semibold text-brand hover:underline"
                          >
                            +{more} mục khác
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

        {/* Danh sách của ngày đang chọn */}
        <div id="calendar-day-list" className="scroll-mt-24 px-5 pb-5 pt-3">
          <div className="rounded-xl border border-slate-200">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <h4 className="text-[14px] font-bold">
                {fmtDayLong(selectedDate)}
                <span className="ml-2 text-[12.5px] font-medium text-slate-400">{selectedEvents.length} mục</span>
              </h4>
              <button
                type="button"
                onClick={() => openCreate(selectedDate)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-blue-50"
              >
                <Plus className="h-3.5 w-3.5" /> Thêm<span className="hidden sm:inline"> vào ngày này</span>
              </button>
            </div>
            {selectedEvents.length === 0 ? (
              <p className="px-4 py-5 text-center text-[13px] text-slate-400">Không có sự kiện nào trong ngày.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {selectedEvents.map((occ) => {
                  const { evt, part } = occ;
                  const kind = kindOf(evt);
                  const meta = KIND_META[kind];
                  const href = goHref(evt);
                  const status = doneLabel(evt);
                  return (
                    <li key={`${evt.id}-${part}`} className="flex items-center gap-3 px-4 py-2.5">
                      {kind === "TASK" && evt.canEdit ? (
                        <button
                          type="button"
                          onClick={() => void toggleTask(evt)}
                          title={evt.isCompleted ? "Đánh dấu chưa xong" : "Đánh dấu đã xong"}
                          className="shrink-0 text-amber-600 transition hover:text-amber-700"
                        >
                          {evt.isCompleted ? <CheckCircle2 className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
                        </button>
                      ) : (
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${meta.dot}`} />
                      )}
                      <span
                        className={`w-[104px] shrink-0 text-[12.5px] tabular-nums ${part === "single" ? "text-slate-500" : "font-semibold text-slate-700"}`}
                      >
                        {occurrenceTimeLabel(occ)}
                      </span>
                      <button type="button" onClick={() => openDetail(evt)} className="min-w-0 flex-1 text-left">
                        <span className={`block truncate text-[13.5px] font-semibold hover:text-brand ${evt.isCompleted ? "text-slate-400 line-through" : "text-slate-800"}`}>
                          {displayTitle(evt)}
                        </span>
                        <span className="flex items-center gap-2 truncate text-[12px] text-slate-500">
                          {meta.label}
                          {evt.course && <span>· {evt.course.courseCode ?? evt.course.name}</span>}
                          {!evt.course && evt.tagCourse && <span>· {evt.tagCourse.courseCode ?? evt.tagCourse.name}</span>}
                          {evt.location && (
                            <span className="inline-flex items-center gap-0.5 truncate">
                              · <MapPin className="h-3 w-3" /> {evt.location}
                            </span>
                          )}
                          {part === "start" && <span>· kết thúc {fmtDayLong(eventSpan(evt).end)}</span>}
                          {part === "end" && <span>· bắt đầu {fmtDayLong(eventSpan(evt).start)}</span>}
                          {part === "middle" && <span>· đến {fmtDayLong(eventSpan(evt).end)}</span>}
                        </span>
                      </button>
                      {status && (
                        <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">
                          {status}
                        </span>
                      )}
                      {href && (
                        <Link
                          href={href}
                          className="shrink-0 rounded-lg border border-brand px-3 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-blue-50"
                        >
                          {goLabel(evt)}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Chi tiết sự kiện: sửa / hủy (sự kiện của mình), mở hoạt động (hạn nộp) */}
      <CalendarEventDetailModal
        event={detailEvent}
        isOpen={detailEvent !== null}
        onClose={() => setDetailEvent(null)}
        onEdit={(evt) => {
          // Chỉ mở form sửa với sự kiện có quyền (máy chủ cũng chặn nếu bị gọi trực tiếp)
          if (!evt.canEdit || evt.sourceType !== "MANUAL") return;
          setDetailEvent(null);
          setEditingEvent(evt);
          setDraft(null);
          setFormOpen(true);
        }}
        onDeleted={() => {
          setDetailEvent(null);
          refresh();
        }}
        onTaskToggled={(updated) => {
          setDetailEvent(updated);
          refresh();
        }}
        activityHref={activityHref}
        courseHref={(id) => `${role === "TEACHER" ? "/teacher" : "/student"}/content/courses/${id}`}
        openedAt={timelineNow}
        role={role}
      />

      {/* Form tạo / sửa sự kiện: chỉ gắn khi mở, key theo sự kiện để luôn khởi tạo lại dữ liệu form */}
      {formOpen && (
      <CalendarEventModal
        key={editingEvent ? `edit-${editingEvent.id}` : "new"}
        isOpen={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingEvent(null);
          setDraft(null);
        }}
        role={role}
        courses={courses}
        initialEvent={editingEvent}
        initialDraft={draft}
        onSuccess={(saved) => {
          setFormOpen(false);
          setEditingEvent(null);
          setDraft(null);
          const d = new Date(saved.startAt);
          setSelectedKey(toKey(d));
          setViewMonth(new Date(d.getFullYear(), d.getMonth(), 1));
          refresh();
        }}
      />
      )}
    </div>
  );
}
