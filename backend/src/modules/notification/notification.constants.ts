import { createHash } from 'node:crypto';

/** Đối tượng đích mà thông báo trỏ tới — frontend dựng đường dẫn theo vai trò người xem */
export const NotificationTarget = {
  COURSE: 'COURSE',
  ASSIGNMENT: 'ASSIGNMENT',
  QUIZ: 'QUIZ',
  LESSON: 'LESSON',
  CALENDAR_EVENT: 'CALENDAR_EVENT',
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
  /** Mỗi lần chấm / sửa điểm sinh một bản ghi lịch sử → mỗi lần thay đổi điểm là một thông báo */
  gradePosted: (gradeHistoryId: bigint) => `grade:posted:${gradeHistoryId}`,
};

const VN_DATE_TIME = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** "23:59 12/11/2026" — giờ Việt Nam, dùng trong nội dung thông báo */
export function formatVnDateTime(date: Date): string {
  const parts = Object.fromEntries(VN_DATE_TIME.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}/${parts.year}`;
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
