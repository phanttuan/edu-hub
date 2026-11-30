import type { NotificationType } from '../../generated/prisma/enums.js';

// Token được NotificationModule (global) bind tới NotificationService — module Announcement chỉ phụ thuộc interface hẹp này.
export const ANNOUNCEMENT_NOTIFICATION_SERVICE = 'NotificationService';

export interface AnnouncementNotificationService {
  createMany(input: {
    recipientIds: bigint[];
    eventKey: string;
    type: NotificationType;
    title: string;
    message: string;
    /** ANNOUNCEMENT: trỏ tới đúng bài đăng (CS-37); COURSE: dữ liệu cũ */
    targetType: 'COURSE' | 'ANNOUNCEMENT';
    targetId: bigint;
    courseId?: bigint | null;
  }): Promise<unknown>;
  /** Giáo viên sửa thông báo lớp → cập nhật nội dung thông báo đã gửi (giữ trạng thái đã đọc) */
  updateContent?(eventKey: string, content: { title: string; message: string }): Promise<unknown>;
  /** Giáo viên hủy thông báo lớp → thu hồi thông báo đã gửi */
  retractEvent?(eventKey: string): Promise<unknown>;
}
