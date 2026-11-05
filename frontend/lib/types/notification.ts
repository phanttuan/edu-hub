export type NotificationType =
  | "ASSIGNMENT_NEW"
  | "QUIZ_NEW"
  | "LESSON_NEW"
  | "ANNOUNCEMENT_NEW"
  | "EVENT_NEW"
  | "GRADE_POSTED"
  | "SYSTEM_ALERT";

export type NotificationTargetType = "COURSE" | "ASSIGNMENT" | "QUIZ" | "LESSON" | "CALENDAR_EVENT";

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  course: { id: string; name: string; courseCode: string } | null;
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
    course: { id: string; name: string; courseCode: string };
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
