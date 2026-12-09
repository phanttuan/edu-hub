import { createHash } from 'node:crypto';
import { APP_TIME_ZONE, APP_TIME_ZONE_LABEL } from '../../common/constants/time-zone.js';

/** Đối tượng đích mà thông báo trỏ tới — frontend dựng đường dẫn theo vai trò người xem */
export const NotificationTarget = {
  COURSE: 'COURSE',
  ASSIGNMENT: 'ASSIGNMENT',
  QUIZ: 'QUIZ',
  LESSON: 'LESSON',
  CALENDAR_EVENT: 'CALENDAR_EVENT',
  /** Một bài đăng thông báo lớp (CS-37: liên kết dẫn tới đúng bài đăng, không chỉ trang khóa học) */
  ANNOUNCEMENT: 'ANNOUNCEMENT',
} as const;
export type NotificationTargetType = (typeof NotificationTarget)[keyof typeof NotificationTarget];

/** Room Socket.IO riêng của từng người dùng: chỉ chính họ nhận thông báo của mình (BR-EDU-209) */
export const userRoom = (userId: bigint | string) => `user:${userId.toString()}`;

/** Sự kiện Socket.IO server → client */
export const NotificationSocketEvent = {
  /** Có thông báo mới (payload: NotificationView) */
  NEW: 'notification:new',
  /** Số chưa đọc thay đổi do thao tác ở tab / thiết bị khác, hoặc thông báo bị sửa / thu hồi từ nguồn
   *  (payload: { unreadCount, changed?: true } — changed: danh sách cần tải lại) */
  SYNC: 'notification:sync',
} as const;

export const TITLE_MAX_LENGTH = 255;
export const MESSAGE_MAX_LENGTH = 500;

/**
 * Khóa sự kiện nghiệp vụ dạng UUID tất định (băm SHA-256 của seed, định dạng UUID v5).
 * Cùng một sự kiện (vd. xuất bản bài tập #12) luôn ra cùng khóa → unique [recipientId, eventKey]
 * chặn thông báo trùng khi thao tác bị gửi lại (BR-EDU-175, BR-EDU-211).
 */
export function buildNotificationEventKey(seed: string): string {
  const bytes = createHash('sha256').update(seed).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Seed khóa sự kiện cho từng loại thông báo — mỗi đối tượng chỉ thông báo một lần khi được đăng lần đầu */
export const NotificationEventSeed = {
  assignmentPublished: (assignmentId: bigint) => `assignment:new:${assignmentId}`,
  quizPublished: (quizId: bigint) => `quiz:new:${quizId}`,
  lessonPublished: (lessonId: bigint) => `lesson:new:${lessonId}`,
  courseEventCreated: (eventId: bigint) => `calendar-event:new:${eventId}`,
  /** Giáo viên hủy (xóa) sự kiện khóa học chưa diễn ra (CS-31) — mỗi sự kiện chỉ hủy một lần */
  courseEventCancelled: (eventId: bigint) => `calendar-event:cancelled:${eventId}`,
  /** Mỗi lần chấm / sửa điểm sinh một bản ghi lịch sử → mỗi lần thay đổi điểm là một thông báo */
  gradePosted: (gradeHistoryId: bigint) => `grade:posted:${gradeHistoryId}`,
  /** Lịch của hoạt động / sự kiện thay đổi (CS-31): mỗi lần thay đổi (changeKey) là một thông báo mới */
  scheduleChanged: (targetType: string, targetId: bigint, changeKey: string) =>
    `schedule:changed:${targetType}:${targetId}:${changeKey}`,
  /** Bài nộp mới gửi giáo viên (CS-32) — gộp theo bài tập trong cửa sổ thời gian `bucket` */
  submissionReceived: (assignmentId: bigint, bucket: string) => `submission:new:${assignmentId}:${bucket}`,
  /** Học viên tham gia khóa học gửi giáo viên (CS-32) — gộp theo khóa học trong cửa sổ `bucket` */
  enrollmentReceived: (courseId: bigint, bucket: string) => `enrollment:new:${courseId}:${bucket}`,
};

const VN_PARTS = new Intl.DateTimeFormat('vi-VN', {
  timeZone: APP_TIME_ZONE,
  weekday: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Các thành phần ngày giờ theo giờ Việt Nam (máy chủ chạy ở múi giờ nào cũng ra đúng) */
function vnParts(date: Date) {
  const p = Object.fromEntries(VN_PARTS.formatToParts(date).map((x) => [x.type, x.value]));
  // "thứ tư" / "chủ nhật" → "Thứ Tư" / "Chủ nhật"
  const weekday = String(p.weekday).replace(/^thứ/i, 'Thứ').replace(/^chủ nhật/i, 'Chủ nhật');
  const capitalized = weekday.replace(/^Thứ (S)/, (_, c: string) => `Thứ ${c.toUpperCase()}`);
  return { weekday: capitalized, day: p.day, month: p.month, year: p.year, time: `${p.hour}:${p.minute}` };
}

/**
 * Nhãn múi giờ ghi kèm mọi mốc giờ trong nội dung thông báo (CS-37): nội dung lưu sẵn dạng chữ theo giờ
 * Việt Nam, còn lịch hiển thị theo giờ trình duyệt → ghi rõ để người ở múi giờ khác không hiểu nhầm.
 */
export const VN_TIME_ZONE_LABEL = APP_TIME_ZONE_LABEL;
const TZ_SUFFIX = ` (${VN_TIME_ZONE_LABEL})`;

/** "Thứ Sáu 20/11/2026" */
export function formatVnDate(date: Date): string {
  const p = vnParts(date);
  return `${p.weekday} ${p.day}/${p.month}/${p.year}`;
}

/** "08:00" */
export function formatVnTime(date: Date): string {
  return vnParts(date).time;
}

/** "23:59, Thứ Sáu 20/11/2026" — chưa kèm múi giờ */
const vnDateTime = (date: Date) => `${formatVnTime(date)}, ${formatVnDate(date)}`;

/** "23:59, Thứ Sáu 20/11/2026 (GMT+7)" — giờ trước, ngày sau, ghi rõ múi giờ */
export function formatVnDateTime(date: Date): string {
  return `${vnDateTime(date)}${TZ_SUFFIX}`;
}

/**
 * Khoảng thời gian dễ đọc, luôn ghi rõ múi giờ ở cuối:
 * - cùng ngày: "Thứ Tư 18/11/2026 · 08:00 – 11:00 (GMT+7)" (không lặp lại ngày)
 * - không có thời lượng: "Thứ Tư 18/11/2026 · 08:00 (GMT+7)"
 * - khác ngày: "Từ 08:00, Thứ Tư 18/11/2026 đến 11:00, Thứ Năm 19/11/2026 (GMT+7)"
 */
export function formatVnRange(start: Date, end: Date): string {
  if (end.getTime() <= start.getTime()) return `${formatVnDate(start)} · ${formatVnTime(start)}${TZ_SUFFIX}`;
  if (formatVnDate(start) === formatVnDate(end)) {
    return `${formatVnDate(start)} · ${formatVnTime(start)} – ${formatVnTime(end)}${TZ_SUFFIX}`;
  }
  return `Từ ${vnDateTime(start)} đến ${vnDateTime(end)}${TZ_SUFFIX}`;
}

/** Điểm hiển thị gọn: bỏ số 0 thừa (8.50 → 8.5, 10.00 → 10) */
export function formatScore(value: { toString(): string } | number): string {
  const n = Number(value.toString());
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : value.toString();
}

/** Cắt chuỗi theo độ dài tối đa, thêm "…" khi bị cắt */
export function truncateText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}
