/** Tiện ích ngày giờ dùng chung cho trang Lịch */

import type { CalendarCourseRef, CalendarEventDto } from "@/lib/types/calendar";

export function calendarCourseLabel(course: CalendarCourseRef) {
  return course.courseCode ? `${course.courseCode} · ${course.name}` : course.name;
}

export const pad = (n: number) => String(n).padStart(2, "0");

/** Khóa ngày theo giờ địa phương dạng YYYY-MM-DD (nhóm sự kiện theo ngày trên lưới tháng) */
export const toKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Nhãn nút đi tới hoạt động của một hạn nộp, theo tình trạng thật của người xem.
 * Dùng chung cho danh sách "Mốc thời gian" và popup chi tiết để hai nơi luôn khớp nhau.
 */
export function deadlineActionLabel(evt: CalendarEventDto, role: "TEACHER" | "STUDENT"): string {
  if (evt.sourceStatus === "CLOSED") return "Xem";
  const isAssignment = evt.sourceType === "ASSIGNMENT_DEADLINE";
  if (role === "TEACHER") return isAssignment ? "Xem bài nộp" : "Xem kết quả";
  const my = evt.activity?.my;
  if (isAssignment) {
    if (my?.state === "GRADED") return "Xem điểm";
    if (my?.state === "SUBMITTED") return "Xem bài nộp";
    return "Nộp bài";
  }
  if (my?.inProgress) return "Làm tiếp";
  if (my?.state === "ATTEMPTED") {
    const left = (evt.activity?.maxAttempts ?? 1) - (my.attemptsUsed ?? 0);
    return left > 0 ? "Làm lại" : "Xem kết quả";
  }
  return "Làm bài";
}

/**
 * Khoảng thời gian hiển thị của một mục trên lịch.
 * Hạn nộp bài tập / hạn làm đề kiểm tra trải từ lúc hoạt động MỞ tới HẠN CHÓT (giống Moodle: "mở" và "đóng"),
 * sự kiện thường dùng thời gian bắt đầu / kết thúc của chính nó.
 */
export function eventSpan(evt: CalendarEventDto): { start: Date; end: Date; multiDay: boolean } {
  const isDeadline = evt.sourceType !== "MANUAL";
  const start = new Date(isDeadline && evt.activity?.openAt ? evt.activity.openAt : evt.startAt);
  const end = new Date(evt.endAt);
  const differentDay = toKey(start) !== toKey(end);
  return { start, end, multiDay: differentDay && (isDeadline || !evt.withoutDuration) };
}
