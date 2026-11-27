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

export interface NotificationPage {
  items: NotificationItem[];
  nextCursor: string | null;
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
  limit?: number;
}

/** Vai trò người xem — quyết định đường dẫn khi bấm vào thông báo */
export type NotificationAudience = "student" | "teacher";
