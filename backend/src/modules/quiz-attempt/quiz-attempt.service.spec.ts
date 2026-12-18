import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  ANSWERS_EXPOSED,
  ATTEMPT_ENDED,
  QuizAttemptService,
  SUBMIT_GRACE_MS,
  clampAnsweredAt,
} from './quiz-attempt.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { QuizGradeSyncService } from './quiz-grade-sync.service.js';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import {
  ActivityStatus,
  AnswerReviewMode,
  AttemptStatus,
  CourseStatus,
  GradingMethod,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

const dec = (n: number | string) => new Prisma.Decimal(n);

const makeSnapshot = (type: 'SINGLE' | 'MULTIPLE' = 'SINGLE') => ({
  content: '2 + 2 = ?',
  questionType: type,
  explanation: 'Vì 2 + 2 = 4',
  choices: [
    { id: '1', content: '3', isCorrect: false, orderIndex: 1 },
    { id: '2', content: '4', isCorrect: true, orderIndex: 2 },
    { id: '3', content: '5', isCorrect: false, orderIndex: 3 },
  ],
});

const makeQuiz = (overrides: Record<string, unknown> = {}) => {
  const now = Date.now();
  return {
    id: 100n,
    courseId: 1n,
    title: 'Đề kiểm tra 1',
    status: ActivityStatus.PUBLISHED,
    openAt: new Date(now - 60 * 60_000),
    dueAt: new Date(now + 60 * 60_000),
    durationMinutes: 30,
    maxAttempts: 2,
    scoringEnabled: true,
    attemptGrading: 'HIGHEST' as const,
    answerReview: AnswerReviewMode.AFTER_LAST_ATTEMPT,
    allowResponseReview: true,
    shuffleQuestions: false,
    shuffleChoices: false,
    course: { status: CourseStatus.ACTIVE },
    gradeItem: { id: 500n, maxScore: dec(10) },
    _count: { quizQuestions: 2 },
    ...overrides,
  };
};

const makeAttempt = (overrides: Record<string, unknown> = {}) => {
  const now = Date.now();
  return {
    id: 200n,
    quizId: 100n,
    studentId: 20n,
    attemptNumber: 1,
    status: AttemptStatus.IN_PROGRESS,
    startedAt: new Date(now - 5 * 60_000),
    deadlineAt: new Date(now + 25 * 60_000),
    submittedAt: null,
    gradedAt: null,
    totalScore: null,
    attemptQuestions: [
      {
        id: 301n,
        attemptId: 200n,
        quizQuestionId: 401n,
        orderIndex: 1,
        maxScore: dec(5),
        questionSnapshot: makeSnapshot('SINGLE'),
        attemptAnswer: {
          id: 601n,
          attemptQuestionId: 301n,
          isCorrect: true,
          awardedScore: dec(5),
          selectedChoices: [{ choiceId: 2n }],
        },
        quizQuestion: { creditAll: false },
      },
    ],
    ...overrides,
  };
};

