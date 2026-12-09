import type { PageMeta } from "./pagination";

/** `meta` của danh sách lật trang được cả bằng số trang lẫn con trỏ (thông báo cá nhân, thông báo lớp) */
export interface CursorPageMeta extends PageMeta {
  /** id mục cuối trang — truyền vào `before` để lấy trang kế; null khi hết */
  nextCursor: string | null;
}

export type NotificationType =
  | "ASSIGNMENT_NEW"
  | "QUIZ_NEW"
  | "LESSON_NEW"
  | "ANNOUNCEMENT_NEW"
  | "EVENT_NEW"
  | "GRADE_POSTED"
  | "SYSTEM_ALERT"
  /** Lịch của hoạt động / sự kiện đã đổi (hạn nộp, giờ mở, giờ / địa điểm) */
  | "ACTIVITY_UPDATED"
  /** Sự kiện khóa học chưa diễn ra bị hủy */
  | "EVENT_CANCELLED"
  /** Giáo viên: có bài nộp mới */
  | "SUBMISSION_NEW"
  /** Giáo viên: có học viên tham gia khóa học */
  | "ENROLLMENT_NEW"
  /** Trạng thái tham gia khóa học thay đổi (gỡ / khôi phục / rời khóa) */
  | "ENROLLMENT_UPDATED";

export type NotificationTargetType = "COURSE" | "ASSIGNMENT" | "QUIZ" | "LESSON" | "CALENDAR_EVENT" | "ANNOUNCEMENT";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  /** courseCode chỉ có với giáo viên phụ trách (CS-22) */
  course: { id: string; name: string; courseCode: string | null } | null;
  targetType: NotificationTargetType | null;
  targetId: string | null;
  /** false khi nội dung gốc đã bị xóa / ẩn hoặc bạn không còn trong khóa học */
  targetAvailable: boolean;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

/**
 * Danh sách thông báo cá nhân (NC-A2): `{ items, meta, unreadCount }`. "Tải thêm" dùng con trỏ
 * `before` = `meta.nextCursor` (ổn định khi thông báo mới chen vào đầu); `meta.total` = tổng khớp bộ lọc.
 */
export interface NotificationPage {
  items: NotificationItem[];
  meta: CursorPageMeta;
  unreadCount: number;
}

export interface NotificationSummary {
  total: number;
  unreadCount: number;
  byType: { type: NotificationType; count: number; unreadCount: number }[];
  byCourse: {
    course: { id: string; name: string; courseCode: string | null };
    count: number;
    unreadCount: number;
    latestAt: string | null;
  }[];
}

export interface NotificationQuery {
  status?: "all" | "unread";
  type?: NotificationType;
  courseId?: string;
  before?: string;
  /** Số trang (bắt đầu từ 1) — bỏ qua khi có `before` */
  page?: number;
  limit?: number;
}

/** Vai trò người xem — quyết định đường dẫn khi bấm vào thông báo */
export type NotificationAudience = "student" | "teacher";
