import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ActivityStatus,
  AnswerReviewMode,
  AttemptStatus,
  CourseStatus,
  EnrollmentStatus,
  GradingMethod,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { assertCourseWritable } from '../../common/utils/course-writable.js';
import { QuizGradeSyncService, emptyQuizGradeChanges, type QuizGradeChanges } from './quiz-grade-sync.service.js';
import {
  aggregateAttemptScores,
  gradeQuestion,
  parseSnapshot,
  shuffle,
  toStudentSnapshot,
} from './quiz-grading.js';
import type { AttemptAnswerInputDto } from './dto/save-answers.dto.js';
import type { RegradeQuestionDto } from './dto/regrade-question.dto.js';
import type { UpsertQuizOverrideDto } from './dto/upsert-quiz-override.dto.js';
import type { AttemptListFilter } from './dto/list-attempts-query.dto.js';
import { resolvePage, toPaginated } from '../../common/pagination/pagination.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { bumpGradebook } from '../gradebook/gradebook-cache.js';

/**
 * Gia hạn kỹ thuật sau hạn chót (bù trễ mạng / lệch đồng hồ) — chỉ áp dụng cho việc lưu nháp đáp án.
 * Nộp bài không nhận đáp án nên không cần gia hạn: chỉ chấm những gì đã lưu trong khoảng này.
 * Trong khoảng gia hạn, chỉ nhận đáp án có `answeredAt` (thời điểm chọn, đã bù lệch giờ máy chủ) trước hạn.
 * CS-19: giảm từ 10 giây xuống 3 giây — đủ bù trễ mạng, không đủ để "khai" lùi thời điểm trả lời.
 */
export const SUBMIT_GRACE_MS = 3_000;

/** Mã lỗi máy đọc được khi lượt đã kết thúc (CS-16) — giao diện dựa vào mã này, không so chuỗi thông báo */
export const ATTEMPT_ENDED = 'ATTEMPT_ENDED';
/** Mã lỗi khi thay đổi làm học viên đã xem đáp án được làm thêm lượt (CS-12) */
export const ANSWERS_EXPOSED = 'ANSWERS_EXPOSED';

function attemptEnded(message: string): ConflictException {
  return new ConflictException({ message, code: ATTEMPT_ENDED, errors: { code: ATTEMPT_ENDED } });
}

export type AttemptBlockReason =
  | 'DRAFT'
  | 'CLOSED'
  | 'NOT_OPEN'
  | 'PAST_DUE'
  | 'COURSE_ARCHIVED'
  | 'COURSE_CLOSED'
  | 'NO_QUESTIONS'
  | 'NO_ATTEMPTS_LEFT';

export interface AttemptWindow {
  canStart: boolean;
  reason: AttemptBlockReason | null;
  isPastDue: boolean;
  attemptsUsed: number;
  attemptsLeft: number;
  /** Số lượt tối đa của học viên này (đã cộng lượt thêm riêng) */
  maxAttempts: number;
  /** Hạn đóng áp dụng cho học viên này (hạn riêng nếu có) */
  dueAt: Date;
  inProgressAttemptId: string | null;
}

/** Ngoại lệ riêng của một học viên (CS-15) */
export interface AttemptOverride {
  extraAttempts: number;
  extraMinutes: number;
  dueAt: Date | null;
}

export type AnswerVisibility = 'REVEALED' | 'PENDING' | 'HIDDEN';

const BLOCK_MESSAGES: Record<AttemptBlockReason, string> = {
  DRAFT: 'Đề kiểm tra chưa được xuất bản',
  CLOSED: 'Giáo viên đã đóng đề kiểm tra',
  NOT_OPEN: 'Đề kiểm tra chưa đến thời gian mở',
  PAST_DUE: 'Đã quá hạn làm bài',
  COURSE_ARCHIVED: 'Khóa học đã lưu trữ, chỉ có thể xem',
  COURSE_CLOSED: 'Khóa học đã kết thúc, không thể bắt đầu lượt mới',
  NO_QUESTIONS: 'Đề kiểm tra chưa có câu hỏi',
  NO_ATTEMPTS_LEFT: 'Bạn đã dùng hết số lượt làm bài',
};

export interface Viewer {
  id: bigint;
  role: UserRole;
}

const quizInclude = {
  course: { select: { status: true } },
  gradeItem: { select: { id: true, maxScore: true } },
  _count: { select: { quizQuestions: true } },
} satisfies Prisma.QuizInclude;
type QuizRow = Prisma.QuizGetPayload<{ include: typeof quizInclude }>;

const attemptInclude = {
  attemptQuestions: {
    orderBy: { orderIndex: 'asc' as const },
    include: {
      attemptAnswer: { include: { selectedChoices: { select: { choiceId: true } } } },
      quizQuestion: { select: { creditAll: true } },
    },
  },
} satisfies Prisma.QuizAttemptInclude;
type AttemptRow = Prisma.QuizAttemptGetPayload<{ include: typeof attemptInclude }>;

const studentSelect = { id: true, fullName: true, email: true, avatarUrl: true } as const;
const overrideSelect = { extraAttempts: true, extraMinutes: true, dueAt: true } as const;

const fmt = (d: Prisma.Decimal | null | undefined) => (d === null || d === undefined ? null : d.toFixed(2));

/**
 * Lượt làm bài trắc nghiệm của học viên: bắt đầu (snapshot đề), lưu nháp từng câu, nộp + chấm tự động,
 * xem kết quả; giáo viên xem bảng lượt làm bài, chấm lại câu hỏi, ngoại lệ theo học viên, hủy lượt.
 * Mọi kiểm tra thời hạn và đáp án đúng đều ở máy chủ.
 */
