import { LessonType, NotificationType } from '../../generated/prisma/enums.js';
import { htmlToPlainText } from '../learning-content/utils/html-sanitizer.js';
import {
  buildNotificationEventKey,
  formatScore,
  formatVnDateTime,
  NotificationEventSeed,
  NotificationTarget,
} from './notification.constants.js';
import type { CreateNotificationsInput } from './notification.service.js';

type CourseNotification = Omit<CreateNotificationsInput, 'recipientIds' | 'courseId'>;

/** Ghép các đoạn thông tin khác rỗng bằng " · " */
const joinParts = (...parts: (string | null | undefined | false)[]) =>
  parts.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).join(' · ');

const plain = (html: string | null | undefined) => (html ? htmlToPlainText(html) : '');

/**
 * Nội dung thông báo cho từng sự kiện nghiệp vụ.
 * Tiêu đề nêu việc gì xảy ra; nội dung ưu tiên thông tin sinh viên cần hành động (hạn nộp, giờ mở…).
 */
export const NotificationMessages = {
  assignmentPublished(a: { id: bigint; title: string; dueAt: Date; description?: string | null }): CourseNotification {
    return {
      eventKey: buildNotificationEventKey(NotificationEventSeed.assignmentPublished(a.id)),
      type: NotificationType.ASSIGNMENT_NEW,
      title: `Bài tập mới: ${a.title}`,
      message: joinParts(`Hạn nộp ${formatVnDateTime(a.dueAt)}`, plain(a.description)),
      targetType: NotificationTarget.ASSIGNMENT,
      targetId: a.id,
    };
  },

  quizPublished(q: {
    id: bigint;
    title: string;
    openAt: Date;
    dueAt: Date;
    durationMinutes?: number | null;
  }): CourseNotification {
    const opensLater = q.openAt.getTime() > Date.now();
    return {
      eventKey: buildNotificationEventKey(NotificationEventSeed.quizPublished(q.id)),
      type: NotificationType.QUIZ_NEW,
      title: `Đề kiểm tra mới: ${q.title}`,
      message: joinParts(
        opensLater ? `Mở lúc ${formatVnDateTime(q.openAt)}` : 'Đã mở làm bài',
        `Đóng lúc ${formatVnDateTime(q.dueAt)}`,
        q.durationMinutes ? `Thời gian làm bài ${q.durationMinutes} phút` : null,
      ),
      targetType: NotificationTarget.QUIZ,
      targetId: q.id,
    };
  },

  lessonPublished(l: {
    id: bigint;
    type: LessonType;
    title: string;
    description?: string | null;
    moduleTitle?: string | null;
  }): CourseNotification {
    // Tên gọi theo loại học liệu (khớp nhãn trên giao diện: Trang, Tệp, Thư mục, URL)
    const kind =
      l.type === LessonType.FILE
        ? 'tài liệu'
        : l.type === LessonType.FOLDER
          ? 'thư mục tài liệu'
          : l.type === LessonType.URL
            ? 'liên kết'
            : 'bài học';
    const Kind = kind.charAt(0).toUpperCase() + kind.slice(1);
    return {
      eventKey: buildNotificationEventKey(NotificationEventSeed.lessonPublished(l.id)),
      type: NotificationType.LESSON_NEW,
      title: `${Kind} mới: ${l.title}`,
      message:
        plain(l.description) ||
        (l.moduleTitle ? `Giáo viên vừa đăng ${kind} mới trong chủ đề “${l.moduleTitle}”` : `Giáo viên vừa đăng ${kind} mới`),
      targetType: NotificationTarget.LESSON,
      targetId: l.id,
    };
  },

  courseEventCreated(e: {
    id: bigint;
    title: string;
    startAt: Date;
    endAt: Date;
    location?: string | null;
  }): CourseNotification {
    return {
      eventKey: buildNotificationEventKey(NotificationEventSeed.courseEventCreated(e.id)),
      type: NotificationType.EVENT_NEW,
      title: `Sự kiện mới: ${e.title}`,
      message: joinParts(
        e.endAt.getTime() > e.startAt.getTime()
          ? `${formatVnDateTime(e.startAt)} – ${formatVnDateTime(e.endAt)}`
          : formatVnDateTime(e.startAt),
        e.location ? `Địa điểm: ${e.location}` : null,
      ),
      targetType: NotificationTarget.CALENDAR_EVENT,
      targetId: e.id,
    };
  },

  /**
   * Điểm vừa được chấm / sửa — gửi riêng cho sinh viên đó.
   * Điểm hiện ra cho sinh viên ngay khi giáo viên lưu nên thông báo cũng gửi ngay.
   */
  gradePosted(g: {
    gradeHistoryId: bigint;
    activity: { kind: 'ASSIGNMENT' | 'QUIZ'; id: bigint; title: string };
    score: { toString(): string };
    maxScore: { toString(): string };
    isUpdate: boolean;
    feedback?: string | null;
  }): CourseNotification {
    const label = g.activity.kind === 'ASSIGNMENT' ? 'Bài tập' : 'Đề kiểm tra';
    return {
      eventKey: buildNotificationEventKey(NotificationEventSeed.gradePosted(g.gradeHistoryId)),
      type: NotificationType.GRADE_POSTED,
      title: g.isUpdate ? `Điểm đã được cập nhật: ${g.activity.title}` : `Đã có điểm: ${g.activity.title}`,
      message: joinParts(
        `${label} · Điểm của bạn: ${formatScore(g.score)}/${formatScore(g.maxScore)}`,
        plain(g.feedback) ? `Nhận xét: ${plain(g.feedback)}` : null,
      ),
      targetType: g.activity.kind === 'ASSIGNMENT' ? NotificationTarget.ASSIGNMENT : NotificationTarget.QUIZ,
      targetId: g.activity.id,
    };
  },
};
