import { Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ActorType,
  AttemptStatus,
  GradingMethod,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { aggregateAttemptScores } from './quiz-grading.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { bumpGradebook } from '../gradebook/gradebook-cache.js';
import { postGradeNotification, retractGradeNotification } from '../gradebook/grade-visibility.js';
import { NotificationService } from '../notification/notification.service.js';

type Tx = Prisma.TransactionClient;

/** Ngữ cảnh ghi lịch sử điểm khi đồng bộ do giáo viên thao tác (chấm lại, hủy lượt) */
export interface GradeSyncOptions {
  /** Lý do ghi vào GradeHistory (mặc định: chấm tự động) */
  reason?: string;
  /** Giáo viên thực hiện; không truyền = hệ thống */
  actorId?: bigint | null;
  /** Học viên không còn lượt nào đã chấm → xóa điểm tự động trong sổ (dùng khi hủy lượt) */
  removeWhenEmpty?: boolean;
  /**
   * Gom các thay đổi điểm sổ để báo cho học viên SAU khi giao dịch commit (xem `notifyGradeChanges`).
   * Không truyền = không báo (vd. học viên tự nộp bài và thấy điểm ngay trên màn hình).
   */
  changes?: QuizGradeChanges;
}

/** Điểm sổ vừa được ghi (có dòng lịch sử điểm) cho một học viên */
export interface PostedQuizGrade {
  studentId: bigint;
  gradeHistoryId: bigint;
  score: Prisma.Decimal;
  maxScore: Prisma.Decimal;
  isUpdate: boolean;
}

/** Bộ gom thay đổi điểm đề trong một giao dịch: điểm mới / đổi và điểm tự động bị xóa */
export interface QuizGradeChanges {
  posted: PostedQuizGrade[];
  removed: bigint[];
}

export const emptyQuizGradeChanges = (): QuizGradeChanges => ({ posted: [], removed: [] });

/**
 * Đồng bộ điểm đề kiểm tra vào sổ điểm (Grade) theo chính sách nhiều lượt của đề.
 * Dùng chung cho: nộp bài (chấm xong) và khi giáo viên đổi cách tính điểm sau khi đã có lượt làm.
 * Idempotent: upsert Grade theo (gradeItem, học viên); chỉ ghi GradeHistory khi điểm đổi.
 */
@Injectable()
export class QuizGradeSyncService {
  constructor(
    private readonly prisma: PrismaService,
    // NC-A2: `syncStudentGrade` chạy trong giao dịch của người gọi → người gọi làm mới bộ đệm sổ điểm sau khi commit;
    // `resyncQuizGrades` tự quản lý giao dịch nên tự làm mới
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  /**
   * Báo điểm đề kiểm tra cho học viên (GRADE_POSTED) sau khi giao dịch ghi điểm đã commit — giống luồng bài tập:
   * mỗi học viên chỉ còn MỘT thông báo mang điểm mới nhất; điểm tự động bị xóa thì thu hồi thông báo cũ.
   * Không bao giờ ném lỗi: điểm đã lưu thì thao tác phải thành công dù gửi thông báo lỗi.
   */
  async notifyGradeChanges(
    quiz: { id: bigint; title: string; courseId: bigint },
    changes: QuizGradeChanges,
  ) {
    const activity = { kind: 'QUIZ' as const, id: quiz.id, title: quiz.title };
    for (const studentId of changes.removed) {
      await retractGradeNotification(this.notifications, studentId, activity);
    }
    for (const grade of changes.posted) {
      await postGradeNotification(this.notifications, {
        courseId: quiz.courseId,
        studentId: grade.studentId,
        gradeHistoryId: grade.gradeHistoryId,
        activity,
        score: grade.score,
        maxScore: grade.maxScore,
        isUpdate: grade.isUpdate,
      });
    }
  }

  /** Tính lại và ghi điểm của một học viên cho một đề. Không làm gì nếu đề không chấm điểm (không có GradeItem). */
  async syncStudentGrade(
    quizId: bigint,
    studentId: bigint,
    tx: Tx | PrismaService = this.prisma,
    options: GradeSyncOptions = {},
  ) {
    const actorType = options.actorId ? ActorType.USER : ActorType.SYSTEM;
    const actorId = options.actorId ?? null;
    const quiz = await tx.quiz.findUnique({
      where: { id: quizId },
      select: { attemptGrading: true, gradeItem: { select: { id: true, maxScore: true } } },
    });
    if (!quiz?.gradeItem) return null;

    const attempts = await tx.quizAttempt.findMany({
      where: { quizId, studentId, status: AttemptStatus.GRADED },
      select: { attemptNumber: true, totalScore: true },
    });
    const score = aggregateAttemptScores(quiz.attemptGrading, attempts);
    if (score === null) {
      if (options.removeWhenEmpty) await this.removeAutoGrade(quiz.gradeItem.id, studentId, tx, options);
      return null;
    }
    // Không vượt thang điểm đã chốt của GradeItem
    const capped = score.greaterThan(quiz.gradeItem.maxScore) ? quiz.gradeItem.maxScore : score;

    const existing = await tx.grade.findUnique({
      where: { uk_grades_grade_item_student: { gradeItemId: quiz.gradeItem.id, studentId } },
      select: { id: true, score: true, feedback: true, gradingMethod: true },
    });
    // Giáo viên đã sửa tay trong sổ điểm (ghi đè) → giữ nguyên, không để điểm tự động đè lại
    if (existing?.gradingMethod === GradingMethod.MANUAL) return existing.id;
    if (existing && existing.score.equals(capped)) return existing.id;

    let gradeId: bigint;
    if (existing) {
      // Cập nhật có điều kiện: giáo viên có thể vừa ghi đè (MANUAL) ngay sau lần đọc ở trên → khi đó không đè lại
      const updated = await tx.grade.updateMany({
        where: { id: existing.id, gradingMethod: GradingMethod.AUTO },
        data: { score: capped, gradedAt: new Date() },
      });
      if (updated.count === 0) return existing.id;
      gradeId = existing.id;
    } else {
      // ON CONFLICT DO NOTHING: giáo viên vừa nhập điểm cho ô này → giữ điểm của giáo viên.
      // (Không dùng create + bắt lỗi trùng khóa vì lỗi đó làm hỏng cả transaction lưu lượt làm bài.)
      const inserted = await tx.grade.createMany({
        data: {
          gradeItemId: quiz.gradeItem.id,
          studentId,
          score: capped,
          gradingMethod: GradingMethod.AUTO,
          gradedBy: null,
          gradedAt: new Date(),
        },
        skipDuplicates: true,
      });
      if (inserted.count === 0) return null;
      const created = await tx.grade.findUniqueOrThrow({
        where: { uk_grades_grade_item_student: { gradeItemId: quiz.gradeItem.id, studentId } },
        select: { id: true },
      });
      gradeId = created.id;
    }
    const history = await tx.gradeHistory.create({
      data: {
        gradeId,
        gradeItemId: quiz.gradeItem.id,
        studentId,
        oldScore: existing?.score ?? null,
        newScore: capped,
        oldFeedback: existing?.feedback ?? null,
        newFeedback: existing?.feedback ?? null,
        actorType,
        actorId,
        reason: options.reason ?? (existing ? 'Chấm tự động — cập nhật theo lượt làm bài' : 'Chấm tự động đề kiểm tra'),
      },
      select: { id: true },
    });
    options.changes?.posted.push({
      studentId,
      gradeHistoryId: history.id,
      score: capped,
      maxScore: quiz.gradeItem.maxScore,
      isUpdate: Boolean(existing),
    });
    return gradeId;
  }

  /** Xóa điểm tự động (không đụng điểm giáo viên sửa tay) và ghi lịch sử điểm bị xóa */
  private async removeAutoGrade(gradeItemId: bigint, studentId: bigint, tx: Tx | PrismaService, options: GradeSyncOptions) {
    const existing = await tx.grade.findUnique({
      where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
      select: { id: true, score: true, feedback: true, gradingMethod: true },
    });
    if (!existing || existing.gradingMethod === GradingMethod.MANUAL) return;
    // Ghi lịch sử trước (gradeId tự thành NULL khi điểm bị xóa — lịch sử vẫn còn)
    await tx.gradeHistory.create({
      data: {
        gradeId: existing.id,
        gradeItemId,
        studentId,
        oldScore: existing.score,
        newScore: null,
        oldFeedback: existing.feedback,
        newFeedback: existing.feedback,
        actorType: options.actorId ? ActorType.USER : ActorType.SYSTEM,
        actorId: options.actorId ?? null,
        reason: options.reason ?? 'Không còn lượt làm bài đã chấm',
      },
    });
    const deleted = await tx.grade.deleteMany({ where: { id: existing.id, gradingMethod: GradingMethod.AUTO } });
    if (deleted.count > 0) options.changes?.removed.push(studentId);
  }

  /** Tính lại điểm của mọi học viên đã có lượt làm (khi đổi cách tính điểm nhiều lượt) */
  async resyncQuizGrades(quizId: bigint) {
    const students = await this.prisma.quizAttempt.findMany({
      where: { quizId, status: AttemptStatus.GRADED },
      select: { studentId: true },
      distinct: ['studentId'],
    });
    // Mỗi học viên một giao dịch: chỉ gom thay đổi của giao dịch đã commit, kể cả khi một học viên sau đó lỗi
    const changes = emptyQuizGradeChanges();
    try {
      for (const { studentId } of students) {
        const pending = emptyQuizGradeChanges();
        await this.prisma.$transaction((tx) => this.syncStudentGrade(quizId, studentId, tx, { changes: pending }));
        changes.posted.push(...pending.posted);
        changes.removed.push(...pending.removed);
      }
    } finally {
      if (students.length) {
        const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, select: { id: true, title: true, courseId: true } });
        if (quiz) {
          await bumpGradebook(this.cache, quiz.courseId);
          // Đổi cách tính điểm nhiều lượt làm điểm sổ đổi → báo cho đúng những học viên bị đổi điểm
          await this.notifyGradeChanges(quiz, changes);
        }
      }
    }
    return students.length;
  }
}
