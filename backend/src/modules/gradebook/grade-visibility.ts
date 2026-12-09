import { Logger } from '@nestjs/common';
import type { NotificationService } from '../notification/notification.service.js';
import { NotificationMessages } from '../notification/notification-messages.js';
import { NotificationType } from '../../generated/prisma/enums.js';

const logger = new Logger('GradeVisibility');

/**
 * CS-05: bài tập bật "công bố điểm thủ công" mà giáo viên chưa bấm "Công bố điểm"
 * → học viên chưa được thấy điểm / nhận xét ở bất kỳ API nào.
 */
export function isAssignmentGradeHidden(
  assignment: { manualGradeRelease?: boolean | null; gradesReleasedAt?: Date | null } | null | undefined,
): boolean {
  return Boolean(assignment?.manualGradeRelease) && !assignment?.gradesReleasedAt;
}

export interface GradeNotificationInput {
  courseId: bigint;
  studentId: bigint;
  gradeHistoryId: bigint;
  activity: { kind: 'ASSIGNMENT' | 'QUIZ'; id: bigint; title: string };
  score: { toString(): string };
  maxScore: { toString(): string };
  isUpdate: boolean;
  feedback?: string | null;
}

/**
 * Gửi MỘT thông báo điểm cho học viên (CS-05): thu hồi thông báo điểm cũ của cùng hoạt động trước,
 * để học viên không còn đọc được các điểm đã cũ (7 → 7,5 → 8 chỉ còn một thông báo mang điểm 8).
 * Không bao giờ ném lỗi — điểm đã lưu thì thao tác chấm phải thành công dù thông báo lỗi (CS-10).
 */
export async function postGradeNotification(
  notifications: NotificationService | undefined,
  input: GradeNotificationInput,
): Promise<number> {
  if (!notifications) return 0;
  try {
    await notifications.retract({
      recipientId: input.studentId,
      type: NotificationType.GRADE_POSTED,
      targetType: input.activity.kind,
      targetId: input.activity.id,
    });
    return await notifications.createMany({
      recipientIds: [input.studentId],
      courseId: input.courseId,
      ...NotificationMessages.gradePosted({
        gradeHistoryId: input.gradeHistoryId,
        activity: input.activity,
        score: input.score,
        maxScore: input.maxScore,
        isUpdate: input.isUpdate,
        feedback: input.feedback,
      }),
    });
  } catch (err) {
    logger.error(`Không gửi được thông báo điểm cho học viên ${input.studentId}: ${(err as Error).message}`);
    return 0;
  }
}

/** Thu hồi mọi thông báo điểm của một hoạt động cho một học viên (xóa điểm / bỏ chấm) — không ném lỗi */
export async function retractGradeNotification(
  notifications: NotificationService | undefined,
  studentId: bigint,
  activity: { kind: 'ASSIGNMENT' | 'QUIZ'; id: bigint },
): Promise<void> {
  if (!notifications) return;
  try {
    await notifications.retract({
      recipientId: studentId,
      type: NotificationType.GRADE_POSTED,
      targetType: activity.kind,
      targetId: activity.id,
    });
  } catch (err) {
    logger.error(`Không thu hồi được thông báo điểm của học viên ${studentId}: ${(err as Error).message}`);
  }
}
