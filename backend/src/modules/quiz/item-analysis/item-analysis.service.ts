import { createHash } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ACTIVE } from '../../../common/soft-delete.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AttemptStatus } from '../../../generated/prisma/enums.js';
import { AiService } from '../../ai/ai.service.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { assertCourseWritable } from '../../../common/utils/course-writable.js';
import { ADVICE_MAX_QUESTIONS, ADVICE_PROMPT_VERSION, itemAdviceOperation } from './item-advice.operation.js';
import {
  analyzeItems,
  quizReliability,
  scoreHistogram,
  summarizeScores,
  MIN_ATTEMPTS_FOR_DISCRIMINATION,
  MIN_FIRST_ATTEMPTS,
  type FirstAttempt,
  type ItemFlag,
  type ItemQuestion,
  type ItemStat,
} from './item-analysis.js';

/** Việc nền xin lời khuyên AI cho đề (hàng đợi `ai`, qua AiJobRunner) */
export const ITEM_ADVICE_JOB = 'ai.quiz-advice';

interface AdviceJobPayload extends Record<string, unknown> {
  courseId: string;
  quizId: string;
  userId: string;
}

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

function toQuestion(row: {
  id: bigint;
  orderIndex: number;
  questionSnapshot: unknown;
  maxScore: { toString(): string };
}): ItemQuestion | null {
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
    // Điểm tối đa thật của câu trong đề: câu bị loại (0 điểm) không tính vào độ tin cậy,
    // đề mỗi câu ≠ 1 điểm nhưng chấm đúng/sai vẫn được nhận là KR-20
    maxScore: Number(row.maxScore.toString()),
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
 * làm đầu tiên của mỗi học viên. NC-B18: thêm tương quan điểm–câu, độ tin cậy (KR-20 / Cronbach's alpha)
 * và phân bố điểm. AI chỉ diễn giải các câu đã bị công thức đánh dấu bất thường, chạy qua hàng đợi `ai`
 * (NC-A3 / NC-D1); không có thao tác nào ở đây sửa đề.
 */
@Injectable()
export class ItemAnalysisService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    // NC-D1: chạy lời khuyên AI như việc nền; thiếu (unit test cũ) → xin lời khuyên trả 503
    @Optional() @Inject(AiJobRunner) private readonly aiJobs?: AiJobRunner,
  ) {}

  onModuleInit() {
    this.aiJobs?.register<AdviceJobPayload>(ITEM_ADVICE_JOB, (payload) =>
      this.adviseNow(BigInt(payload.courseId), BigInt(payload.quizId), BigInt(payload.userId)),
    );
  }

  private async compute(courseId: bigint, quizId: bigint) {
    const quiz = await this.prisma.quiz.findFirst({
      // NC-A5: đề trong thùng rác bị ẩn
      where: { id: quizId, courseId, ...ACTIVE },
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
        score: Number(q.attemptAnswer?.awardedScore ?? 0),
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
    const scores = firstAttempts.map((a) => a.totalScore);
    const maxScore = quiz.quizQuestions.reduce((sum, q) => sum + Number(q.maxScore), 0);

    return {
      quiz: { id: quiz.id.toString(), title: quiz.title },
      attempts: firstAttempts.length,
      minAttempts: MIN_FIRST_ATTEMPTS,
      minAttemptsForDiscrimination: MIN_ATTEMPTS_FOR_DISCRIMINATION,
      questionCount: questions.length,
      // CS-19: thống kê tổng điểm đề (lượt đầu tiên của mỗi học viên)
      scoreSummary: {
        ...summarizeScores(scores),
        maxScore,
      },
      // NC-B18: phân bố tổng điểm theo khoảng 10% điểm tối đa
      scoreDistribution: scoreHistogram(scores, maxScore),
      // NC-B18: độ tin cậy toàn đề — chỉ khi đủ số lượt tối thiểu như các chỉ số khác
      reliability: sufficient ? quizReliability(questions, firstAttempts) : null,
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

  /**
   * Xin lời khuyên AI (NC-D1): kiểm tra quyền + dữ liệu + hạn mức AI ngay (lỗi trả 4xx/503 tức thì), rồi xếp việc
   * `ai.quiz-advice` qua AiJobRunner (hàng đợi `ai`, không thử lại) → `{ jobId }`. Kết quả việc có đúng hình dạng
   * phản hồi đồng bộ trước đây `{ items, createdAt, stale }`. Khóa chống bấm trùng (CS-72) giữ tới khi việc xong;
   * bấm lại khi đang chạy → nhận lại đúng mã việc đó.
   */
  async advise(courseId: bigint, quizId: bigint, userId: bigint): Promise<{ jobId: string }> {
    // Khóa đã lưu trữ chỉ xem được số liệu, không xin thêm lời khuyên (không tốn lượt AI, không ghi dữ liệu)
    await assertCourseWritable(this.prisma, courseId);
    const computed = await this.compute(courseId, quizId);
    const flagged = this.pickFlagged(computed);
    await this.ai.preflight(this.adviceRequest(courseId, quizId, userId, computed, flagged), { validateInput: true });
    if (!this.aiJobs) throw new ServiceUnavailableException('Hàng đợi việc nền chưa sẵn sàng. Vui lòng thử lại sau.');
    const { jobId } = await this.aiJobs.enqueue<AdviceJobPayload>({
      type: ITEM_ADVICE_JOB,
      userId,
      payload: { courseId: courseId.toString(), quizId: quizId.toString(), userId: userId.toString() },
      lock: {
        key: `quiz-advice:${userId}:${quizId}`,
        mode: 'join',
        busyMessage: 'Đang lấy lời khuyên cho đề này. Vui lòng chờ trong giây lát.',
      },
    });
    return { jobId };
  }

  /** Câu bất thường gửi cho AI (nặng nhất trước); ném 400 khi chưa đủ dữ liệu / không có câu nào */
  private pickFlagged({ firstAttempts, sufficient, stats }: Computed) {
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
    return flagged;
  }

  private adviceRequest(courseId: bigint, quizId: bigint, userId: bigint, { quiz, firstAttempts }: Computed, flagged: ItemStat[]) {
    return {
      userId,
      operation: itemAdviceOperation(flagged.map((s) => s.quizQuestionId)),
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
    };
  }

  /** Gọi AI cho các câu bất thường và lưu lời khuyên — chạy trong việc nền `ai.quiz-advice` */
  async adviseNow(courseId: bigint, quizId: bigint, userId: bigint) {
    // Kiểm tra lại lúc việc chạy: khóa có thể vừa lưu trữ / số liệu vừa đổi trong lúc chờ hàng đợi
    await assertCourseWritable(this.prisma, courseId);
    const computed = await this.compute(courseId, quizId);
    const { firstAttempts, stats } = computed;
    const flagged = this.pickFlagged(computed);

    // Số liệu chưa đổi kể từ lần xin trước → trả lời khuyên đã lưu, không tốn thêm lượt AI
    const hash = statsHash(stats, firstAttempts.length);
    const previous = await this.prisma.quizItemAdvice.findUnique({ where: { quizId }, select: { advice: true, statsHash: true, createdAt: true } });
    if (previous && previous.statsHash === hash) {
      return { items: previous.advice as Array<{ questionId: string; advice: string }>, createdAt: previous.createdAt, stale: false };
    }

    const { data, requestId } = await this.ai.generateStructured(this.adviceRequest(courseId, quizId, userId, computed, flagged));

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

type Computed = Awaited<ReturnType<ItemAnalysisService['compute']>>;
