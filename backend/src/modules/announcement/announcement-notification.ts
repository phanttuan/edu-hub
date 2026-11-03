import type { NotificationType } from '../../generated/prisma/enums.js';

// shortcut: CH-147 chưa có trên nhánh này; khi tích hợp, bind token này với NotificationService qua NotificationModule.
export const ANNOUNCEMENT_NOTIFICATION_SERVICE = 'NotificationService';

export interface AnnouncementNotificationService {
  createMany(input: {
    recipientIds: bigint[];
    eventKey: string;
    type: NotificationType;
    title: string;
    message: string;
    targetType: 'COURSE';
    targetId: bigint;
  }): Promise<unknown>;
}
