export const pad = (n: number) => String(n).padStart(2, "0");

export const toKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const getTodayKey = (): string => toKey(new Date());

export const WD_EN = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const WD_VI = [
  "Chủ nhật",
  "Thứ 2",
  "Thứ 3",
  "Thứ 4",
  "Thứ 5",
  "Thứ 6",
  "Thứ 7",
];
export const WD_MINI = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Lấy Chủ nhật đầu tuần (Google Calendar tuần bắt đầu từ Chủ Nhật) */
export function getSundayOfWeek(d: Date): Date {
  const date = new Date(d);
  const day = date.getDay(); // 0: Chủ nhật, 1: Thứ hai...
  date.setDate(date.getDate() - day);
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Lấy danh sách 7 ngày trong tuần từ Chủ Nhật đến Thứ Bảy */
export function getWeekDays(baseDate: Date): Date[] {
  const sunday = getSundayOfWeek(baseDate);
  return Array.from({ length: 7 }, (_, i) => {
    const next = new Date(sunday);
    next.setDate(sunday.getDate() + i);
    return next;
  });
}

/** Lưới tháng 7 cột bắt đầu từ Chủ Nhật */
export function getMonthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const lead = first.getDay(); // số ngày trước ngày 1 tính từ Chủ nhật
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();
  const todayKey = getTodayKey();

  const cells: {
    date: Date;
    key: string;
    dayNumber: number;
    isCurrentMonth: boolean;
    isToday: boolean;
  }[] = [];

  // Các ngày của tháng trước
  for (let i = lead - 1; i >= 0; i--) {
    const d = daysInPrev - i;
    const prevMonth = month === 0 ? 11 : month - 1;
    const prevYear = month === 0 ? year - 1 : year;
    const date = new Date(prevYear, prevMonth, d);
    cells.push({
      date,
      key: toKey(date),
      dayNumber: d,
      isCurrentMonth: false,
      isToday: toKey(date) === todayKey,
    });
  }

  // Các ngày của tháng hiện tại
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    cells.push({
      date,
      key: toKey(date),
      dayNumber: d,
      isCurrentMonth: true,
      isToday: toKey(date) === todayKey,
    });
  }

  // Các ngày của tháng sau để tròn hàng (bội số của 7)
  let nextDay = 1;
  while (cells.length % 7 !== 0 || cells.length < 35) {
    const nextMonth = month === 11 ? 0 : month + 1;
    const nextYear = month === 11 ? year + 1 : year;
    const date = new Date(nextYear, nextMonth, nextDay);
    cells.push({
      date,
      key: toKey(date),
      dayNumber: nextDay,
      isCurrentMonth: false,
      isToday: toKey(date) === todayKey,
    });
    nextDay++;
  }

  return cells;
}

export const ROW_HEIGHT = 50; // px mỗi 1 giờ
export const HOURS = Array.from({ length: 24 }, (_, i) => i); // 0..23

export function getYFromDate(d: Date): number {
  return (d.getHours() + d.getMinutes() / 60) * ROW_HEIGHT;
}

export function getDateFromY(y: number, baseDate: Date): Date {
  const rawMinutes = (y / ROW_HEIGHT) * 60;
  // Làm tròn theo nấc 15 phút
  const snappedMinutes = Math.max(0, Math.min(1425, Math.round(rawMinutes / 15) * 15));
  const h = Math.floor(snappedMinutes / 60);
  const m = snappedMinutes % 60;
  const result = new Date(baseDate);
  result.setHours(h, m, 0, 0);
  return result;
}

export function formatGmtHour(hour: number): string {
  if (hour === 0) return "12 AM";
  if (hour < 12) return `${hour} AM`;
  if (hour === 12) return "12 PM";
  return `${hour - 12} PM`;
}

export function formatQuickAddTime(start: Date, end: Date, withoutDuration = false): string {
  const wd = WD_VI[start.getDay()];
  const d = start.getDate();
  const m = start.getMonth() + 1;
  const sH = pad(start.getHours());
  const sM = pad(start.getMinutes());
  const eH = pad(end.getHours());
  const eM = pad(end.getMinutes());

  if (withoutDuration || start.getTime() === end.getTime()) {
    return `${wd}, ${d} tháng ${m} · ${sH}:${sM} · GMT+07 · Không lặp lại`;
  }
  return `${wd}, ${d} tháng ${m} · ${sH}:${sM} – ${eH}:${eM} · GMT+07 · Không lặp lại`;
}

const PALETTE = [
  { bg: "bg-blue-600", lightBg: "bg-blue-50", border: "border-blue-500", text: "text-blue-700", dot: "bg-blue-500" },
  { bg: "bg-indigo-600", lightBg: "bg-indigo-50", border: "border-indigo-500", text: "text-indigo-700", dot: "bg-indigo-500" },
  { bg: "bg-emerald-600", lightBg: "bg-emerald-50", border: "border-emerald-500", text: "text-emerald-700", dot: "bg-emerald-500" },
  { bg: "bg-amber-600", lightBg: "bg-amber-50", border: "border-amber-500", text: "text-amber-700", dot: "bg-amber-500" },
  { bg: "bg-purple-600", lightBg: "bg-purple-50", border: "border-purple-500", text: "text-purple-700", dot: "bg-purple-500" },
  { bg: "bg-rose-600", lightBg: "bg-rose-50", border: "border-rose-500", text: "text-rose-700", dot: "bg-rose-500" },
  { bg: "bg-teal-600", lightBg: "bg-teal-50", border: "border-teal-500", text: "text-teal-700", dot: "bg-teal-500" },
  { bg: "bg-cyan-600", lightBg: "bg-cyan-50", border: "border-cyan-500", text: "text-cyan-700", dot: "bg-cyan-500" },
];

export function getCourseColor(courseIdOrCode?: string | null) {
  if (!courseIdOrCode) {
    return {
      bg: "bg-emerald-600",
      lightBg: "bg-emerald-50",
      border: "border-emerald-500",
      text: "text-emerald-700",
      dot: "bg-emerald-500",
    };
  }
  let hash = 0;
  for (let i = 0; i < courseIdOrCode.length; i++) {
    hash = (hash << 5) - hash + courseIdOrCode.charCodeAt(i);
    hash |= 0;
  }
  const idx = Math.abs(hash) % PALETTE.length;
  return PALETTE[idx];
}