@Injectable()
export class QuizAttemptService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gradeSync: QuizGradeSyncService,
    @Optional() private readonly audit?: AuditLogService,
    // NC-A2: làm mới bộ đệm sổ điểm khi điểm đề thay đổi
    @Optional() private readonly cache?: CacheService,
  ) {}

  // ===========================================================================
  // Helpers
  // ===========================================================================

  private async loadQuiz(courseId: bigint, quizId: bigint): Promise<QuizRow> {
    // NC-A5: đề trong thùng rác bị ẩn — không bắt đầu / lưu / nộp lượt, không xem bảng lượt làm (404)
    const quiz = await this.prisma.quiz.findFirst({ where: { id: quizId, courseId, ...ACTIVE }, include: quizInclude });
    if (!quiz) throw new NotFoundException('Đề kiểm tra không tồn tại trong khóa học này');
    return quiz;
  }

  private async loadOverride(quizId: bigint, studentId: bigint): Promise<AttemptOverride | null> {
    return this.prisma.quizOverride.findUnique({
      where: { uk_quiz_overrides_quiz_student: { quizId, studentId } },
      select: overrideSelect,
    });
  }

  /** Hạn đóng áp dụng cho một học viên: hạn riêng (CS-15) nếu có, không thì hạn của đề */
  static effectiveDueAt(quiz: Pick<QuizRow, 'dueAt'>, override?: AttemptOverride | null): Date {
    return override?.dueAt ?? quiz.dueAt;
  }

  /**
   * Hạn chót tính từ cấu hình đề: hết thời lượng làm bài (cộng phút thêm riêng) hoặc hạn đóng (hạn riêng nếu có)
   * — tùy cái nào đến trước.
   */
  static deadlineOf(
    quiz: Pick<QuizRow, 'dueAt' | 'durationMinutes'>,
    startedAt: Date | null,
    override?: AttemptOverride | null,
  ): Date {
    const started = startedAt ?? new Date();
    const dueAt = QuizAttemptService.effectiveDueAt(quiz, override);
    if (!quiz.durationMinutes) return dueAt;
    const minutes = quiz.durationMinutes + Math.max(0, override?.extraMinutes ?? 0);
    const byDuration = new Date(started.getTime() + minutes * 60_000);
    return byDuration < dueAt ? byDuration : dueAt;
  }

  /**
   * Hạn chót thật của một lượt: giá trị đã chốt lúc bắt đầu (`deadlineAt`) để giáo viên đổi thời lượng /
   * hạn đóng sau đó không ảnh hưởng lượt đang làm; lượt cũ chưa có cột → tính động như trước.
   */
  static attemptDeadline(
    quiz: Pick<QuizRow, 'dueAt' | 'durationMinutes'>,
    attempt: { startedAt: Date | null; deadlineAt?: Date | null },
    override?: AttemptOverride | null,
  ): Date {
    return attempt.deadlineAt ?? QuizAttemptService.deadlineOf(quiz, attempt.startedAt, override);
  }

  /** Cửa sổ làm bài tại thời điểm `now` (mirror computeWindow của bài tập + số lượt), đã áp ngoại lệ riêng */
  static computeWindow(
    quiz: Pick<QuizRow, 'status' | 'openAt' | 'dueAt' | 'maxAttempts' | 'course' | '_count'>,
    attempts: { id: bigint; status: AttemptStatus }[],
    now = new Date(),
    override?: AttemptOverride | null,
  ): AttemptWindow {
    const inProgress = attempts.find((a) => a.status === AttemptStatus.IN_PROGRESS);
    const attemptsUsed = attempts.length;
    const maxAttempts = quiz.maxAttempts + Math.max(0, override?.extraAttempts ?? 0);
    const attemptsLeft = Math.max(0, maxAttempts - attemptsUsed);
    const dueAt = QuizAttemptService.effectiveDueAt(quiz, override);
    const isPastDue = now > dueAt;
    let reason: AttemptBlockReason | null = null;
    if (quiz.status === ActivityStatus.DRAFT) reason = 'DRAFT';
    else if (quiz.course.status === CourseStatus.ARCHIVED) reason = 'COURSE_ARCHIVED';
    else if (quiz.status === ActivityStatus.CLOSED) reason = 'CLOSED';
    else if (now < quiz.openAt) reason = 'NOT_OPEN';
    else if (isPastDue) reason = 'PAST_DUE';
    else if (quiz._count.quizQuestions === 0) reason = 'NO_QUESTIONS';
    else if (!inProgress && attemptsLeft === 0) reason = 'NO_ATTEMPTS_LEFT';
    else if (quiz.course.status === CourseStatus.CLOSED && !inProgress) reason = 'COURSE_CLOSED';
    return {
      canStart: reason === null,
      reason,
      isPastDue,
      attemptsUsed,
      attemptsLeft,
      maxAttempts,
      dueAt,
      inProgressAttemptId: inProgress ? inProgress.id.toString() : null,
    };
  }

  /**
   * Thời điểm học viên được xem đáp án đúng (CS-14):
   * - NEVER: không bao giờ.
   * - AFTER_LAST_ATTEMPT: khi học viên không còn làm lại được nữa (hết lượt, hết hạn riêng, đề đóng, khóa lưu trữ).
   * - AFTER_CLOSE: khi đề đóng với MỌI người — giáo viên đóng đề, khóa lưu trữ, hoặc đã qua hạn muộn nhất
   *   (kể cả hạn riêng của học viên khác) → người nộp sớm không lộ đáp án cho người còn đang làm.
   * Đang có lượt dở → luôn chờ. 'PENDING' = đề cho xem nhưng chưa tới lúc.
   */
  static answerVisibility(
    quiz: Pick<QuizRow, 'answerReview' | 'status' | 'course'>,
    window: AttemptWindow,
    latestDueAt: Date,
    now = new Date(),
  ): AnswerVisibility {
    if (quiz.answerReview === AnswerReviewMode.NEVER) return 'HIDDEN';
    if (window.inProgressAttemptId !== null) return 'PENDING';
    const closedForAll =
      quiz.status === ActivityStatus.CLOSED || quiz.course.status === CourseStatus.ARCHIVED || now > latestDueAt;
    if (quiz.answerReview === AnswerReviewMode.AFTER_CLOSE) return closedForAll ? 'REVEALED' : 'PENDING';
    return closedForAll || window.isPastDue || window.attemptsLeft === 0 ? 'REVEALED' : 'PENDING';
  }

  /** Hạn muộn nhất của đề tính cả hạn riêng của mọi học viên (mốc "đề đã đóng với mọi người") */
  private async latestDueAt(quiz: Pick<QuizRow, 'id' | 'dueAt'>): Promise<Date> {
    const agg = await this.prisma.quizOverride.aggregate({ where: { quizId: quiz.id }, _max: { dueAt: true } });
    const latest = agg._max.dueAt;
    return latest && latest > quiz.dueAt ? latest : quiz.dueAt;
  }

  private async visibilityFor(quiz: QuizRow, studentId: bigint): Promise<AnswerVisibility> {
    if (quiz.answerReview === AnswerReviewMode.NEVER) return 'HIDDEN';
    const [attempts, override, latestDueAt] = await Promise.all([
      this.prisma.quizAttempt.findMany({ where: { quizId: quiz.id, studentId }, select: { id: true, status: true } }),
      this.loadOverride(quiz.id, studentId),
      this.latestDueAt(quiz),
    ]);
    const window = QuizAttemptService.computeWindow(quiz, attempts, new Date(), override);
    const visibility = QuizAttemptService.answerVisibility(quiz, window, latestDueAt);
    if (visibility === 'REVEALED') {
      await this.prisma.quizAnswerReveal.createMany({ data: [{ quizId: quiz.id, studentId }], skipDuplicates: true });
    }
    return visibility;
  }

  private async loadAttempt(quizId: bigint, attemptId: bigint): Promise<AttemptRow> {
    const attempt = await this.prisma.quizAttempt.findUnique({ where: { id: attemptId }, include: attemptInclude });
    if (!attempt || attempt.quizId !== quizId) throw new NotFoundException('Lượt làm bài không tồn tại');
    return attempt;
  }

  private assertOwner(attempt: AttemptRow, studentId: bigint) {
    if (attempt.studentId !== studentId) throw new ForbiddenException('Bạn không có quyền truy cập lượt làm bài này');
  }

  /** Lượt đang làm: câu hỏi (không có đáp án đúng) + đáp án đã lưu nháp */
  private formatInProgress(quiz: QuizRow, attempt: AttemptRow) {
    const deadlineAt = QuizAttemptService.attemptDeadline(quiz, attempt);
    return {
      id: attempt.id.toString(),
      quizId: attempt.quizId.toString(),
      quizTitle: quiz.title,
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      startedAt: attempt.startedAt,
      deadlineAt,
      serverTime: new Date(),
      questions: attempt.attemptQuestions.map((q) => ({
        id: q.id.toString(),
        orderIndex: q.orderIndex,
        maxScore: q.maxScore.toFixed(2),
        snapshot: toStudentSnapshot(parseSnapshot(q.questionSnapshot)),
        selectedChoiceIds: q.attemptAnswer?.selectedChoices.map((c) => c.choiceId.toString()) ?? [],
      })),
    };
  }

  /**
   * Kết quả lượt đã nộp (CS-14):
   * - Đáp án đúng + lời giải thích + đúng / sai từng câu chỉ lộ khi `visibility` là 'REVEALED' (giáo viên luôn thấy).
   * - `allowResponseReview`: học viên xem lại câu hỏi và lựa chọn của mình, nhưng không biết câu nào đúng / sai
   *   (đúng / sai từng câu cũng làm lộ đáp án) cho tới khi đáp án được công bố.
   */
  private formatResult(quiz: QuizRow, attempt: AttemptRow, visibility: AnswerVisibility, isTeacher = false) {
    const revealAnswers = visibility === 'REVEALED';
    const showResponses = revealAnswers || isTeacher || quiz.allowResponseReview;
    const questions = attempt.attemptQuestions.map((q) => {
      const snapshot = parseSnapshot(q.questionSnapshot);
      const selected = q.attemptAnswer?.selectedChoices.map((c) => c.choiceId.toString()) ?? [];
      return {
        id: q.id.toString(),
        orderIndex: q.orderIndex,
        maxScore: q.maxScore.toFixed(2),
        snapshot: toStudentSnapshot(snapshot),
        selectedChoiceIds: selected,
        isCorrect: revealAnswers ? (q.attemptAnswer?.isCorrect ?? false) : null,
        awardedScore: revealAnswers ? (fmt(q.attemptAnswer?.awardedScore) ?? '0.00') : null,
        correctChoiceIds: revealAnswers ? snapshot.choices.filter((c) => c.isCorrect).map((c) => c.id) : undefined,
        // Lời giải thích chỉ công bố cùng lúc với đáp án đúng
        explanation: revealAnswers ? (snapshot.explanation ?? null) : undefined,
        // Câu đã được chấm lại: cho điểm tất cả / loại khỏi đề (điểm tối đa 0) — CS-11
        creditAll: q.quizQuestion?.creditAll ?? false,
        dropped: q.maxScore.isZero(),
      };
    });
    const totalMax = attempt.attemptQuestions.reduce((s, q) => s.plus(q.maxScore), new Prisma.Decimal(0));
    return {
      id: attempt.id.toString(),
      quizId: attempt.quizId.toString(),
      // Tên đề cho banner / đường dẫn của trang kết quả
      quizTitle: quiz.title,
      studentId: attempt.studentId.toString(),
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      totalScore: fmt(attempt.totalScore),
      totalMaxScore: totalMax.toFixed(2),
      correctCount: attempt.attemptQuestions.filter((q) => q.attemptAnswer?.isCorrect).length,
      questionCount: questions.length,
      answerReview: quiz.answerReview,
      answersRevealed: revealAnswers,
      // Đề cho xem đáp án nhưng chưa tới lúc (còn lượt làm / đề chưa đóng)
      answersPending: visibility === 'PENDING',
      // Học viên được xem lại câu hỏi và lựa chọn của mình
      responsesVisible: showResponses,
      // Không cho xem lại → câu hỏi và lựa chọn không rời khỏi máy chủ, học viên chỉ nhận điểm
      questions: showResponses ? questions : [],
    };
  }

  private formatSummary(attempt: {
    id: bigint;
    attemptNumber: number;
    status: AttemptStatus;
    startedAt: Date | null;
    submittedAt: Date | null;
    totalScore: Prisma.Decimal | null;
  }) {
    return {
      id: attempt.id.toString(),
      attemptNumber: attempt.attemptNumber,
      status: attempt.status,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      totalScore: fmt(attempt.totalScore),
    };
  }

  /** Kiểm tra và chuẩn hóa đáp án gửi lên theo snapshot (chống chọn đáp án không thuộc câu hỏi) */
  private normalizeAnswers(attempt: AttemptRow, inputs: AttemptAnswerInputDto[]) {
    const byId = new Map(attempt.attemptQuestions.map((q) => [q.id.toString(), q]));
    return inputs.map((input) => {
      const question = byId.get(input.attemptQuestionId);
      if (!question) throw new BadRequestException('Câu hỏi không thuộc lượt làm bài này');
      const snapshot = parseSnapshot(question.questionSnapshot);
      const valid = new Set(snapshot.choices.map((c) => c.id));
      const choiceIds = [...new Set(input.choiceIds)];
      if (choiceIds.some((id) => !valid.has(id))) {
        throw new BadRequestException('Đáp án không thuộc câu hỏi này');
      }
      if (snapshot.questionType === 'SINGLE' && choiceIds.length > 1) {
        throw new BadRequestException('Câu hỏi một đáp án chỉ được chọn một lựa chọn');
      }
      return { question, choiceIds };
    });
  }

  /**
   * Lượt đang làm đã đến lúc phải chốt chưa: quá hạn chót + gia hạn kỹ thuật, hoặc giáo viên đã đóng đề / khóa học
   * lưu trữ. Dùng chung cho chốt khi truy cập và tác vụ định kỳ xếp việc chốt (QuizAttemptScheduler).
   */
  static isFinalizable(
    quiz: Pick<QuizRow, 'status' | 'dueAt' | 'durationMinutes'> & { course: { status: CourseStatus } },
    attempt: { status: AttemptStatus; startedAt: Date | null; deadlineAt?: Date | null },
    now = Date.now(),
  ): boolean {
    if (attempt.status !== AttemptStatus.IN_PROGRESS) return false;
    // Giáo viên đã đóng đề / khóa học lưu trữ → kết thúc lượt dở ngay với đáp án đã lưu
    if (quiz.status === ActivityStatus.CLOSED || quiz.course.status === CourseStatus.ARCHIVED) return true;
    return now > QuizAttemptService.attemptDeadline(quiz, attempt).getTime() + SUBMIT_GRACE_MS;
  }

  /** Tự nộp lượt đã quá hạn khi học viên quay lại / giáo viên mở bảng / việc nền `finalize.quiz-attempt` */
  private async finalizeIfExpired(quiz: QuizRow, attempt: AttemptRow): Promise<AttemptRow> {
    const now = Date.now();
    if (!QuizAttemptService.isFinalizable(quiz, attempt, now)) return attempt;
    const deadline = QuizAttemptService.attemptDeadline(quiz, attempt);
    const forcedEnd = quiz.status === ActivityStatus.CLOSED || quiz.course.status === CourseStatus.ARCHIVED;
    // Hệ thống tự nộp (hết giờ / đề đóng) — học viên không đứng ở màn hình kết quả nên được báo điểm
    await this.gradeAndFinalize(quiz, attempt, forcedEnd && now < deadline.getTime() ? new Date(now) : deadline, {
      notify: true,
    });
    return this.loadAttempt(quiz.id, attempt.id);
  }

  /**
   * Việc nền `finalize.quiz-attempt` (NC-A3): chốt MỘT lượt hết giờ. Idempotent — lượt đã chốt, chưa tới hạn
   * (vừa được gia hạn) hoặc không còn tồn tại thì bỏ qua. Không lọc đề trong thùng rác: lượt dở vẫn phải được chốt
   * để dữ liệu điểm nhất quán khi khôi phục đề.
   */
  async finalizeAttemptById(attemptId: bigint): Promise<{ finalized: boolean }> {
    const attempt = await this.prisma.quizAttempt.findUnique({ where: { id: attemptId }, include: attemptInclude });
    if (!attempt || attempt.status !== AttemptStatus.IN_PROGRESS) return { finalized: false };
    const quiz = await this.prisma.quiz.findUnique({ where: { id: attempt.quizId }, include: quizInclude });
    if (!quiz) return { finalized: false };
    const after = await this.finalizeIfExpired(quiz, attempt);
    return { finalized: after.status !== AttemptStatus.IN_PROGRESS };
  }

  /**
   * Học viên bị gỡ khỏi khóa học → chốt ngay mọi lượt đang dở của họ trong khóa (chấm với đáp án đã lưu)
   * để không còn lượt "treo" vô thời hạn; điểm vẫn được giữ như hồ sơ.
   */
  async finalizeStudentAttempts(courseId: bigint, studentId: bigint) {
    const open = await this.prisma.quizAttempt.findMany({
      where: { studentId, status: AttemptStatus.IN_PROGRESS, quiz: { courseId } },
      include: attemptInclude,
    });
    for (const attempt of open) {
      const quiz = await this.prisma.quiz.findUnique({ where: { id: attempt.quizId }, include: quizInclude });
      if (!quiz) continue;
      const deadline = QuizAttemptService.attemptDeadline(quiz, attempt);
      const now = new Date();
      await this.gradeAndFinalize(quiz, attempt, now < deadline ? now : deadline);
    }
    return open.length;
  }

  /**
   * Chốt mọi lượt dở của một đề đã quá hạn / đã đóng (gọi khi giáo viên đóng đề và trước khi lập bảng kết quả)
   * để bảng của giáo viên không hiện "Đang làm" với lượt đã hết giờ mà học viên không quay lại.
   */
  async finalizeOpenAttempts(quizId: bigint) {
    const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, include: quizInclude });
    if (!quiz) return 0;
    const open = await this.prisma.quizAttempt.findMany({
      where: { quizId, status: AttemptStatus.IN_PROGRESS },
      include: attemptInclude,
    });
    let finalized = 0;
    for (const attempt of open) {
      const after = await this.finalizeIfExpired(quiz, attempt);
      if (after.status !== AttemptStatus.IN_PROGRESS) finalized++;
    }
    return finalized;
  }

  /**
   * Chấm toàn bộ câu từ snapshot đã đóng băng + ghi điểm sổ trong một transaction.
   * Chỉ dùng đáp án đã lưu nháp trong CSDL (đã qua kiểm tra hạn lúc lưu).
   * `submittedAt` = thời điểm nộp thật, hoặc hạn chót nếu hệ thống tự nộp.
   * `notify`: báo điểm cho học viên (GRADE_POSTED) — bật khi hệ thống tự nộp; học viên tự bấm nộp thì đã thấy điểm
   * ngay trên màn hình kết quả nên không gửi thêm.
   */
  private async gradeAndFinalize(
    quiz: QuizRow,
    attempt: AttemptRow,
    submittedAt: Date,
    { notify = false }: { notify?: boolean } = {},
  ) {
    const changes: QuizGradeChanges | undefined = notify ? emptyQuizGradeChanges() : undefined;
    await this.prisma.$transaction(async (tx) => {
      // Chỉ lượt đang làm mới được chốt — chặn nộp hai lần (idempotent). UPDATE giữ khóa hàng tới khi commit,
      // nên một saveAnswers đang chạy song song phải chờ (hoặc đã commit xong trước đó).
      const locked = await tx.quizAttempt.updateMany({
        where: { id: attempt.id, status: AttemptStatus.IN_PROGRESS },
        data: { status: AttemptStatus.SUBMITTED, submittedAt },
      });
      if (locked.count === 0) return;

      // Đọc lại đáp án SAU khi đã khóa: đáp án tải trước transaction có thể đã bị lưu nháp đè lên
      const attemptQuestions = await tx.attemptQuestion.findMany({
        where: { attemptId: attempt.id },
        orderBy: { orderIndex: 'asc' },
        include: attemptInclude.attemptQuestions.include,
      });

      let total = new Prisma.Decimal(0);
      for (const q of attemptQuestions) {
        const selected = q.attemptAnswer?.selectedChoices.map((c) => c.choiceId.toString()) ?? [];
        const { isCorrect, awardedScore } = gradeQuestion(parseSnapshot(q.questionSnapshot), selected, q.maxScore, {
          creditAll: q.quizQuestion?.creditAll,
        });
        total = total.plus(awardedScore);
        await tx.attemptAnswer.upsert({
          where: { attemptQuestionId: q.id },
          create: { attemptQuestionId: q.id, isCorrect, awardedScore },
          update: { isCorrect, awardedScore },
          select: { id: true },
        });
      }

      await tx.quizAttempt.update({
        where: { id: attempt.id },
        data: { status: AttemptStatus.GRADED, totalScore: total, gradedAt: new Date() },
      });
      if (quiz.scoringEnabled) await this.gradeSync.syncStudentGrade(quiz.id, attempt.studentId, tx, { changes });
    });
    if (quiz.scoringEnabled) await bumpGradebook(this.cache, quiz.courseId);
    if (changes) await this.gradeSync.notifyGradeChanges(quiz, changes);
  }

  // ===========================================================================
  // HỌC VIÊN
  // ===========================================================================

  /** Trang đề kiểm tra: các lượt của tôi, cửa sổ làm bài, điểm ghi sổ theo chính sách */
  async getMyAttempts(courseId: bigint, quizId: bigint, studentId: bigint) {
    const quiz = await this.loadQuiz(courseId, quizId);
    if (quiz.status === ActivityStatus.DRAFT) {
      throw new ForbiddenException('Học viên không có quyền xem đề kiểm tra đang ở trạng thái nháp');
    }
    let attempts = await this.prisma.quizAttempt.findMany({
      where: { quizId, studentId },
      orderBy: { attemptNumber: 'asc' },
      include: attemptInclude,
    });
    // Lượt dở dang đã hết giờ → chốt ngay để trạng thái hiển thị đúng
    for (const a of attempts) {
      if (a.status === AttemptStatus.IN_PROGRESS) await this.finalizeIfExpired(quiz, a);
    }
    attempts = await this.prisma.quizAttempt.findMany({
      where: { quizId, studentId },
      orderBy: { attemptNumber: 'asc' },
      include: attemptInclude,
    });

    const [override, latestDueAt] = await Promise.all([this.loadOverride(quizId, studentId), this.latestDueAt(quiz)]);
    const window = QuizAttemptService.computeWindow(quiz, attempts, new Date(), override);
    // Điểm ghi sổ: ưu tiên điểm thật trong sổ điểm (giáo viên có thể đã sửa tay) để khớp với tab Điểm số
    const grade = quiz.gradeItem
      ? await this.prisma.grade.findUnique({
          where: { uk_grades_grade_item_student: { gradeItemId: quiz.gradeItem.id, studentId } },
          select: { score: true, gradingMethod: true },
        })
      : null;
    const gradeScore = grade?.score ?? aggregateAttemptScores(quiz.attemptGrading, attempts);
    const inProgress = attempts.find((a) => a.status === AttemptStatus.IN_PROGRESS);
    return {
      attempts: attempts.map((a) => this.formatSummary(a)),
      window,
      gradeScore: fmt(gradeScore),
      gradeOverridden: grade?.gradingMethod === GradingMethod.MANUAL,
      attemptGrading: quiz.attemptGrading,
      answerReview: quiz.answerReview,
      allowResponseReview: quiz.allowResponseReview,
      answerVisibility: QuizAttemptService.answerVisibility(quiz, window, latestDueAt),
      // Ngoại lệ riêng giáo viên cấp cho học viên này (CS-15) — để hiển thị "hạn riêng / thêm lượt"
      override: override
        ? { extraAttempts: override.extraAttempts, extraMinutes: override.extraMinutes, dueAt: override.dueAt }
        : null,
      inProgressDeadlineAt: inProgress ? QuizAttemptService.attemptDeadline(quiz, inProgress, override) : null,
      serverTime: new Date(),
    };
  }

  /** Bắt đầu lượt mới (hoặc trả lại lượt đang dở) — snapshot đề vào AttemptQuestion */
  async start(courseId: bigint, quizId: bigint, studentId: bigint): Promise<ReturnType<QuizAttemptService['formatInProgress']>> {
    const quiz = await this.loadQuiz(courseId, quizId);
    const [attempts, override] = await Promise.all([
      this.prisma.quizAttempt.findMany({
        where: { quizId, studentId },
        select: { id: true, status: true, attemptNumber: true },
      }),
      this.loadOverride(quizId, studentId),
    ]);
    const window = QuizAttemptService.computeWindow(quiz, attempts, new Date(), override);
    if (window.inProgressAttemptId) {
      const existing = await this.loadAttempt(quizId, BigInt(window.inProgressAttemptId));
      const finalized = await this.finalizeIfExpired(quiz, existing);
      if (finalized.status === AttemptStatus.IN_PROGRESS) return this.formatInProgress(quiz, finalized);
      // Lượt dở đã tự nộp → tính lại cửa sổ với trạng thái mới
      return this.start(courseId, quizId, studentId);
    }
    if (!window.canStart) {
      if (window.reason === 'DRAFT') throw new ForbiddenException(BLOCK_MESSAGES.DRAFT);
      throw new ConflictException(BLOCK_MESSAGES[window.reason!]);
    }

    const questions = await this.prisma.quizQuestion.findMany({
      where: { quizId },
      orderBy: { orderIndex: 'asc' },
      select: { id: true, maxScore: true, questionSnapshot: true },
    });
    const ordered = quiz.shuffleQuestions ? shuffle(questions) : questions;
    const startedAt = new Date();
    // Chốt hạn chót ngay lúc bắt đầu (đã cộng phút thêm / hạn riêng) — đổi cấu hình đề sau đó không làm lượt này
    // bị tự nộp sớm
    const deadlineAt = QuizAttemptService.deadlineOf(quiz, startedAt, override);
    // Số lượt kế tiếp = lớn nhất + 1 (không dùng số lượng: lượt bị giáo viên hủy để lại khoảng trống — CS-15)
    const nextNumber = attempts.reduce((max, a) => Math.max(max, a.attemptNumber), 0) + 1;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const attempt = await tx.quizAttempt.create({
          data: {
            quizId,
            studentId,
            attemptNumber: nextNumber,
            status: AttemptStatus.IN_PROGRESS,
            startedAt,
            deadlineAt,
          },
          select: { id: true },
        });
        await tx.attemptQuestion.createMany({
          data: ordered.map((q, i) => {
            const snapshot = parseSnapshot(q.questionSnapshot);
            const choices = quiz.shuffleChoices ? shuffle(snapshot.choices) : snapshot.choices;
            return {
              attemptId: attempt.id,
              quizQuestionId: q.id,
              orderIndex: i + 1,
              maxScore: q.maxScore,
              questionSnapshot: JSON.parse(JSON.stringify({ ...snapshot, choices })) as Prisma.InputJsonValue,
            };
          }),
        });
        return attempt;
      });
      // Sổ điểm coi ô "đã có lượt làm" là đang chờ điểm, không phải thiếu bài (CS-01) → làm mới bộ đệm
      if (quiz.scoringEnabled) await bumpGradebook(this.cache, quiz.courseId);
      return this.formatInProgress(quiz, await this.loadAttempt(quizId, created.id));
    } catch (error) {
      // Hai yêu cầu bắt đầu cùng lúc → unique (quizId, studentId, attemptNumber) chặn lượt trùng
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Bạn đang có một lượt làm bài khác, vui lòng tải lại trang');
      }
      throw error;
    }
  }

  /** Lấy lượt đang làm (tiếp tục sau khi tải lại trang); lượt đã nộp → kết quả */
  async getAttempt(courseId: bigint, quizId: bigint, attemptId: bigint, studentId: bigint) {
    const quiz = await this.loadQuiz(courseId, quizId);
    let attempt = await this.loadAttempt(quizId, attemptId);
    this.assertOwner(attempt, studentId);
    attempt = await this.finalizeIfExpired(quiz, attempt);
    if (attempt.status === AttemptStatus.IN_PROGRESS) return { mode: 'IN_PROGRESS' as const, attempt: this.formatInProgress(quiz, attempt) };
    return { mode: 'RESULT' as const, attempt: this.formatResult(quiz, attempt, await this.visibilityFor(quiz, studentId)) };
  }

  /**
   * Lưu nháp đáp án (gọi mỗi khi học viên đổi lựa chọn).
   * `answeredAt`: thời điểm học viên chọn (đã bù lệch giờ với máy chủ) — trong khoảng gia hạn kỹ thuật
   * sau hạn chót chỉ nhận đáp án đã chọn trước hạn. CS-19: kẹp trong [max(startedAt, now − gia hạn), now] —
   * không tin giá trị lớn hơn giờ máy chủ, cũng không cho "khai lùi" quá khoảng gia hạn.
   * Lượt đã kết thúc → 409 kèm mã ATTEMPT_ENDED (CS-16).
   */
  async saveAnswers(
    courseId: bigint,
    quizId: bigint,
    attemptId: bigint,
    studentId: bigint,
    inputs: AttemptAnswerInputDto[],
    answeredAtInput?: string,
  ) {
    const quiz = await this.loadQuiz(courseId, quizId);
    let attempt = await this.loadAttempt(quizId, attemptId);
    this.assertOwner(attempt, studentId);
    attempt = await this.finalizeIfExpired(quiz, attempt);
    if (attempt.status !== AttemptStatus.IN_PROGRESS) {
      throw attemptEnded('Lượt làm bài đã kết thúc, không thể lưu thêm đáp án');
    }
    const deadlineAt = QuizAttemptService.attemptDeadline(quiz, attempt);
    const now = new Date();
    const answeredAt = clampAnsweredAt(answeredAtInput, attempt.startedAt, now);
    if (answeredAt > deadlineAt) {
      throw attemptEnded('Đã hết giờ làm bài, đáp án chọn sau hạn không được ghi nhận');
    }
    const answers = this.normalizeAnswers(attempt, inputs);

    await this.prisma.$transaction(async (tx) => {
      // Khóa lượt trong transaction: nếu đã bị chốt (tự nộp / giáo viên đóng đề) ngay trước đó thì không ghi đè
      // đáp án sau khi đã chấm; UPDATE giữ khóa hàng nên gradeAndFinalize chạy song song phải chờ lưu xong.
      const locked = await tx.quizAttempt.updateMany({
        where: { id: attempt.id, status: AttemptStatus.IN_PROGRESS },
        data: { status: AttemptStatus.IN_PROGRESS },
      });
      if (locked.count === 0) {
        throw attemptEnded('Lượt làm bài đã kết thúc, không thể lưu thêm đáp án');
      }
      for (const { question, choiceIds } of answers) {
        const answer = await tx.attemptAnswer.upsert({
          where: { attemptQuestionId: question.id },
          create: { attemptQuestionId: question.id, answeredAt },
          update: { answeredAt },
          select: { id: true },
        });
        await tx.attemptAnswerChoice.deleteMany({ where: { attemptAnswerId: answer.id } });
        if (choiceIds.length) {
          await tx.attemptAnswerChoice.createMany({
            data: choiceIds.map((choiceId) => ({ attemptAnswerId: answer.id, choiceId: BigInt(choiceId) })),
          });
        }
      }
    });
    return { saved: answers.length, deadlineAt, serverTime: new Date() };
  }

  /**
   * Nộp bài: chốt lượt và chấm tự động.
   * Không nhận đáp án trong request — chỉ chấm những gì đã lưu nháp qua saveAnswers (nơi duy nhất kiểm tra hạn),
   * nên không có đường nào đưa đáp án chọn sau giờ vào bài. submittedAt = min(thời điểm nộp, hạn chót).
   */
  async submit(courseId: bigint, quizId: bigint, attemptId: bigint, studentId: bigint) {
    const quiz = await this.loadQuiz(courseId, quizId);
    const attempt = await this.loadAttempt(quizId, attemptId);
    this.assertOwner(attempt, studentId);
    if (attempt.status !== AttemptStatus.IN_PROGRESS) {
      // Đã nộp trước đó (bấm hai lần / mất mạng) → trả lại kết quả, không lỗi
      return this.formatResult(quiz, attempt, await this.visibilityFor(quiz, studentId));
    }
    const deadlineAt = QuizAttemptService.attemptDeadline(quiz, attempt);
    const now = new Date();
    await this.gradeAndFinalize(quiz, attempt, now < deadlineAt ? now : deadlineAt);
    const graded = await this.loadAttempt(quizId, attemptId);
    return this.formatResult(quiz, graded, await this.visibilityFor(quiz, studentId));
  }

  /** Kết quả một lượt — học viên (chủ lượt) hoặc giáo viên phụ trách / admin (luôn thấy đáp án) */
  async getResult(courseId: bigint, quizId: bigint, attemptId: bigint, viewer: Viewer) {
    const quiz = await this.loadQuiz(courseId, quizId);
    let attempt = await this.loadAttempt(quizId, attemptId);
    const isTeacher = viewer.role === UserRole.TEACHER || viewer.role === UserRole.ADMIN;
    if (!isTeacher) {
      this.assertOwner(attempt, viewer.id);
      attempt = await this.finalizeIfExpired(quiz, attempt);
    }
    if (attempt.status === AttemptStatus.IN_PROGRESS) {
      throw new ConflictException('Lượt làm bài chưa được nộp');
    }
    const result = this.formatResult(
      quiz,
      attempt,
      isTeacher ? 'REVEALED' : await this.visibilityFor(quiz, viewer.id),
      isTeacher,
    );
    if (!isTeacher) return result;
    const student = await this.prisma.user.findUnique({ where: { id: attempt.studentId }, select: studentSelect });
    return {
      ...result,
      student: student && { ...student, id: student.id.toString() },
    };
  }

  // ===========================================================================
  // GIÁO VIÊN
  // ===========================================================================

  /**
   * Bảng lượt làm bài theo từng học viên đang tham gia khóa học — NC-A2: phân trang, lọc và tìm ở máy chủ;
   * số liệu tổng hợp đếm bằng `count` / `groupBy` thay vì tải mọi lượt làm của cả lớp.
   */
  async listForTeacher(
    courseId: bigint,
    quizId: bigint,
    query: { page?: number; limit?: number; filter?: AttemptListFilter; search?: string } = {},
  ) {
    const quiz = await this.loadQuiz(courseId, quizId);
    await this.finalizeOpenAttempts(quizId);
    const pageInfo = resolvePage(query);

    const activeStudent: Prisma.UserWhereInput = {
      enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } },
    };
    const byFilter: Record<AttemptListFilter, Prisma.UserWhereInput> = {
      all: {},
      attempted: { quizAttempts: { some: { quizId } } },
      inProgress: { quizAttempts: { some: { quizId, status: AttemptStatus.IN_PROGRESS } } },
      missing: { quizAttempts: { none: { quizId } } },
    };
    const search = query.search?.trim();
    const enrollmentWhere: Prisma.EnrollmentWhereInput = {
      courseId,
      status: EnrollmentStatus.ACTIVE,
      student: {
        AND: [
          byFilter[query.filter ?? 'all'],
          search
            ? {
                OR: [
                  { fullName: { contains: search, mode: 'insensitive' } },
                  { email: { contains: search, mode: 'insensitive' } },
                ],
              }
            : {},
        ],
      },
    };

    const [total, enrollments, enrolled, attemptedGroups, inProgressGroups, totalAttempts, overriddenCount, averageScore] =
      await Promise.all([
        this.prisma.enrollment.count({ where: enrollmentWhere }),
        this.prisma.enrollment.findMany({
          where: enrollmentWhere,
          select: { student: { select: studentSelect } },
          // Thêm khóa phụ để thứ tự ổn định giữa các trang khi trùng họ tên
          orderBy: [{ student: { fullName: 'asc' } }, { studentId: 'asc' }],
          skip: pageInfo.skip,
          take: pageInfo.take,
        }),
        this.prisma.enrollment.count({ where: { courseId, status: EnrollmentStatus.ACTIVE } }),
        this.prisma.quizAttempt.groupBy({ by: ['studentId'], where: { quizId, student: activeStudent } }),
        this.prisma.quizAttempt.groupBy({
          by: ['studentId'],
          where: { quizId, status: AttemptStatus.IN_PROGRESS, student: activeStudent },
        }),
        this.prisma.quizAttempt.count({ where: { quizId, student: activeStudent } }),
        quiz.gradeItem
          ? this.prisma.grade.count({
              where: { gradeItemId: quiz.gradeItem.id, gradingMethod: GradingMethod.MANUAL, student: activeStudent },
            })
          : Promise.resolve(0),
        this.classAverageScore(quiz, activeStudent),
      ]);

    const studentIds = enrollments.map((e) => e.student.id);
    const [attempts, grades, overrides] = studentIds.length
      ? await Promise.all([
          this.prisma.quizAttempt.findMany({
            where: { quizId, studentId: { in: studentIds } },
            orderBy: { attemptNumber: 'asc' },
            select: { id: true, studentId: true, attemptNumber: true, status: true, startedAt: true, submittedAt: true, totalScore: true },
          }),
          quiz.gradeItem
            ? this.prisma.grade.findMany({
                where: { gradeItemId: quiz.gradeItem.id, studentId: { in: studentIds } },
                select: { studentId: true, score: true, gradingMethod: true },
              })
            : Promise.resolve([]),
          this.prisma.quizOverride.findMany({
            where: { quizId, studentId: { in: studentIds } },
            select: { studentId: true, updatedAt: true, ...overrideSelect },
          }),
        ])
      : [[], [], []];
    const gradeByStudent = new Map(grades.map((g) => [g.studentId, g.score]));
    const overriddenStudents = new Set(grades.filter((g) => g.gradingMethod === GradingMethod.MANUAL).map((g) => g.studentId));
    const overrideByStudent = new Map(overrides.map((o) => [o.studentId, o]));
    const byStudent = new Map<bigint, typeof attempts>();
    for (const a of attempts) byStudent.set(a.studentId, [...(byStudent.get(a.studentId) ?? []), a]);

    const rows = enrollments.map(({ student }) => {
      const mine = byStudent.get(student.id) ?? [];
      const inProgress = mine.some((a) => a.status === AttemptStatus.IN_PROGRESS);
      const finished = mine.filter((a) => a.status === AttemptStatus.GRADED);
      const override = overrideByStudent.get(student.id) ?? null;
      return {
        student: { ...student, id: student.id.toString() },
        attempts: mine.map((a) => this.formatSummary(a)),
        attemptCount: mine.length,
        inProgress,
        bestScore: fmt(aggregateAttemptScores('HIGHEST', finished)),
        latestScore: fmt(finished.length ? finished[finished.length - 1].totalScore : null),
        gradeScore: fmt(gradeByStudent.get(student.id) ?? aggregateAttemptScores(quiz.attemptGrading, finished)),
        // Giáo viên đã sửa tay trong sổ điểm → điểm sổ có thể khác điểm các lượt làm
        gradeOverridden: overriddenStudents.has(student.id),
        lastSubmittedAt: finished.length ? finished[finished.length - 1].submittedAt : null,
        // Ngoại lệ riêng (CS-15)
        override: override
          ? {
              extraAttempts: override.extraAttempts,
              extraMinutes: override.extraMinutes,
              dueAt: override.dueAt,
              updatedAt: override.updatedAt,
            }
          : null,
      };
    });
    return {
      ...toPaginated(rows, total, pageInfo),
      // Số liệu cả lớp — không phụ thuộc bộ lọc / trang đang xem
      summary: {
        enrolled,
        attempted: attemptedGroups.length,
        notAttempted: enrolled - attemptedGroups.length,
        inProgress: inProgressGroups.length,
        averageScore,
        /** Tổng số lượt làm của học viên đang tham gia (cảnh báo "đề chưa có lượt làm") */
        totalAttempts,
        /** Số học viên có điểm sổ do giáo viên sửa tay */
        overriddenCount,
      },
      window: QuizAttemptService.computeWindow(quiz, []),
      attemptGrading: quiz.attemptGrading,
      answerReview: quiz.answerReview,
      quizStatus: quiz.status,
      durationMinutes: quiz.durationMinutes,
      maxAttempts: quiz.maxAttempts,
      dueAt: quiz.dueAt,
      totalMaxScore: fmt(quiz.gradeItem?.maxScore) ?? null,
      // Giờ máy chủ → trang giáo viên hiển thị "Đang mở / Đã hết hạn" không phụ thuộc đồng hồ máy khách
      serverTime: new Date(),
    };
  }

  /**
   * Điểm trung bình lớp (thang điểm đề): điểm sổ của học viên nếu có, không thì điểm tính theo chính sách nhiều lượt
   * từ các lượt đã chấm — cùng quy tắc với cột "Điểm" của bảng. Chỉ tải điểm sổ và lượt đã chấm của học viên
   * chưa có điểm sổ.
   */
  private async classAverageScore(quiz: QuizRow, activeStudent: Prisma.UserWhereInput): Promise<string | null> {
    const gradeItemId = quiz.gradeItem?.id;
    const [grades, finished] = await Promise.all([
      gradeItemId
        ? this.prisma.grade.findMany({ where: { gradeItemId, student: activeStudent }, select: { score: true } })
        : Promise.resolve([]),
      this.prisma.quizAttempt.findMany({
        where: {
          quizId: quiz.id,
          status: AttemptStatus.GRADED,
          student: gradeItemId
            ? { AND: [activeStudent, { receivedGrades: { none: { gradeItemId } } }] }
            : activeStudent,
        },
        orderBy: { attemptNumber: 'asc' },
        select: { studentId: true, attemptNumber: true, totalScore: true },
      }),
    ]);
    const byStudent = new Map<bigint, typeof finished>();
    for (const a of finished) byStudent.set(a.studentId, [...(byStudent.get(a.studentId) ?? []), a]);
    const scores = [
      ...grades.map((g) => fmt(g.score)),
      ...[...byStudent.values()].map((list) => fmt(aggregateAttemptScores(quiz.attemptGrading, list))),
    ]
      .filter((s): s is string => s !== null)
      .map(Number);
    return scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : null;
  }

  /**
   * CS-12: đếm học viên ĐÃ được xem đáp án (theo chế độ hiện tại của đề) mà sau thay đổi `change` lại bắt đầu được
   * lượt mới — tức là có thể làm lại sau khi đã thấy đáp án. Dùng trước khi tăng lượt, gia hạn, mở lại đề,
   * cấp ngoại lệ riêng. Trả 0 khi đề không cho xem đáp án.
   */
  async countAnswerExposure(
    quizId: bigint,
    change: {
      maxAttempts?: number;
      openAt?: Date;
      dueAt?: Date;
      status?: ActivityStatus;
      /** Ngoại lệ mới cho một học viên (undefined = giữ nguyên; null = bỏ ngoại lệ) */
      override?: { studentId: bigint; value: AttemptOverride | null };
      removedAttempt?: { studentId: bigint; id: bigint };
    },
  ): Promise<number> {
    const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, include: quizInclude });
    if (!quiz) return 0;
    const studentId = change.override?.studentId ?? change.removedAttempt?.studentId;
    const revealed = await this.prisma.quizAnswerReveal.findMany({ where: { quizId, studentId }, select: { studentId: true } });
    if (!revealed.length && quiz.answerReview === AnswerReviewMode.NEVER) return 0;
    const [attempts, overrides, latestDueAt] = await Promise.all([
      this.prisma.quizAttempt.findMany({
        where: {
          quizId,
          studentId,
        },
        select: { id: true, status: true, studentId: true },
      }),
      this.prisma.quizOverride.findMany({ where: { quizId }, select: { studentId: true, ...overrideSelect } }),
      this.latestDueAt(quiz),
    ]);
    const overrideOf = new Map(overrides.map((o) => [o.studentId, o]));
    const byStudent = new Map<bigint, typeof attempts>();
    const alreadyRevealed = new Set(revealed.map((r) => r.studentId));
    for (const id of alreadyRevealed) byStudent.set(id, []);
    for (const a of attempts) {
      const group = byStudent.get(a.studentId);
      if (group) group.push(a);
      else byStudent.set(a.studentId, [a]);
    }

    const now = new Date();
    const after = {
      ...quiz,
      maxAttempts: change.maxAttempts ?? quiz.maxAttempts,
      openAt: change.openAt ?? quiz.openAt,
      dueAt: change.dueAt ?? quiz.dueAt,
      status: change.status ?? quiz.status,
    };
    let exposed = 0;
    for (const [studentId, mine] of byStudent) {
      const current = overrideOf.get(studentId) ?? null;
      const before = QuizAttemptService.computeWindow(quiz, mine, now, current);
      const couldReview = mine.some((a) => a.status !== AttemptStatus.IN_PROGRESS) &&
        QuizAttemptService.answerVisibility(quiz, before, latestDueAt, now) === 'REVEALED';
      if (!alreadyRevealed.has(studentId) && !couldReview) continue;
      const nextOverride =
        change.override && change.override.studentId === studentId ? change.override.value : current;
      const removedId = change.removedAttempt?.id;
      const remaining = removedId === undefined ? mine : mine.filter((a) => a.id !== removedId);
      if (QuizAttemptService.computeWindow(after, remaining, now, nextOverride).canStart) exposed++;
    }
    return exposed;
  }

  /** Ném 409 ANSWERS_EXPOSED nếu thay đổi cho học viên đã xem đáp án làm lại (trừ khi giáo viên đã xác nhận) */
  async assertNoAnswerExposure(
    quizId: bigint,
    change: Parameters<QuizAttemptService['countAnswerExposure']>[1],
    acknowledged?: boolean,
  ) {
    if (acknowledged) return;
    const count = await this.countAnswerExposure(quizId, change);
    if (count > 0) {
      throw new ConflictException({
        message: `${count} học viên đã được xem đáp án và sẽ có thể làm lại sau thay đổi này. Hãy xác nhận nếu vẫn muốn tiếp tục.`,
        code: ANSWERS_EXPOSED,
        errors: { code: ANSWERS_EXPOSED, count: String(count) },
      });
    }
  }

  // ----- Ngoại lệ theo học viên (CS-15) -----

  async listOverrides(courseId: bigint, quizId: bigint) {
    await this.loadQuiz(courseId, quizId);
    const rows = await this.prisma.quizOverride.findMany({
      where: { quizId },
      orderBy: { createdAt: 'asc' },
      include: { student: { select: studentSelect } },
    });
    return rows.map((row) => ({
      id: row.id.toString(),
      studentId: row.studentId.toString(),
      student: { ...row.student, id: row.student.id.toString() },
      extraAttempts: row.extraAttempts,
      extraMinutes: row.extraMinutes,
      dueAt: row.dueAt,
      updatedAt: row.updatedAt,
    }));
  }

  /**
   * Thêm / sửa ngoại lệ của một học viên: thêm lượt, thêm phút, hạn riêng. Lượt đang làm dở được nới hạn chót
   * theo ngoại lệ mới (không bao giờ rút ngắn lượt đang làm).
   */
  async upsertOverride(courseId: bigint, quizId: bigint, studentId: bigint, actorId: bigint, dto: UpsertQuizOverrideDto) {
    await assertCourseWritable(this.prisma, courseId);
    const quiz = await this.loadQuiz(courseId, quizId);
    if (quiz.status === ActivityStatus.CLOSED) {
      throw new ConflictException('Đề kiểm tra đã đóng — hãy mở lại đề trước khi cấp ngoại lệ cho học viên');
    }
    const enrolled = await this.prisma.enrollment.findFirst({
      where: { courseId, studentId, status: EnrollmentStatus.ACTIVE },
      select: { id: true },
    });
    if (!enrolled) throw new NotFoundException('Học viên không tham gia khóa học này');

    const dueAt = dto.dueAt ? new Date(dto.dueAt) : null;
    if (dueAt && dueAt <= quiz.openAt) {
      throw new BadRequestException('Hạn riêng phải sau thời gian mở đề kiểm tra');
    }
    const value: AttemptOverride = {
      extraAttempts: dto.extraAttempts ?? 0,
      extraMinutes: dto.extraMinutes ?? 0,
      dueAt,
    };
    if (!value.extraAttempts && !value.extraMinutes && !value.dueAt) {
      throw new BadRequestException('Ngoại lệ phải có ít nhất một thay đổi: thêm lượt, thêm phút hoặc hạn riêng');
    }
    await this.assertNoAnswerExposure(quizId, { override: { studentId, value } }, dto.acknowledgeAnswerExposure);

    const before = await this.loadOverride(quizId, studentId);
    const saved = await this.prisma.$transaction(async (tx) => {
      const row = await tx.quizOverride.upsert({
        where: { uk_quiz_overrides_quiz_student: { quizId, studentId } },
        create: { quizId, studentId, createdBy: actorId, ...value },
        update: { ...value, createdBy: actorId },
      });
      await this.extendOpenAttempt(tx, quiz, studentId, value);
      await this.audit?.recordIn(tx, {
        actorId,
        action: AuditAction.OVERRIDE_CHANGED,
        entityType: 'QuizOverride',
        entityId: row.id,
        before: before ? overrideJson(before) : null,
        after: { quizId: quizId.toString(), studentId: studentId.toString(), ...overrideJson(value) },
      });
      return row;
    });
    // Hạn riêng đổi → ô "quá hạn / thiếu điểm" của học viên trong sổ điểm đổi theo
    await bumpGradebook(this.cache, courseId);
    return {
      id: saved.id.toString(),
      studentId: saved.studentId.toString(),
      extraAttempts: saved.extraAttempts,
      extraMinutes: saved.extraMinutes,
      dueAt: saved.dueAt,
      updatedAt: saved.updatedAt,
    };
  }

  async removeOverride(courseId: bigint, quizId: bigint, studentId: bigint, actorId: bigint, acknowledged = false) {
    await assertCourseWritable(this.prisma, courseId);
    await this.loadQuiz(courseId, quizId);
    const existing = await this.prisma.quizOverride.findUnique({
      where: { uk_quiz_overrides_quiz_student: { quizId, studentId } },
    });
    if (!existing) throw new NotFoundException('Học viên này không có ngoại lệ riêng');
    await this.assertNoAnswerExposure(quizId, { override: { studentId, value: null } }, acknowledged);
    await this.prisma.$transaction(async (tx) => {
      await tx.quizOverride.delete({ where: { id: existing.id } });
      await this.audit?.recordIn(tx, {
        actorId,
        action: AuditAction.OVERRIDE_CHANGED,
        entityType: 'QuizOverride',
        entityId: existing.id,
        before: { quizId: quizId.toString(), studentId: studentId.toString(), ...overrideJson(existing) },
        after: null,
      });
    });
    await bumpGradebook(this.cache, courseId);
    return { id: existing.id.toString() };
  }

  /** Nới hạn chót của lượt đang làm theo ngoại lệ mới (CS-15: gia hạn cứu được lượt đang làm) */
  private async extendOpenAttempt(tx: Prisma.TransactionClient, quiz: QuizRow, studentId: bigint, override: AttemptOverride | null) {
    const open = await tx.quizAttempt.findFirst({
      where: { quizId: quiz.id, studentId, status: AttemptStatus.IN_PROGRESS },
      select: { id: true, startedAt: true, deadlineAt: true },
    });
    if (!open) return;
    const next = QuizAttemptService.deadlineOf(quiz, open.startedAt, override);
    const current = QuizAttemptService.attemptDeadline(quiz, open);
    if (next > current) await tx.quizAttempt.update({ where: { id: open.id }, data: { deadlineAt: next } });
  }

  /** Đề được gia hạn (hạn đóng / thời lượng tăng) → nới hạn chót các lượt đang làm (không rút ngắn) */
  async extendOpenAttempts(quizId: bigint) {
    const quiz = await this.prisma.quiz.findUnique({ where: { id: quizId }, include: quizInclude });
    if (!quiz) return 0;
    const [open, overrides] = await Promise.all([
      this.prisma.quizAttempt.findMany({
        where: { quizId, status: AttemptStatus.IN_PROGRESS },
        select: { id: true, studentId: true, startedAt: true, deadlineAt: true },
      }),
      this.prisma.quizOverride.findMany({ where: { quizId }, select: { studentId: true, ...overrideSelect } }),
    ]);
    const overrideOf = new Map(overrides.map((o) => [o.studentId, o]));
    let extended = 0;
    for (const attempt of open) {
      const next = QuizAttemptService.deadlineOf(quiz, attempt.startedAt, overrideOf.get(attempt.studentId));
      if (next > QuizAttemptService.attemptDeadline(quiz, attempt)) {
        await this.prisma.quizAttempt.update({ where: { id: attempt.id }, data: { deadlineAt: next } });
        extended++;
      }
    }
    return extended;
  }

  /**
   * "Hủy lượt" (CS-15): xóa một lượt làm của học viên (vd. rớt mạng bị tự nộp) để trả lại lượt đó.
   * Nhật ký ghi lại bản chụp điểm của lượt; điểm sổ được tính lại từ các lượt còn lại (không còn lượt nào →
   * xóa điểm tự động; điểm giáo viên sửa tay giữ nguyên).
   */
  async deleteAttempt(courseId: bigint, quizId: bigint, attemptId: bigint, actorId: bigint, acknowledged = false) {
    await assertCourseWritable(this.prisma, courseId);
    const quiz = await this.loadQuiz(courseId, quizId);
    const attempt = await this.loadAttempt(quizId, attemptId);
    if (attempt.status === AttemptStatus.IN_PROGRESS) {
      throw new ConflictException('Học viên đang làm lượt này. Hãy chờ nộp bài hoặc hết giờ rồi mới hủy lượt.');
    }
    await this.assertNoAnswerExposure(quizId, { removedAttempt: { studentId: attempt.studentId, id: attemptId } }, acknowledged);
    const changes = emptyQuizGradeChanges();
    await this.prisma.$transaction(async (tx) => {
      const deleted = await tx.quizAttempt.deleteMany({
        where: { id: attempt.id, status: { not: AttemptStatus.IN_PROGRESS } },
      });
      if (deleted.count === 0) throw new ConflictException('Lượt làm bài vừa thay đổi, vui lòng tải lại trang');
      await this.audit?.recordIn(tx, {
        actorId,
        action: AuditAction.QUIZ_ATTEMPT_DELETED,
        entityType: 'QuizAttempt',
        entityId: attempt.id,
        before: {
          quizId: quizId.toString(),
          studentId: attempt.studentId.toString(),
          attemptNumber: attempt.attemptNumber,
          status: attempt.status,
          startedAt: attempt.startedAt?.toISOString() ?? null,
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          totalScore: fmt(attempt.totalScore),
        },
        after: null,
      });
      if (quiz.scoringEnabled) {
        await this.gradeSync.syncStudentGrade(quizId, attempt.studentId, tx, {
          actorId,
          reason: `Hủy lượt làm bài số ${attempt.attemptNumber}`,
          removeWhenEmpty: true,
          changes,
        });
      }
    });
    await bumpGradebook(this.cache, courseId);
    // Điểm sổ tính lại từ các lượt còn lại → báo điểm mới; không còn lượt nào → thu hồi thông báo điểm cũ
    await this.gradeSync.notifyGradeChanges(quiz, changes);
    return { id: attempt.id.toString() };
  }

  // ----- Chấm lại một câu hỏi (CS-11) -----

  /**
   * Chấm lại một câu trong đề đã có lượt làm, ba kiểu:
   * - CHANGE_ANSWER: đổi đáp án đúng (sửa bản chụp câu hỏi của đề và của từng lượt làm).
   * - CREDIT_ALL: mọi lượt được trọn điểm câu này.
   * - DROP: loại câu — điểm tối đa của câu thành 0, tổng điểm đề (và thang điểm sổ) giảm theo.
   * Mọi thay đổi trong MỘT giao dịch: bản chụp, điểm từng câu, tổng điểm từng lượt, điểm sổ (ghi lịch sử
   * "Chấm lại"), nhật ký hệ thống.
   */
  async regradeQuestion(
    courseId: bigint,
    quizId: bigint,
    quizQuestionId: bigint,
    actorId: bigint,
    dto: RegradeQuestionDto,
  ) {
    await assertCourseWritable(this.prisma, courseId);
    const quiz = await this.loadQuiz(courseId, quizId);
    if (quiz.status === ActivityStatus.DRAFT) {
      throw new ConflictException('Đề nháp chưa có lượt làm — hãy sửa câu hỏi trực tiếp thay vì chấm lại');
    }
    const quizQuestion = await this.prisma.quizQuestion.findFirst({ where: { id: quizQuestionId, quizId } });
    if (!quizQuestion) throw new NotFoundException('Câu hỏi không tồn tại trong đề kiểm tra này');

    const snapshot = parseSnapshot(quizQuestion.questionSnapshot);
    if (quizQuestion.maxScore.isZero()) throw new ConflictException('Câu hỏi này đã bị loại khỏi đề');
    let correctIds: Set<string> | null = null;
    if (dto.mode === 'CHANGE_ANSWER') {
      const ids = [...new Set(dto.correctChoiceIds ?? [])];
      const valid = new Set(snapshot.choices.map((c) => c.id));
      if (!ids.length) throw new BadRequestException('Hãy chọn ít nhất một đáp án đúng mới');
      if (ids.some((id) => !valid.has(id))) throw new BadRequestException('Đáp án đúng mới không thuộc câu hỏi này');
      if (snapshot.questionType === 'SINGLE' && ids.length !== 1) {
        throw new BadRequestException('Câu hỏi một đáp án phải có đúng một đáp án đúng');
      }
      if (snapshot.questionType === 'MULTIPLE' && ids.length === snapshot.choices.length) {
        throw new BadRequestException('Câu hỏi nhiều đáp án phải còn ít nhất một lựa chọn sai');
      }
      const current = snapshot.choices.filter((c) => c.isCorrect).map((c) => c.id).sort();
      if (!quizQuestion.creditAll && current.join(',') === [...ids].sort().join(',')) {
        throw new BadRequestException('Đáp án đúng mới trùng với đáp án hiện tại');
      }
      correctIds = new Set(ids);
    } else if (dto.mode === 'CREDIT_ALL' && quizQuestion.creditAll) {
      throw new ConflictException('Câu hỏi này đã được cho điểm tất cả');
    }

    const withCorrect = <T extends { id: string; isCorrect: boolean }>(choices: T[]) =>
      correctIds ? choices.map((c) => ({ ...c, isCorrect: correctIds.has(c.id) })) : choices;
    const reason = dto.reason?.trim() ? `Chấm lại: ${dto.reason.trim()}`.slice(0, 255) : 'Chấm lại';

    // Gom thay đổi điểm sổ; tạo mới mỗi lần chạy giao dịch để lần chạy bị hủy không để lại dữ liệu báo sai
    let changes = emptyQuizGradeChanges();
    const run = () =>
      this.prisma.$transaction(
        async (tx) => {
          changes = emptyQuizGradeChanges();
          // 1. Câu hỏi trong đề
          const raw = (quizQuestion.questionSnapshot ?? {}) as Record<string, Prisma.JsonValue>;
          await tx.quizQuestion.update({
            where: { id: quizQuestion.id },
            data: {
              ...(correctIds
                ? { questionSnapshot: { ...raw, choices: withCorrect(snapshot.choices) } as unknown as Prisma.InputJsonObject }
                : {}),
              creditAll: dto.mode === 'CREDIT_ALL',
              ...(dto.mode === 'DROP' ? { maxScore: new Prisma.Decimal(0) } : {}),
            },
          });

          // 2. Bản chụp trong từng lượt + chấm lại câu đó
          const rows = await tx.attemptQuestion.findMany({
            where: { quizQuestionId: quizQuestion.id },
            include: {
              attempt: { select: { id: true, status: true, studentId: true } },
              attemptAnswer: { include: { selectedChoices: { select: { choiceId: true } } } },
            },
          });
          const touchedAttempts = new Set<bigint>();
          for (const row of rows) {
            const rowRaw = (row.questionSnapshot ?? {}) as Record<string, Prisma.JsonValue>;
            const rowSnapshot = parseSnapshot(row.questionSnapshot);
            const nextSnapshot = correctIds ? { ...rowSnapshot, choices: withCorrect(rowSnapshot.choices) } : rowSnapshot;
            const maxScore = dto.mode === 'DROP' ? new Prisma.Decimal(0) : row.maxScore;
            await tx.attemptQuestion.update({
              where: { id: row.id },
              data: {
                ...(correctIds
                  ? { questionSnapshot: { ...rowRaw, choices: nextSnapshot.choices } as unknown as Prisma.InputJsonObject }
                  : {}),
                ...(dto.mode === 'DROP' ? { maxScore } : {}),
              },
            });
            // Lượt đang làm: chỉ cập nhật bản chụp, sẽ được chấm theo bản mới khi nộp
            if (row.attempt.status === AttemptStatus.IN_PROGRESS) continue;
            const selected = row.attemptAnswer?.selectedChoices.map((c) => c.choiceId.toString()) ?? [];
            const graded = gradeQuestion(nextSnapshot, selected, maxScore, {
              creditAll: dto.mode === 'CREDIT_ALL',
            });
            await tx.attemptAnswer.upsert({
              where: { attemptQuestionId: row.id },
              create: { attemptQuestionId: row.id, isCorrect: graded.isCorrect, awardedScore: graded.awardedScore },
              update: { isCorrect: graded.isCorrect, awardedScore: graded.awardedScore },
              select: { id: true },
            });
            touchedAttempts.add(row.attempt.id);
          }

          // 3. Tổng điểm từng lượt
          const changedStudents = new Set<bigint>();
          let changedAttempts = 0;
          for (const attemptId of touchedAttempts) {
            const answers = await tx.attemptQuestion.findMany({
              where: { attemptId },
              select: { attemptAnswer: { select: { awardedScore: true } } },
            });
            const total = answers.reduce(
              (sum, a) => sum.plus(a.attemptAnswer?.awardedScore ?? 0),
              new Prisma.Decimal(0),
            );
            const current = await tx.quizAttempt.findUniqueOrThrow({
              where: { id: attemptId },
              select: { totalScore: true, studentId: true },
            });
            if (!current.totalScore || !current.totalScore.equals(total)) {
              await tx.quizAttempt.update({ where: { id: attemptId }, data: { totalScore: total, gradedAt: new Date() } });
              changedAttempts++;
            }
            changedStudents.add(current.studentId);
          }

          // 4. Thang điểm sổ (loại câu làm tổng điểm đề giảm) rồi điểm sổ của từng học viên
          if (quiz.gradeItem && dto.mode === 'DROP') {
            const agg = await tx.quizQuestion.aggregate({ where: { quizId }, _sum: { maxScore: true } });
            const newMax = agg._sum.maxScore ?? new Prisma.Decimal(0);
            if (newMax.isZero()) throw new ConflictException('Đề có tính điểm phải còn ít nhất một câu có điểm.');
            const aboveMax = await tx.grade.findFirst({
              where: { gradeItemId: quiz.gradeItem.id, gradingMethod: GradingMethod.MANUAL, score: { gt: newMax } },
              select: { id: true },
            });
            if (aboveMax) throw new ConflictException('Có điểm nhập tay vượt thang điểm mới. Hãy điều chỉnh điểm đó trước khi loại câu.');
            await tx.gradeItem.update({
              where: { id: quiz.gradeItem.id },
              data: { maxScore: newMax },
            });
          }
          let manualKept = 0;
          if (quiz.scoringEnabled) {
            for (const studentId of changedStudents) {
              await this.gradeSync.syncStudentGrade(quizId, studentId, tx, { actorId, reason, changes });
            }
            if (quiz.gradeItem && changedStudents.size) {
              manualKept = await tx.grade.count({
                where: {
                  gradeItemId: quiz.gradeItem.id,
                  studentId: { in: [...changedStudents] },
                  gradingMethod: GradingMethod.MANUAL,
                },
              });
            }
          }

          await this.audit?.recordIn(tx, {
            actorId,
            action: AuditAction.QUIZ_REGRADED,
            entityType: 'Quiz',
            entityId: quizId,
            before: {
              quizQuestionId: quizQuestion.id.toString(),
              maxScore: quizQuestion.maxScore.toFixed(2),
              creditAll: quizQuestion.creditAll,
              correctChoiceIds: snapshot.choices.filter((c) => c.isCorrect).map((c) => c.id),
            },
            after: {
              mode: dto.mode,
              ...(correctIds ? { correctChoiceIds: [...correctIds] } : {}),
              reason: dto.reason?.trim() || null,
              regradedAttempts: touchedAttempts.size,
              changedAttempts,
            },
          });

          return {
            mode: dto.mode,
            regradedAttempts: touchedAttempts.size,
            changedAttempts,
            affectedStudents: changedStudents.size,
            // Điểm giáo viên đã sửa tay trong sổ không bị ghi đè
            manualGradesKept: manualKept,
          };
        },
        { timeout: 60_000, maxWait: 10_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );

    try {
      const result = await run();
      // Điểm sổ / thang điểm có thể đã đổi (chấm lại, loại câu)
      await bumpGradebook(this.cache, courseId);
      // Báo cho đúng những học viên có điểm sổ thay đổi (điểm giáo viên sửa tay được giữ nên không báo)
      await this.gradeSync.notifyGradeChanges(quiz, changes);
      return result;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2034' || error.code === 'P2028')) {
        throw new ConflictException('Đề đang được chấm / nộp đồng thời, vui lòng thử lại sau giây lát');
      }
      throw error;
    }
  }
}

function overrideJson(o: AttemptOverride) {
  return { extraAttempts: o.extraAttempts, extraMinutes: o.extraMinutes, dueAt: o.dueAt ? o.dueAt.toISOString() : null };
}

/**
 * Thời điểm trả lời dùng để xét hạn (CS-19): kẹp giá trị học viên tự khai vào [max(startedAt, now − gia hạn), now].
 * Giá trị không hợp lệ → now.
 */
export function clampAnsweredAt(input: string | undefined, startedAt: Date | null, now: Date): Date {
  const claimed = input ? new Date(input) : now;
  if (Number.isNaN(claimed.getTime()) || claimed > now) return now;
  const floor = Math.max(startedAt?.getTime() ?? 0, now.getTime() - SUBMIT_GRACE_MS);
  return claimed.getTime() < floor ? new Date(floor) : claimed;
}
