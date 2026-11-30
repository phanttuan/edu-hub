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

type Tx = Prisma.TransactionClient;

/** Ngữ cảnh ghi lịch sử điểm khi đồng bộ do giáo viên thao tác (chấm lại, hủy lượt) */
export interface GradeSyncOptions {
  /** Lý do ghi vào GradeHistory (mặc định: chấm tự động) */
  reason?: string;
  /** Giáo viên thực hiện; không truyền = hệ thống */
  actorId?: bigint | null;
  /** Học viên không còn lượt nào đã chấm → xóa điểm tự động trong sổ (dùng khi hủy lượt) */
  removeWhenEmpty?: boolean;
}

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
  ) {}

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
    await tx.gradeHistory.create({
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
    await tx.grade.deleteMany({ where: { id: existing.id, gradingMethod: GradingMethod.AUTO } });
  }

  /** Tính lại điểm của mọi học viên đã có lượt làm (khi đổi cách tính điểm nhiều lượt) */
  async resyncQuizGrades(quizId: bigint) {
    const students = await this.prisma.quizAttempt.findMany({
      where: { quizId, status: AttemptStatus.GRADED },
      select: { studentId: true },
      distinct: ['studentId'],
    });
    for (const { studentId } of students) {
      await this.prisma.$transaction((tx) => this.syncStudentGrade(quizId, studentId, tx));
    }
    if (students.length) {
      const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, select: { courseId: true } });
      if (quiz) await bumpGradebook(this.cache, quiz.courseId);
    }
    return students.length;
  }
}
