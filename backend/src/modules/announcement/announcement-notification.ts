import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationType } from '../../generated/prisma/enums.js';

// Token được NotificationModule (global) bind tới NotificationService — module Announcement chỉ phụ thuộc interface hẹp này.
export const ANNOUNCEMENT_NOTIFICATION_SERVICE = 'NotificationService';

export interface AnnouncementNotificationService {
  /**
   * Báo cho mọi học viên đang học của khóa học. Truyền `tx` của giao dịch tạo bài đăng → việc phát thông báo được
   * ghi vào hàng đợi cùng giao dịch (outbox, NC-A3): bài đăng đã lưu thì thông báo chắc chắn được phát (có thử lại).
   */
  notifyCourseStudents(
    courseId: bigint,
    input: {
      eventKey: string;
      type: NotificationType;
      title: string;
      message: string;
      /** ANNOUNCEMENT: trỏ tới đúng bài đăng (CS-37) */
      targetType: 'COURSE' | 'ANNOUNCEMENT';
      targetId: bigint;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<unknown>;
  /** Giáo viên sửa thông báo lớp → cập nhật nội dung thông báo đã gửi (giữ trạng thái đã đọc) */
  updateContent?(eventKey: string, content: { title: string; message: string }): Promise<unknown>;
  /** Giáo viên hủy thông báo lớp → thu hồi thông báo đã gửi */
  retractEvent?(eventKey: string): Promise<unknown>;
}
