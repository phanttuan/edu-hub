import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AttemptStatus } from '../../../generated/prisma/enums.js';
import { AiService } from '../../ai/ai.service.js';
import { assertCourseWritable } from '../../../common/utils/course-writable.js';
import { ADVICE_MAX_QUESTIONS, ADVICE_PROMPT_VERSION, itemAdviceOperation } from './item-advice.operation.js';
import {
  analyzeItems,
  summarizeScores,
  MIN_ATTEMPTS_FOR_DISCRIMINATION,
  MIN_FIRST_ATTEMPTS,
  type FirstAttempt,
  type ItemFlag,
  type ItemQuestion,
  type ItemStat,
} from './item-analysis.js';

type Snapshot = {
  content?: unknown;
  questionType?: unknown;
  choices?: Array<{ id?: unknown; content?: unknown; isCorrect?: unknown; orderIndex?: unknown }>;
};

/** Câu nặng hơn đứng trước khi phải chọn bớt câu gửi cho AI */
const FLAG_WEIGHT: Record<ItemFlag, number> = {
  NEGATIVE_DISCRIMINATION: 5,
  STRONG_DISTRACTOR: 4,
  TOO_HARD: 3,
  LOW_DISCRIMINATION: 2,
  TOO_EASY: 1,
};
const weight = (stat: ItemStat) => Math.max(0, ...stat.flags.map((flag) => FLAG_WEIGHT[flag]));

function toQuestion(row: { id: bigint; orderIndex: number; questionSnapshot: unknown }): ItemQuestion | null {
  const snapshot = row.questionSnapshot as Snapshot | null;
  if (!snapshot || typeof snapshot.content !== 'string' || !Array.isArray(snapshot.choices)) return null;
  const choices = [...snapshot.choices]
    .sort((a, b) => Number(a.orderIndex ?? 0) - Number(b.orderIndex ?? 0))
    .flatMap((choice) =>
      typeof choice.id === 'string' && typeof choice.content === 'string'
        ? [{ id: choice.id, content: choice.content, isCorrect: choice.isCorrect === true }]
        : [],
    );
  if (choices.length < 2) return null;
  return {
    quizQuestionId: row.id.toString(),
    orderIndex: row.orderIndex,
    content: snapshot.content,
    questionType: snapshot.questionType === 'MULTIPLE' ? 'MULTIPLE' : 'SINGLE',
    choices,
  };
}

/** Dấu vân tay số liệu: số liệu đổi (có thêm lượt làm, đề đổi câu) thì lời khuyên cũ được đánh dấu là cũ */
function statsHash(stats: ItemStat[], attempts: number) {
  const basis = stats.map((s) => [s.quizQuestionId, s.answered, s.correct, s.discrimination, s.choices.map((c) => [c.id, c.count])]);
  // Kèm phiên bản lời nhắc: cải tiến cách AI viết lời khuyên thì lời khuyên cũ được báo là cần cập nhật
  return createHash('sha256').update(JSON.stringify([ADVICE_PROMPT_VERSION, attempts, basis])).digest('hex');
}

/**
 * Phân tích đề kiểm tra (CH-160): độ khó, độ phân biệt, phương án nhiễu của từng câu — chỉ tính từ lượt
 * làm đầu tiên của mỗi học viên. AI chỉ diễn giải các câu đã bị công thức đánh dấu bất thường;
 * không có thao tác nào ở đây sửa đề.
 */