describe('QuizAttemptService', () => {
  let service: QuizAttemptService;
  let prisma: {
    course: { findUnique: ReturnType<typeof vi.fn> };
    quiz: { findFirst: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
    quizQuestion: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    quizAttempt: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findUniqueOrThrow: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      groupBy: ReturnType<typeof vi.fn>;
    };
    attemptQuestion: {
      createMany: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    attemptAnswer: { upsert: ReturnType<typeof vi.fn> };
    attemptAnswerChoice: { deleteMany: ReturnType<typeof vi.fn>; createMany: ReturnType<typeof vi.fn> };
    quizOverride: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    quizAnswerReveal: { createMany: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    grade: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    gradeItem: { update: ReturnType<typeof vi.fn> };
    enrollment: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    user: { findUnique: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let gradeSync: { syncStudentGrade: ReturnType<typeof vi.fn>; notifyGradeChanges: ReturnType<typeof vi.fn> };
  let audit: { recordIn: ReturnType<typeof vi.fn> };
  let cache: { bumpVersion: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    prisma = {
      course: { findUnique: vi.fn().mockResolvedValue({ id: 1n, status: CourseStatus.ACTIVE }) },
      quiz: { findFirst: vi.fn(), findUnique: vi.fn() },
      quizQuestion: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), aggregate: vi.fn() },
      quizAttempt: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        count: vi.fn().mockResolvedValue(0),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      attemptQuestion: { createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
      attemptAnswer: { upsert: vi.fn().mockResolvedValue({ id: 601n }) },
      attemptAnswerChoice: { deleteMany: vi.fn(), createMany: vi.fn() },
      quizOverride: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        aggregate: vi.fn().mockResolvedValue({ _max: { dueAt: null } }),
        upsert: vi.fn(),
        delete: vi.fn(),
      },
      quizAnswerReveal: { createMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      grade: {
        findUnique: vi.fn().mockResolvedValue(null),
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn().mockResolvedValue(null),
        count: vi.fn().mockResolvedValue(0),
      },
      gradeItem: { update: vi.fn() },
      enrollment: {
        findFirst: vi.fn().mockResolvedValue({ id: 90n }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ id: 20n, fullName: 'Học viên A', email: 'a@test.vn', avatarUrl: null }),
      },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
    gradeSync = {
      syncStudentGrade: vi.fn().mockResolvedValue(undefined),
      notifyGradeChanges: vi.fn().mockResolvedValue(undefined),
    };
    audit = { recordIn: vi.fn().mockResolvedValue(undefined) };
    cache = { bumpVersion: vi.fn().mockResolvedValue(undefined) };

    service = new QuizAttemptService(
      prisma as unknown as PrismaService,
      gradeSync as unknown as QuizGradeSyncService,
      audit as unknown as AuditLogService,
      cache as unknown as CacheService,
    );
  });

  // ===========================================================================
  // Static helpers & clampAnsweredAt
  // ===========================================================================

  describe('static helpers & clampAnsweredAt', () => {
    it('effectiveDueAt & deadlineOf tính hạn chót đúng theo thời lượng, phút thêm và hạn riêng', () => {
      const start = new Date('2026-12-01T10:00:00Z');
      const due = new Date('2026-12-01T11:00:00Z');
      expect(QuizAttemptService.effectiveDueAt({ dueAt: due }, null)).toEqual(due);
      const customDue = new Date('2026-12-01T12:00:00Z');
      expect(QuizAttemptService.effectiveDueAt({ dueAt: due }, { extraAttempts: 0, extraMinutes: 0, dueAt: customDue })).toEqual(customDue);

      // Không giới hạn thời lượng → trả về dueAt
      expect(QuizAttemptService.deadlineOf({ dueAt: due, durationMinutes: null }, start)).toEqual(due);
      // 30 phút < 60 phút tới dueAt
      expect(QuizAttemptService.deadlineOf({ dueAt: due, durationMinutes: 30 }, start)).toEqual(new Date('2026-12-01T10:30:00Z'));
      // 30 + 45 phút > 60 phút tới dueAt → bị chặn ở dueAt
      expect(
        QuizAttemptService.deadlineOf({ dueAt: due, durationMinutes: 30 }, start, {
          extraAttempts: 0,
          extraMinutes: 45,
          dueAt: null,
        }),
      ).toEqual(due);
      // attemptDeadline ưu tiên deadlineAt đã đóng băng
      const frozen = new Date('2026-12-01T10:40:00Z');
      expect(QuizAttemptService.attemptDeadline({ dueAt: due, durationMinutes: 30 }, { startedAt: start, deadlineAt: frozen })).toEqual(frozen);
    });

    it('computeWindow trả đúng mọi lý do chặn và ưu tiên lượt đang dở', () => {
      const now = new Date('2026-12-01T10:00:00Z');
      const base = makeQuiz({
        openAt: new Date('2026-12-01T09:00:00Z'),
        dueAt: new Date('2026-12-01T11:00:00Z'),
        maxAttempts: 1,
      });

      expect(QuizAttemptService.computeWindow({ ...base, status: ActivityStatus.DRAFT }, [], now).reason).toBe('DRAFT');
      expect(QuizAttemptService.computeWindow({ ...base, course: { status: CourseStatus.ARCHIVED } }, [], now).reason).toBe('COURSE_ARCHIVED');
      expect(QuizAttemptService.computeWindow({ ...base, status: ActivityStatus.CLOSED }, [], now).reason).toBe('CLOSED');
      expect(QuizAttemptService.computeWindow(base, [], new Date('2026-12-01T08:00:00Z')).reason).toBe('NOT_OPEN');
      expect(QuizAttemptService.computeWindow(base, [], new Date('2026-12-01T12:00:00Z')).reason).toBe('PAST_DUE');
      expect(QuizAttemptService.computeWindow({ ...base, _count: { quizQuestions: 0 } }, [], now).reason).toBe('NO_QUESTIONS');
      expect(
        QuizAttemptService.computeWindow(base, [{ id: 1n, status: AttemptStatus.GRADED }], now).reason,
      ).toBe('NO_ATTEMPTS_LEFT');
      expect(
        QuizAttemptService.computeWindow({ ...base, course: { status: CourseStatus.CLOSED } }, [], now).reason,
      ).toBe('COURSE_CLOSED');

      // Có lượt đang dở trong khóa CLOSED vẫn được tiếp tục
      const resuming = QuizAttemptService.computeWindow(
        { ...base, course: { status: CourseStatus.CLOSED } },
        [{ id: 9n, status: AttemptStatus.IN_PROGRESS }],
        now,
      );
      expect(resuming.canStart).toBe(true);
      expect(resuming.inProgressAttemptId).toBe('9');

      // Có extraAttempts → còn lượt
      const withExtra = QuizAttemptService.computeWindow(
        base,
        [{ id: 1n, status: AttemptStatus.GRADED }],
        now,
        { extraAttempts: 1, extraMinutes: 0, dueAt: null },
      );
      expect(withExtra.canStart).toBe(true);
      expect(withExtra.attemptsLeft).toBe(1);
    });

    it('answerVisibility xử lý đủ NEVER, AFTER_CLOSE, AFTER_LAST_ATTEMPT và lượt đang dở', () => {
      const now = new Date('2026-12-01T10:00:00Z');
      const future = new Date('2026-12-01T12:00:00Z');
      const past = new Date('2026-12-01T09:00:00Z');
      const baseQuiz = makeQuiz();
      const baseWindow = {
        canStart: true,
        reason: null,
        isPastDue: false,
        attemptsUsed: 1,
        attemptsLeft: 1,
        maxAttempts: 2,
        dueAt: future,
        inProgressAttemptId: null,
      };

      expect(QuizAttemptService.answerVisibility({ ...baseQuiz, answerReview: AnswerReviewMode.NEVER }, baseWindow, future, now)).toBe('HIDDEN');
      expect(
        QuizAttemptService.answerVisibility(baseQuiz, { ...baseWindow, inProgressAttemptId: '1' }, past, now),
      ).toBe('PENDING');
      expect(
        QuizAttemptService.answerVisibility({ ...baseQuiz, answerReview: AnswerReviewMode.AFTER_CLOSE }, baseWindow, future, now),
      ).toBe('PENDING');
      expect(
        QuizAttemptService.answerVisibility({ ...baseQuiz, answerReview: AnswerReviewMode.AFTER_CLOSE }, baseWindow, past, now),
      ).toBe('REVEALED');
      expect(
        QuizAttemptService.answerVisibility(baseQuiz, { ...baseWindow, attemptsLeft: 0 }, future, now),
      ).toBe('REVEALED');
      expect(
        QuizAttemptService.answerVisibility(baseQuiz, baseWindow, future, now),
      ).toBe('PENDING');
    });

    it('isFinalizable nhận diện đúng lượt đã chốt, đề đóng, và quá hạn cộng gia hạn', () => {
      const due = new Date('2026-12-01T10:30:00Z');
      const quiz = makeQuiz({ dueAt: due, durationMinutes: null });
      expect(QuizAttemptService.isFinalizable(quiz, { status: AttemptStatus.GRADED, startedAt: null, deadlineAt: due }, due.getTime() + 99_000)).toBe(false);
      expect(QuizAttemptService.isFinalizable({ ...quiz, status: ActivityStatus.CLOSED }, { status: AttemptStatus.IN_PROGRESS, startedAt: null, deadlineAt: due }, due.getTime() - 10_000)).toBe(true);
      expect(QuizAttemptService.isFinalizable(quiz, { status: AttemptStatus.IN_PROGRESS, startedAt: null, deadlineAt: due }, due.getTime() + SUBMIT_GRACE_MS)).toBe(false);
      expect(QuizAttemptService.isFinalizable(quiz, { status: AttemptStatus.IN_PROGRESS, startedAt: null, deadlineAt: due }, due.getTime() + SUBMIT_GRACE_MS + 1)).toBe(true);
    });

    it('clampAnsweredAt kẹp thời điểm hợp lệ trong [max(startedAt, now - grace), now]', () => {
      const now = new Date('2026-12-01T10:00:10.000Z');
      const startedAt = new Date('2026-12-01T10:00:08.500Z');
      expect(clampAnsweredAt(undefined, startedAt, now)).toEqual(now);
      expect(clampAnsweredAt('not-a-date', startedAt, now)).toEqual(now);
      expect(clampAnsweredAt('2026-12-01T10:00:15.000Z', startedAt, now)).toEqual(now);
      // Nhỏ hơn startedAt → kẹp về startedAt
      expect(clampAnsweredAt('2026-12-01T10:00:00.000Z', startedAt, now)).toEqual(startedAt);
      // Hợp lệ trong khoảng → giữ nguyên
      const ok = new Date('2026-12-01T10:00:09.200Z');
      expect(clampAnsweredAt(ok.toISOString(), startedAt, now)).toEqual(ok);
    });
  });

  // ===========================================================================
  // Student flows
  // ===========================================================================

  describe('getMyAttempts', () => {
    it('chặn học viên xem đề ở trạng thái DRAFT (403) và đề không tồn tại (404)', async () => {
      prisma.quiz.findFirst.mockResolvedValueOnce(null);
      await expect(service.getMyAttempts(1n, 100n, 20n)).rejects.toThrow(NotFoundException);

      prisma.quiz.findFirst.mockResolvedValueOnce(makeQuiz({ status: ActivityStatus.DRAFT }));
      await expect(service.getMyAttempts(1n, 100n, 20n)).rejects.toThrow(ForbiddenException);
    });

    it('trả về danh sách lượt, điểm sổ bị ghi đè thủ công và metadata ngoại lệ', async () => {
      const quiz = makeQuiz();
      const graded = makeAttempt({
        status: AttemptStatus.GRADED,
        submittedAt: new Date(),
        totalScore: dec(8),
      });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findMany.mockResolvedValue([graded]);
      prisma.grade.findUnique.mockResolvedValue({ score: dec(9), gradingMethod: GradingMethod.MANUAL });
      prisma.quizOverride.findUnique.mockResolvedValue({ extraAttempts: 1, extraMinutes: 10, dueAt: null });

      const res = await service.getMyAttempts(1n, 100n, 20n);
      expect(res.attempts).toHaveLength(1);
      expect(res.gradeScore).toBe('9.00');
      expect(res.gradeOverridden).toBe(true);
      expect(res.override?.extraAttempts).toBe(1);
      expect(res.window.maxAttempts).toBe(3);
    });
  });

  describe('start', () => {
    it('trả về lượt đang dở nếu chưa hết hạn', async () => {
      const quiz = makeQuiz();
      const existing = makeAttempt();
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findMany.mockResolvedValue([{ id: 200n, status: AttemptStatus.IN_PROGRESS, attemptNumber: 1 }]);
      prisma.quizAttempt.findUnique.mockResolvedValue(existing);

      const res = await service.start(1n, 100n, 20n);
      expect(res.id).toBe('200');
      expect(res.questions).toHaveLength(1);
      expect(prisma.quizAttempt.create).not.toHaveBeenCalled();
    });

    it('chặn bắt đầu khi đề DRAFT (403) hoặc hết lượt (409)', async () => {
      prisma.quiz.findFirst.mockResolvedValueOnce(makeQuiz({ status: ActivityStatus.DRAFT }));
      prisma.quizAttempt.findMany.mockResolvedValueOnce([]);
      await expect(service.start(1n, 100n, 20n)).rejects.toThrow(ForbiddenException);

      prisma.quiz.findFirst.mockResolvedValueOnce(makeQuiz({ maxAttempts: 1 }));
      prisma.quizAttempt.findMany.mockResolvedValueOnce([{ id: 1n, status: AttemptStatus.GRADED, attemptNumber: 1 }]);
      await expect(service.start(1n, 100n, 20n)).rejects.toThrow(ConflictException);
    });

    it('tạo lượt mới với attemptNumber = max + 1, hỗ trợ shuffle và bắt lỗi P2002', async () => {
      const quiz = makeQuiz({ shuffleQuestions: true, shuffleChoices: true, maxAttempts: 5 });
      const createdAttempt = makeAttempt({ id: 205n, attemptNumber: 4 });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findMany.mockResolvedValue([{ id: 1n, status: AttemptStatus.GRADED, attemptNumber: 3 }]);
      prisma.quizQuestion.findMany.mockResolvedValue([
        { id: 401n, maxScore: dec(5), questionSnapshot: makeSnapshot('SINGLE') },
      ]);
      prisma.quizAttempt.create.mockResolvedValue({ id: 205n });
      prisma.quizAttempt.findUnique.mockResolvedValue(createdAttempt);

      const res = await service.start(1n, 100n, 20n);
      expect(res.attemptNumber).toBe(4);
      expect(prisma.quizAttempt.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ attemptNumber: 4 }) }),
      );
      expect(prisma.attemptQuestion.createMany).toHaveBeenCalled();

      // Trùng lượt đồng thời (P2002) → 409 Conflict
      prisma.quizAttempt.create.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: '7.0.0' }),
      );
      await expect(service.start(1n, 100n, 20n)).rejects.toThrow(ConflictException);
    });
  });

  describe('getAttempt & getResult', () => {
    it('getAttempt chặn người khác (403), trả IN_PROGRESS và RESULT (ẩn câu hỏi khi allowResponseReview=false)', async () => {
      const quiz = makeQuiz({ allowResponseReview: false, answerReview: AnswerReviewMode.NEVER });
      const attempt = makeAttempt({ studentId: 20n });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findUnique.mockResolvedValue(attempt);

      await expect(service.getAttempt(1n, 100n, 200n, 99n)).rejects.toThrow(ForbiddenException);

      const inProg = await service.getAttempt(1n, 100n, 200n, 20n);
      expect(inProg.mode).toBe('IN_PROGRESS');

      const graded = makeAttempt({ status: AttemptStatus.GRADED, submittedAt: new Date(), totalScore: dec(5) });
      prisma.quizAttempt.findUnique.mockResolvedValue(graded);
      const res = await service.getAttempt(1n, 100n, 200n, 20n);
      expect(res.mode).toBe('RESULT');
      if (res.mode === 'RESULT') {
        expect(res.attempt.responsesVisible).toBe(false);
        expect(res.attempt.questions).toEqual([]);
      }
    });

    it('getResult chặn lượt IN_PROGRESS (409), giáo viên luôn thấy đáp án + thông tin học viên', async () => {
      const quiz = makeQuiz({ answerReview: AnswerReviewMode.NEVER });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(makeAttempt({ status: AttemptStatus.IN_PROGRESS }));
      await expect(
        service.getResult(1n, 100n, 200n, { id: 10n, role: UserRole.TEACHER }),
      ).rejects.toThrow(ConflictException);

      const graded = makeAttempt({ status: AttemptStatus.GRADED, submittedAt: new Date(), totalScore: dec(5) });
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(graded);
      const teacherRes = await service.getResult(1n, 100n, 200n, { id: 10n, role: UserRole.TEACHER });
      expect(teacherRes.answersRevealed).toBe(true);
      expect(teacherRes.questions[0].correctChoiceIds).toEqual(['2']);
      expect('student' in teacherRes && teacherRes.student?.fullName).toBe('Học viên A');
    });
  });

  describe('saveAnswers & submit', () => {
    it('saveAnswers lưu đáp án hợp lệ và kiểm tra câu hỏi / lựa chọn / khóa lượt', async () => {
      const quiz = makeQuiz();
      const attempt = makeAttempt();
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findUnique.mockResolvedValue(attempt);

      // Câu hỏi không thuộc lượt → 400
      await expect(
        service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '999', choiceIds: ['2'] }]),
      ).rejects.toThrow(BadRequestException);

      // Đáp án không thuộc câu hỏi → 400
      await expect(
        service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '301', choiceIds: ['999'] }]),
      ).rejects.toThrow(BadRequestException);

      // SINGLE chọn nhiều hơn 1 → 400
      await expect(
        service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '301', choiceIds: ['1', '2'] }]),
      ).rejects.toThrow(BadRequestException);

      // Hợp lệ → lưu và trả về số câu đã lưu
      const saved = await service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '301', choiceIds: ['2'] }]);
      expect(saved.saved).toBe(1);
      expect(prisma.attemptAnswerChoice.createMany).toHaveBeenCalled();

      // Khóa lượt thất bại do bị nộp đồng thời → 409 ATTEMPT_ENDED
      prisma.quizAttempt.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(
        service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '301', choiceIds: ['2'] }]),
      ).rejects.toMatchObject({ response: { code: ATTEMPT_ENDED } });
    });

    it('saveAnswers từ chối khi lượt đã kết thúc hoặc trả lời sau hạn trong khoảng gia hạn', async () => {
      const now = Date.now();
      const quiz = makeQuiz({ dueAt: new Date(now + 60_000) });
      prisma.quiz.findFirst.mockResolvedValue(quiz);

      // Đã GRADED → ATTEMPT_ENDED
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(makeAttempt({ status: AttemptStatus.GRADED }));
      await expect(
        service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '301', choiceIds: ['2'] }]),
      ).rejects.toMatchObject({ response: { code: ATTEMPT_ENDED } });

      // Đang trong khoảng grace (quá hạn 1 giây) nhưng answeredAt không khai lùi trước hạn → ATTEMPT_ENDED
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(
        makeAttempt({ deadlineAt: new Date(now - 1_000), startedAt: new Date(now - 60_000) }),
      );
      await expect(
        service.saveAnswers(1n, 100n, 200n, 20n, [{ attemptQuestionId: '301', choiceIds: ['2'] }]),
      ).rejects.toMatchObject({ response: { code: ATTEMPT_ENDED } });
    });

    it('submit chấm điểm, đồng bộ sổ điểm, làm mới cache và idempotent khi gọi lại', async () => {
      const quiz = makeQuiz({ maxAttempts: 1, answerReview: AnswerReviewMode.AFTER_LAST_ATTEMPT });
      const inProg = makeAttempt();
      const graded = makeAttempt({ status: AttemptStatus.GRADED, submittedAt: new Date(), totalScore: dec(5) });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(inProg).mockResolvedValueOnce(graded);
      prisma.attemptQuestion.findMany.mockResolvedValueOnce(inProg.attemptQuestions);
      prisma.quizAttempt.findMany.mockResolvedValue([{ id: 200n, status: AttemptStatus.GRADED }]);

      const res = await service.submit(1n, 100n, 200n, 20n);
      expect(res.totalScore).toBe('5.00');
      expect(res.answersRevealed).toBe(true);
      // Học viên tự nộp: thấy điểm ngay trên màn hình kết quả → không gom / không gửi thông báo điểm
      expect(gradeSync.syncStudentGrade).toHaveBeenCalledWith(100n, 20n, prisma, { changes: undefined });
      expect(gradeSync.notifyGradeChanges).not.toHaveBeenCalled();
      expect(cache.bumpVersion).toHaveBeenCalled();
      expect(prisma.quizAnswerReveal.createMany).toHaveBeenCalled();

      // Gọi lần 2 trên lượt đã GRADED → trả kết quả ngay, không gọi $transaction
      prisma.$transaction.mockClear();
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(graded);
      const again = await service.submit(1n, 100n, 200n, 20n);
      expect(again.totalScore).toBe('5.00');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  // ===========================================================================
  // Finalization helpers
  // ===========================================================================

  describe('finalize helpers', () => {
    it('finalizeAttemptById xử lý idempotent khi không tồn tại, chưa hết hạn và khi đã hết hạn', async () => {
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(null);
      expect(await service.finalizeAttemptById(200n)).toEqual({ finalized: false });

      const expired = makeAttempt({ deadlineAt: new Date(Date.now() - 60_000) });
      const graded = makeAttempt({ status: AttemptStatus.GRADED, totalScore: dec(5) });
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(expired).mockResolvedValueOnce(graded);
      prisma.quiz.findUnique.mockResolvedValueOnce(makeQuiz());
      prisma.attemptQuestion.findMany.mockResolvedValueOnce(expired.attemptQuestions);

      expect(await service.finalizeAttemptById(200n)).toEqual({ finalized: true });
      // Hệ thống tự nộp khi hết giờ → gom thay đổi điểm và báo cho học viên sau khi commit
      const changes = gradeSync.syncStudentGrade.mock.calls[0][3].changes;
      expect(changes).toEqual({ posted: [], removed: [] });
      expect(gradeSync.notifyGradeChanges).toHaveBeenCalledWith(expect.objectContaining({ id: 100n }), changes);
    });

    it('finalizeStudentAttempts & finalizeOpenAttempts chốt lượt đang mở đúng số lượng', async () => {
      const open = makeAttempt({ deadlineAt: new Date(Date.now() - 60_000) });
      const graded = makeAttempt({ status: AttemptStatus.GRADED });
      prisma.quizAttempt.findMany.mockResolvedValueOnce([open]);
      prisma.quiz.findUnique.mockResolvedValueOnce(makeQuiz());
      prisma.attemptQuestion.findMany.mockResolvedValueOnce(open.attemptQuestions);
      expect(await service.finalizeStudentAttempts(1n, 20n)).toBe(1);

      prisma.quiz.findUnique.mockResolvedValueOnce(makeQuiz());
      prisma.quizAttempt.findMany.mockResolvedValueOnce([open]);
      prisma.attemptQuestion.findMany.mockResolvedValueOnce(open.attemptQuestions);
      prisma.quizAttempt.findUnique.mockResolvedValueOnce(graded);
      expect(await service.finalizeOpenAttempts(100n)).toBe(1);
    });
  });

  // ===========================================================================
  // Teacher flows: list, exposure, overrides, deleteAttempt, regradeQuestion
  // ===========================================================================

  describe('listForTeacher', () => {
    it('phân trang, tổng hợp điểm trung bình lớp và đánh dấu điểm sửa tay', async () => {
      const quiz = makeQuiz();
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quiz.findUnique.mockResolvedValue(quiz); // finalizeOpenAttempts
      prisma.enrollment.count.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
      prisma.enrollment.findMany.mockResolvedValueOnce([
        { student: { id: 20n, fullName: 'An', email: 'an@test.vn', avatarUrl: null } },
      ]);
      prisma.quizAttempt.groupBy.mockResolvedValueOnce([{ studentId: 20n }]).mockResolvedValueOnce([]);
      prisma.quizAttempt.count.mockResolvedValueOnce(1);
      prisma.grade.count.mockResolvedValueOnce(1);
      // classAverageScore: 1 grade 8.0 + 1 ungraded student attempt 6.0 → avg 7.00
      prisma.grade.findMany
        .mockResolvedValueOnce([{ score: dec(8) }])
        .mockResolvedValueOnce([{ studentId: 20n, score: dec(8), gradingMethod: GradingMethod.MANUAL }]);
      prisma.quizAttempt.findMany
        .mockResolvedValueOnce([]) // finalizeOpenAttempts
        .mockResolvedValueOnce([{ studentId: 21n, attemptNumber: 1, totalScore: dec(6) }]) // classAverageScore
        .mockResolvedValueOnce([
          {
            id: 200n,
            studentId: 20n,
            attemptNumber: 1,
            status: AttemptStatus.GRADED,
            startedAt: new Date(),
            submittedAt: new Date(),
            totalScore: dec(7),
          },
        ]);

      const res = await service.listForTeacher(1n, 100n, { page: 1, limit: 20, filter: 'attempted', search: 'An' });
      expect(res.items).toHaveLength(1);
      expect(res.items[0].gradeScore).toBe('8.00');
      expect(res.items[0].gradeOverridden).toBe(true);
      expect(res.summary.averageScore).toBe('7.00');
      expect(res.summary.enrolled).toBe(2);
    });
  });

  describe('countAnswerExposure & assertNoAnswerExposure', () => {
    it('trả 0 khi đề NEVER và chưa ai xem đáp án; ném 409 ANSWERS_EXPOSED khi tăng lượt cho người đã xem', async () => {
      prisma.quiz.findUnique.mockResolvedValueOnce(makeQuiz({ answerReview: AnswerReviewMode.NEVER }));
      expect(await service.countAnswerExposure(100n, { maxAttempts: 3 })).toBe(0);

      // Học viên 20 đã dùng hết 1/1 lượt ở chế độ AFTER_LAST_ATTEMPT → đã xem được đáp án; tăng maxAttempts lên 2 → bị lộ
      prisma.quiz.findUnique.mockResolvedValue(makeQuiz({ maxAttempts: 1, answerReview: AnswerReviewMode.AFTER_LAST_ATTEMPT }));
      prisma.quizAnswerReveal.findMany.mockResolvedValue([]);
      prisma.quizAttempt.findMany.mockResolvedValue([{ id: 200n, status: AttemptStatus.GRADED, studentId: 20n }]);
      await expect(service.assertNoAnswerExposure(100n, { maxAttempts: 2 }, false)).rejects.toMatchObject({
        response: { code: ANSWERS_EXPOSED },
      });

      // Đã xác nhận (acknowledged=true) → cho qua
      await expect(service.assertNoAnswerExposure(100n, { maxAttempts: 2 }, true)).resolves.toBeUndefined();
    });
  });

  describe('overrides & extendOpenAttempts', () => {
    it('listOverrides định dạng đúng danh sách ngoại lệ', async () => {
      prisma.quiz.findFirst.mockResolvedValue(makeQuiz());
      prisma.quizOverride.findMany.mockResolvedValue([
        {
          id: 70n,
          studentId: 20n,
          student: { id: 20n, fullName: 'An', email: 'an@test.vn', avatarUrl: null },
          extraAttempts: 1,
          extraMinutes: 15,
          dueAt: null,
          updatedAt: new Date(),
        },
      ]);
      const rows = await service.listOverrides(1n, 100n);
      expect(rows).toHaveLength(1);
      expect(rows[0].studentId).toBe('20');
      expect(rows[0].extraMinutes).toBe(15);
    });

    it('upsertOverride kiểm tra điều kiện lỗi, lưu ngoại lệ và nới hạn lượt đang làm', async () => {
      const quiz = makeQuiz({ answerReview: AnswerReviewMode.NEVER });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quiz.findUnique.mockResolvedValue(quiz);

      // Đề CLOSED → 409
      prisma.quiz.findFirst.mockResolvedValueOnce(makeQuiz({ status: ActivityStatus.CLOSED }));
      await expect(service.upsertOverride(1n, 100n, 20n, 10n, { extraAttempts: 1 })).rejects.toThrow(ConflictException);

      // Không ghi danh → 404
      prisma.enrollment.findFirst.mockResolvedValueOnce(null);
      await expect(service.upsertOverride(1n, 100n, 20n, 10n, { extraAttempts: 1 })).rejects.toThrow(NotFoundException);

      // Hạn riêng <= openAt → 400
      await expect(
        service.upsertOverride(1n, 100n, 20n, 10n, { dueAt: new Date(quiz.openAt.getTime() - 1000).toISOString() }),
      ).rejects.toThrow(BadRequestException);

      // Không có thay đổi nào → 400
      await expect(service.upsertOverride(1n, 100n, 20n, 10n, {})).rejects.toThrow(BadRequestException);

      // Thành công + nới hạn lượt đang làm
      const started = new Date(Date.now() - 5 * 60_000);
      const oldDeadline = new Date(started.getTime() + 30 * 60_000);
      prisma.quizOverride.upsert.mockResolvedValue({
        id: 71n,
        studentId: 20n,
        extraAttempts: 0,
        extraMinutes: 15,
        dueAt: null,
        updatedAt: new Date(),
      });
      prisma.quizAttempt.findFirst.mockResolvedValue({ id: 200n, startedAt: started, deadlineAt: oldDeadline });

      const saved = await service.upsertOverride(1n, 100n, 20n, 10n, { extraMinutes: 15 });
      expect(saved.id).toBe('71');
      expect(prisma.quizAttempt.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 200n } }),
      );
      expect(audit.recordIn).toHaveBeenCalled();
      expect(cache.bumpVersion).toHaveBeenCalled();
    });

    it('removeOverride báo 404 khi chưa có và xóa thành công khi tồn tại', async () => {
      const quiz = makeQuiz({ answerReview: AnswerReviewMode.NEVER });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quiz.findUnique.mockResolvedValue(quiz);
      prisma.quizOverride.findUnique.mockResolvedValueOnce(null);
      await expect(service.removeOverride(1n, 100n, 20n, 10n)).rejects.toThrow(NotFoundException);

      prisma.quizOverride.findUnique.mockResolvedValueOnce({
        id: 71n,
        quizId: 100n,
        studentId: 20n,
        extraAttempts: 1,
        extraMinutes: 0,
        dueAt: null,
      });
      const removed = await service.removeOverride(1n, 100n, 20n, 10n);
      expect(removed).toEqual({ id: '71' });
      expect(prisma.quizOverride.delete).toHaveBeenCalledWith({ where: { id: 71n } });
    });

    it('extendOpenAttempts nới hạn cho lượt có deadline mới lớn hơn', async () => {
      const started = new Date(Date.now() - 5 * 60_000);
      const quiz = makeQuiz({ durationMinutes: 60, dueAt: new Date(Date.now() + 120 * 60_000) });
      prisma.quiz.findUnique.mockResolvedValueOnce(quiz);
      prisma.quizAttempt.findMany.mockResolvedValueOnce([
        { id: 200n, studentId: 20n, startedAt: started, deadlineAt: new Date(started.getTime() + 30 * 60_000) },
      ]);
      expect(await service.extendOpenAttempts(100n)).toBe(1);
      expect(prisma.quizAttempt.update).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteAttempt', () => {
    it('chặn hủy lượt đang làm (409), xóa lượt đã nộp, ghi audit và đồng bộ lại sổ điểm', async () => {
      const quiz = makeQuiz({ answerReview: AnswerReviewMode.NEVER });
      prisma.quiz.findFirst.mockResolvedValue(quiz);
      prisma.quiz.findUnique.mockResolvedValue(quiz);

      prisma.quizAttempt.findUnique.mockResolvedValueOnce(makeAttempt({ status: AttemptStatus.IN_PROGRESS }));
      await expect(service.deleteAttempt(1n, 100n, 200n, 10n)).rejects.toThrow(ConflictException);

      prisma.quizAttempt.findUnique.mockResolvedValueOnce(
        makeAttempt({ status: AttemptStatus.GRADED, submittedAt: new Date(), totalScore: dec(5) }),
      );
      const res = await service.deleteAttempt(1n, 100n, 200n, 10n);
      expect(res).toEqual({ id: '200' });
      expect(gradeSync.syncStudentGrade).toHaveBeenCalledWith(
        100n,
        20n,
        prisma,
        expect.objectContaining({ removeWhenEmpty: true, changes: expect.any(Object) }),
      );
      // Điểm tính lại / bị xóa sau khi hủy lượt → báo hoặc thu hồi thông báo điểm
      expect(gradeSync.notifyGradeChanges).toHaveBeenCalledWith(
        expect.objectContaining({ id: 100n }),
        gradeSync.syncStudentGrade.mock.calls[0][3].changes,
      );
      expect(audit.recordIn).toHaveBeenCalled();
    });
  });

  describe('regradeQuestion', () => {
    const baseQuizQuestion = () => ({
      id: 401n,
      quizId: 100n,
      maxScore: dec(5),
      creditAll: false,
      questionSnapshot: makeSnapshot('SINGLE'),
    });

    it('kiểm tra đầy đủ các lỗi đầu vào và trạng thái trước khi chấm lại', async () => {
      prisma.quiz.findFirst.mockResolvedValueOnce(makeQuiz({ status: ActivityStatus.DRAFT }));
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CREDIT_ALL' })).rejects.toThrow(ConflictException);

      prisma.quiz.findFirst.mockResolvedValue(makeQuiz());
      prisma.quizQuestion.findFirst.mockResolvedValueOnce(null);
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CREDIT_ALL' })).rejects.toThrow(NotFoundException);

      prisma.quizQuestion.findFirst.mockResolvedValueOnce({ ...baseQuizQuestion(), maxScore: dec(0) });
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CREDIT_ALL' })).rejects.toThrow(ConflictException);

      prisma.quizQuestion.findFirst.mockResolvedValueOnce({ ...baseQuizQuestion(), creditAll: true });
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CREDIT_ALL' })).rejects.toThrow(ConflictException);

      // CHANGE_ANSWER: rỗng / ngoài câu hỏi / SINGLE nhiều đáp án / trùng đáp án hiện tại
      prisma.quizQuestion.findFirst.mockResolvedValue(baseQuizQuestion());
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CHANGE_ANSWER', correctChoiceIds: [] })).rejects.toThrow(BadRequestException);
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CHANGE_ANSWER', correctChoiceIds: ['999'] })).rejects.toThrow(BadRequestException);
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CHANGE_ANSWER', correctChoiceIds: ['1', '2'] })).rejects.toThrow(BadRequestException);
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'CHANGE_ANSWER', correctChoiceIds: ['2'] })).rejects.toThrow(BadRequestException);
    });

    it('thực hiện CHANGE_ANSWER, cập nhật tổng điểm lượt, đồng bộ sổ điểm và đếm manualGradesKept', async () => {
      prisma.quiz.findFirst.mockResolvedValue(makeQuiz());
      prisma.quizQuestion.findFirst.mockResolvedValue(baseQuizQuestion());
      prisma.attemptQuestion.findMany
        .mockResolvedValueOnce([
          {
            id: 301n,
            maxScore: dec(5),
            questionSnapshot: makeSnapshot('SINGLE'),
            attempt: { id: 200n, status: AttemptStatus.GRADED, studentId: 20n },
            attemptAnswer: { selectedChoices: [{ choiceId: 1n }] },
          },
          {
            id: 302n,
            maxScore: dec(5),
            questionSnapshot: makeSnapshot('SINGLE'),
            attempt: { id: 201n, status: AttemptStatus.IN_PROGRESS, studentId: 21n },
            attemptAnswer: null,
          },
        ])
        .mockResolvedValueOnce([{ attemptAnswer: { awardedScore: dec(5) } }]);
      prisma.quizAttempt.findUniqueOrThrow.mockResolvedValue({ totalScore: dec(0), studentId: 20n });
      prisma.grade.count.mockResolvedValue(1);

      const res = await service.regradeQuestion(1n, 100n, 401n, 10n, {
        mode: 'CHANGE_ANSWER',
        correctChoiceIds: ['1'],
        reason: 'Sửa đáp án',
      });
      expect(res).toEqual({
        mode: 'CHANGE_ANSWER',
        regradedAttempts: 1,
        changedAttempts: 1,
        affectedStudents: 1,
        manualGradesKept: 1,
      });
      expect(gradeSync.syncStudentGrade).toHaveBeenCalledWith(100n, 20n, prisma, {
        actorId: 10n,
        reason: 'Chấm lại: Sửa đáp án',
        changes: expect.any(Object),
      });
      // Chấm lại xong mới báo điểm, đúng bộ thay đổi của giao dịch đã commit
      expect(gradeSync.notifyGradeChanges).toHaveBeenCalledWith(
        expect.objectContaining({ id: 100n }),
        gradeSync.syncStudentGrade.mock.calls[0][3].changes,
      );
      expect(audit.recordIn).toHaveBeenCalled();
    });

    it('thực hiện DROP cập nhật maxScore của gradeItem, chặn khi tổng điểm = 0 hoặc có điểm tay vượt thang mới', async () => {
      prisma.quiz.findFirst.mockResolvedValue(makeQuiz());
      prisma.quizQuestion.findFirst.mockResolvedValue(baseQuizQuestion());
      prisma.attemptQuestion.findMany.mockResolvedValue([]);

      // Tổng điểm còn lại = 0 → 409
      prisma.quizQuestion.aggregate.mockResolvedValueOnce({ _sum: { maxScore: dec(0) } });
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'DROP' })).rejects.toThrow(ConflictException);

      // Có điểm tay > thang mới → 409
      prisma.quizQuestion.aggregate.mockResolvedValueOnce({ _sum: { maxScore: dec(5) } });
      prisma.grade.findFirst.mockResolvedValueOnce({ id: 88n });
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'DROP' })).rejects.toThrow(ConflictException);

      // Hợp lệ → cập nhật gradeItem.maxScore = 5
      prisma.quizQuestion.aggregate.mockResolvedValueOnce({ _sum: { maxScore: dec(5) } });
      prisma.grade.findFirst.mockResolvedValueOnce(null);
      const res = await service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'DROP' });
      expect(res.mode).toBe('DROP');
      expect(prisma.gradeItem.update).toHaveBeenCalledWith({
        where: { id: 500n },
        data: { maxScore: dec(5) },
      });

      // Xung đột giao dịch P2034 → 409 thân thiện
      prisma.$transaction.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('conflict', { code: 'P2034', clientVersion: '7.0.0' }),
      );
      await expect(service.regradeQuestion(1n, 100n, 401n, 10n, { mode: 'DROP' })).rejects.toThrow(ConflictException);
    });
  });
});