@Injectable()
export class ItemAnalysisService {
  /** Khóa "đang xin lời khuyên" theo đề — dùng chung mọi tiến trình qua Redis (CS-72) */
  private readonly locks: RedisLockService;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    // Tùy chọn để unit test cũ không phải truyền; thiếu thì dùng khóa trong bộ nhớ
    @Optional() @Inject(RedisLockService) locks?: RedisLockService,
  ) {
    this.locks = locks ?? new RedisLockService();
  }

  private async compute(courseId: bigint, quizId: bigint) {
    const quiz = await this.prisma.quiz.findFirst({
      where: { id: quizId, courseId },
      select: {
        id: true,
        title: true,
        quizQuestions: { orderBy: { orderIndex: 'asc' }, select: { id: true, orderIndex: true, questionSnapshot: true, maxScore: true } },
      },
    });
    if (!quiz) throw new NotFoundException('Đề kiểm tra không tồn tại trong khóa học này');

    // Lượt đầu tiên đã nộp của mỗi học viên (sắp theo học viên rồi số lượt → distinct lấy lượt nhỏ nhất)
    const attempts = await this.prisma.quizAttempt.findMany({
      // Lượt nộp được chấm ngay trong cùng giao dịch nên lượt đã hoàn tất luôn ở trạng thái GRADED
      where: {
        quizId,
        status: AttemptStatus.GRADED,
        student: { enrollments: { some: { courseId, status: 'ACTIVE' } } },
      },
      orderBy: [{ studentId: 'asc' }, { attemptNumber: 'asc' }],
      distinct: ['studentId'],
      select: {
        id: true,
        attemptQuestions: {
          select: {
            quizQuestionId: true,
            attemptAnswer: { select: { isCorrect: true, awardedScore: true, selectedChoices: { select: { choiceId: true } } } },
          },
        },
      },
    });

    const firstAttempts: FirstAttempt[] = attempts.map((attempt) => ({
      attemptId: attempt.id.toString(),
      totalScore: attempt.attemptQuestions.reduce((sum, q) => sum + Number(q.attemptAnswer?.awardedScore ?? 0), 0),
      responses: attempt.attemptQuestions.map((q) => ({
        quizQuestionId: q.quizQuestionId.toString(),
        // Bỏ trống câu hỏi được tính là làm sai
        isCorrect: q.attemptAnswer?.isCorrect === true,
        selectedChoiceIds: q.attemptAnswer?.selectedChoices.map((c) => c.choiceId.toString()) ?? [],
      })),
    }));

    const questions = quiz.quizQuestions.flatMap((row) => toQuestion(row) ?? []);
    const sufficient = firstAttempts.length >= MIN_FIRST_ATTEMPTS;
    const stats = sufficient ? analyzeItems(questions, firstAttempts) : [];
    return { quiz, firstAttempts, questions, sufficient, stats };
  }

  async get(courseId: bigint, quizId: bigint) {
    const { quiz, firstAttempts, questions, sufficient, stats } = await this.compute(courseId, quizId);
    const saved = sufficient
      ? await this.prisma.quizItemAdvice.findUnique({
          where: { quizId },
          select: { advice: true, statsHash: true, createdAt: true },
        })
      : null;
    const flagged = stats.filter((s) => s.needsReview).length;

    return {
      quiz: { id: quiz.id.toString(), title: quiz.title },
      attempts: firstAttempts.length,
      minAttempts: MIN_FIRST_ATTEMPTS,
      minAttemptsForDiscrimination: MIN_ATTEMPTS_FOR_DISCRIMINATION,
      questionCount: questions.length,
      // CS-19: thống kê tổng điểm đề (lượt đầu tiên của mỗi học viên)
      scoreSummary: {
        ...summarizeScores(firstAttempts.map((a) => a.totalScore)),
        maxScore: quiz.quizQuestions.reduce((sum, q) => sum + Number(q.maxScore), 0),
      },
      sufficient,
      flagged,
      questions: stats,
      // Số câu tối đa AI diễn giải trong một lần (câu nặng nhất đi trước)
      adviceLimit: ADVICE_MAX_QUESTIONS,
      advice: saved
        ? {
            items: saved.advice as Array<{ questionId: string; advice: string }>,
            createdAt: saved.createdAt,
            // Có thêm lượt làm hoặc đề đổi câu sau khi xin lời khuyên
            stale: saved.statsHash !== statsHash(stats, firstAttempts.length),
          }
        : null,
    };
  }

  async advise(courseId: bigint, quizId: bigint, userId: bigint) {
    // Chặn bấm hai lần / hai thẻ trình duyệt / hai instance máy chủ (CS-72). TTL dài hơn lần gọi AI lâu nhất.
    return this.locks.withLock(
      `quiz-advice:${quizId}`,
      5 * 60_000,
      () => this.adviseOnce(courseId, quizId, userId),
      () => {
        throw new ConflictException('Đang lấy lời khuyên cho đề này. Vui lòng chờ trong giây lát.');
      },
    );
  }

  private async adviseOnce(courseId: bigint, quizId: bigint, userId: bigint) {
    // Khóa đã lưu trữ chỉ xem được số liệu, không xin thêm lời khuyên (không tốn lượt AI, không ghi dữ liệu)
    await assertCourseWritable(this.prisma, courseId);
    const { quiz, firstAttempts, sufficient, stats } = await this.compute(courseId, quizId);
    if (!sufficient) {
      throw new BadRequestException(
        `Chưa đủ dữ liệu: cần ít nhất ${MIN_FIRST_ATTEMPTS} học viên đã nộp bài (hiện có ${firstAttempts.length}).`,
      );
    }
    const flagged = stats
      .filter((s) => s.needsReview)
      .sort((a, b) => weight(b) - weight(a) || a.orderIndex - b.orderIndex)
      .slice(0, ADVICE_MAX_QUESTIONS);
    if (!flagged.length) throw new BadRequestException('Đề không có câu hỏi bất thường nào cần lời khuyên.');

    // Số liệu chưa đổi kể từ lần xin trước → trả lời khuyên đã lưu, không tốn thêm lượt AI
    const hash = statsHash(stats, firstAttempts.length);
    const previous = await this.prisma.quizItemAdvice.findUnique({ where: { quizId }, select: { advice: true, statsHash: true, createdAt: true } });
    if (previous && previous.statsHash === hash) {
      return { items: previous.advice as Array<{ questionId: string; advice: string }>, createdAt: previous.createdAt, stale: false };
    }

    const ids = flagged.map((s) => s.quizQuestionId);
    const { data, requestId } = await this.ai.generateStructured({
      userId,
      operation: itemAdviceOperation(ids),
      source: { courseId: courseId.toString(), quizId: quizId.toString() },
      input: {
        quizTitle: quiz.title,
        attempts: firstAttempts.length,
        // Cỡ nhóm cao / thấp dùng tính độ phân biệt — để AI không kết luận quá mức từ nhóm nhỏ
        groupSize: firstAttempts.length >= MIN_ATTEMPTS_FOR_DISCRIMINATION ? Math.max(1, Math.round(firstAttempts.length * 0.27)) : null,
        questions: flagged.map((s) => ({
          id: s.quizQuestionId,
          content: s.content.slice(0, 500),
          questionType: s.questionType,
          correctPercent: Math.round((s.difficulty ?? 0) * 100),
          discrimination: s.discrimination,
          flags: s.flags,
          choices: s.choices.map((c, index) => ({
            label: String.fromCharCode(65 + index),
            content: c.content.slice(0, 200),
            isCorrect: c.isCorrect,
            chosenPercent: Math.round(c.share * 100),
          })),
        })),
      },
    });

    const record = {
      aiRequestId: BigInt(requestId),
      statsHash: hash,
      advice: data,
      createdBy: userId,
      createdAt: new Date(),
    };
    const saved = await this.prisma.quizItemAdvice.upsert({
      where: { quizId },
      create: { quizId, ...record },
      update: record,
      select: { createdAt: true },
    });
    return { items: data, createdAt: saved.createdAt, stale: false };
  }
}
