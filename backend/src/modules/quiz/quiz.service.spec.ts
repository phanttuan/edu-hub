import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { QuizService } from './quiz.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ActivityStatus,
  AttemptStatus,
  GradeCategory,
  QuestionType,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

describe('QuizService', () => {
  let service: QuizService;
  let prisma: {
    course: { findUnique: ReturnType<typeof vi.fn> };
    quiz: {
      create: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    lesson: { aggregate: ReturnType<typeof vi.fn> };
    assignment: { aggregate: ReturnType<typeof vi.fn> };
    grade: { count: ReturnType<typeof vi.fn> };
    gradeHistory: { count: ReturnType<typeof vi.fn> };
    quizQuestion: {
      create: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    questionBank: {
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    gradeItem: {
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    module: {
      findUnique: ReturnType<typeof vi.fn>;
    };
    enrollment: {
      count: ReturnType<typeof vi.fn>;
    };
    quizAttempt: {
      count: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };

  const teacherId = 10n;
  const otherTeacherId = 11n;
  const studentId = 20n;
  const courseId = 1n;
  const moduleId = 50n;
  const quizId = 100n;
  const gradeItemId = 500n;

  const baseQuiz = {
    id: quizId,
    courseId,
    moduleId,
    createdBy: teacherId,
    title: 'Kiểm tra 1',
    instructions: 'Làm bài nghiêm túc',
    // Ngày tương đối: publish chặn đề đã quá hạn nên mốc cố định sẽ làm test đỏ theo thời gian
    openAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    dueAt: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000),
    durationMinutes: 45,
    maxAttempts: 1,
    scoringEnabled: true,
    answerReview: 'NEVER' as const,
    allowResponseReview: true,
    orderIndex: 1,
    attemptGrading: 'HIGHEST' as const,
    shuffleQuestions: false,
    shuffleChoices: false,
    status: ActivityStatus.DRAFT,
    publishedAt: null,
    createdAt: new Date('2026-10-20T00:00:00.000Z'),
    updatedAt: new Date('2026-10-20T00:00:00.000Z'),
  };

  const baseQuestion = {
    id: 700n,
    quizId,
    questionId: 105n,
    orderIndex: 1,
    maxScore: new Prisma.Decimal(2.5),
    questionSnapshot: {
      content: 'Câu hỏi mẫu?',
      choices: [
        { id: '1', content: 'Đáp án A', isCorrect: true, orderIndex: 1 },
        { id: '2', content: 'Đáp án B', isCorrect: false, orderIndex: 2 },
      ],
    },
    createdAt: new Date('2026-10-20T00:00:00.000Z'),
  };

  beforeEach(() => {
    prisma = {
      // Khóa học ACTIVE mặc định — test riêng cho ARCHIVED / CLOSED ghi đè
      course: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      quiz: {
        create: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn().mockResolvedValue({ status: 'DRAFT' }),
        update: vi.fn(),
        delete: vi.fn(),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
      },
      lesson: { aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: 2 } }) },
      assignment: { aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: 3 } }) },
      grade: { count: vi.fn().mockResolvedValue(0) },
      gradeHistory: { count: vi.fn().mockResolvedValue(0) },
      quizQuestion: {
        create: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        deleteMany: vi.fn(),
        createMany: vi.fn(),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
      },
      questionBank: {
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      gradeItem: {
        create: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
        deleteMany: vi.fn(),
      },
      module: {
        findUnique: vi.fn().mockResolvedValue({ id: moduleId, courseId }),
      },
      enrollment: {
        count: vi.fn().mockResolvedValue(0),
      },
      quizAttempt: {
        count: vi.fn().mockResolvedValue(0),
      },
      $transaction: vi.fn(async (cb: (tx: typeof prisma) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    service = new QuizService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    it('should throw BadRequestException when dueAt <= openAt', async () => {
      await expect(
        service.create(teacherId, courseId, {
          moduleId: '50',
          title: 'Đề lỗi thời gian',
          openAt: '2026-11-05T08:00:00.000Z',
          dueAt: '2026-11-01T08:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException when module belongs to another course', async () => {
      prisma.module.findUnique.mockResolvedValue({
        id: moduleId,
        courseId: 999n,
      });

      await expect(
        service.create(teacherId, courseId, {
          moduleId: '50',
          title: 'Đề kiểm tra 1',
          openAt: '2026-11-01T08:00:00.000Z',
          dueAt: '2026-11-05T23:59:59.000Z',
        }),
      ).rejects.toThrow(
        'Chủ đề không tồn tại hoặc không thuộc khóa học này',
      );
    });

    it('should create quiz and GradeItem with maxScore 0 in one transaction when scoring is enabled', async () => {
      prisma.quiz.create.mockResolvedValue(baseQuiz);
      prisma.gradeItem.create.mockResolvedValue({
        id: gradeItemId,
        courseId,
        category: GradeCategory.QUIZ,
        quizId,
        maxScore: new Prisma.Decimal(0),
      });

      const result = await service.create(teacherId, courseId, {
        moduleId: '50',
        title: '  Kiểm tra 1  ',
        instructions: 'Làm bài nghiêm túc',
        openAt: '2026-11-01T08:00:00.000Z',
        dueAt: '2026-11-05T23:59:59.000Z',
        durationMinutes: 45,
        maxAttempts: 1,
        scoringEnabled: true,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.quiz.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          courseId,
          moduleId,
          createdBy: teacherId,
          title: 'Kiểm tra 1',
          scoringEnabled: true,
          status: ActivityStatus.DRAFT,
          answerReview: 'NEVER',
          allowResponseReview: true,
          // CS-25: cuối dãy chung (bài học 2, bài tập 3) → 4
          orderIndex: 4,
        }),
      });
      expect(prisma.gradeItem.create).toHaveBeenCalledWith({
        data: {
          courseId,
          category: GradeCategory.QUIZ,
          quizId,
          maxScore: new Prisma.Decimal(0),
        },
      });
      expect(result).toMatchObject({
        id: '100',
        courseId: '1',
        moduleId: '50',
        gradeItemId: '500',
        totalMaxScore: '0.00',
        questionCount: 0,
        status: ActivityStatus.DRAFT,
      });
    });

    it('should NOT create GradeItem when scoringEnabled is false', async () => {
      prisma.quiz.create.mockResolvedValue({
        ...baseQuiz,
        scoringEnabled: false,
      });

      const result = await service.create(teacherId, courseId, {
        moduleId: '50',
        title: 'Bài khảo sát',
        openAt: '2026-11-01T08:00:00.000Z',
        dueAt: '2026-11-05T23:59:59.000Z',
        scoringEnabled: false,
      });

      expect(prisma.gradeItem.create).not.toHaveBeenCalled();
      expect(result.gradeItemId).toBeNull();
    });

    it('should sanitize instructions HTML (stored XSS) and store empty result as null', async () => {
      prisma.quiz.create.mockResolvedValue(baseQuiz);
      prisma.gradeItem.create.mockResolvedValue({ id: gradeItemId, maxScore: new Prisma.Decimal(0) });

      await service.create(teacherId, courseId, {
        moduleId: '50',
        title: 'Kiểm tra XSS',
        instructions: '<p>Đọc kỹ đề</p><script>alert(1)</script><img src=x onerror="alert(2)">',
        openAt: '2026-11-01T08:00:00.000Z',
        dueAt: '2026-11-05T23:59:59.000Z',
      });

      const stored = prisma.quiz.create.mock.calls[0][0].data.instructions as string;
      expect(stored).toContain('<p>Đọc kỹ đề</p>');
      expect(stored).not.toMatch(/<script|onerror/i);

      prisma.quiz.create.mockClear();
      await service.create(teacherId, courseId, {
        moduleId: '50',
        title: 'Chỉ có script',
        instructions: '<script>alert(1)</script>',
        openAt: '2026-11-01T08:00:00.000Z',
        dueAt: '2026-11-05T23:59:59.000Z',
      });
      expect(prisma.quiz.create.mock.calls[0][0].data.instructions).toBeNull();
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException when quiz is not in the course', async () => {
      prisma.quiz.findFirst.mockResolvedValue(null);

      await expect(
        service.findOne(courseId, quizId, {
          id: teacherId,
          role: UserRole.TEACHER,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException when student views DRAFT quiz', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: null,
        quizQuestions: [],
      });

      await expect(
        service.findOne(courseId, quizId, {
          id: studentId,
          role: UserRole.STUDENT,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should NOT return questions for student (anti answer-leak)', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        gradeItem: { id: gradeItemId },
        quizQuestions: [{ maxScore: new Prisma.Decimal(2.5) }],
      });

      const result = await service.findOne(courseId, quizId, {
        id: studentId,
        role: UserRole.STUDENT,
      });

      expect(result).not.toHaveProperty('questions');
      expect(JSON.stringify(result)).not.toContain('isCorrect');
      expect(result.questionCount).toBe(1);
      expect(result.totalMaxScore).toBe('2.50');
      // Không truy vấn snapshot câu hỏi cho học viên
      expect(prisma.quizQuestion.findMany).not.toHaveBeenCalled();
    });

    it('should return full questions with isCorrect for the course teacher', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: { id: gradeItemId },
        quizQuestions: [{ maxScore: new Prisma.Decimal(2.5) }],
      });
      prisma.quizQuestion.findMany.mockResolvedValue([baseQuestion]);

      const result = await service.findOne(courseId, quizId, {
        id: teacherId,
        role: UserRole.TEACHER,
      });

      expect(result.questions).toHaveLength(1);
      expect(JSON.stringify(result)).toContain('"isCorrect":true');
      expect(result.questions?.[0]).toMatchObject({
        id: '700',
        questionId: '105',
        maxScore: '2.50',
      });
    });
  });

  describe('update', () => {
    it('should throw ConflictException (409) when quiz is CLOSED', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.CLOSED,
        gradeItem: { id: gradeItemId },
      });

      await expect(
        service.update(teacherId, courseId, quizId, { title: 'Sửa' }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.quiz.update).not.toHaveBeenCalled();
    });

    it('should allow editing a PUBLISHED quiz config (extend dueAt, attempts, grading policy) but not scoringEnabled', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        gradeItem: { id: gradeItemId },
      });
      prisma.quiz.update.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        maxAttempts: 3,
        attemptGrading: 'AVERAGE',
        gradeItem: { id: gradeItemId },
        quizQuestions: [],
      });

      const result = await service.update(teacherId, courseId, quizId, {
        dueAt: new Date(baseQuiz.dueAt.getTime() + 24 * 60 * 60 * 1000).toISOString(),
        maxAttempts: 3,
        attemptGrading: 'AVERAGE',
      });
      expect(prisma.quiz.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ maxAttempts: 3, attemptGrading: 'AVERAGE' }),
        }),
      );
      expect(result.attemptGrading).toBe('AVERAGE');

      // Tổng điểm đã chốt khi publish → không bật / tắt chấm điểm vào sổ nữa
      await expect(
        service.update(teacherId, courseId, quizId, { scoringEnabled: false }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException when moving quiz to a module of another course', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: { id: gradeItemId },
      });
      prisma.module.findUnique.mockResolvedValue({
        id: 99n,
        courseId: 999n,
      });

      await expect(
        service.update(teacherId, courseId, quizId, { moduleId: '99' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should update DRAFT quiz and allow moving to another module in the same course', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: { id: gradeItemId },
      });
      prisma.module.findUnique.mockResolvedValue({ id: 51n, courseId });
      prisma.quiz.update.mockResolvedValue({
        ...baseQuiz,
        moduleId: 51n,
      });

      const result = await service.update(teacherId, courseId, quizId, {
        moduleId: '51',
      });

      expect(prisma.quiz.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: quizId },
          // CS-25: chuyển chủ đề → cuối dãy thứ tự của chủ đề mới
          data: { module: { connect: { id: 51n } }, orderIndex: 4 },
        }),
      );
      expect(result.moduleId).toBe('51');
    });
  });

  describe('publish', () => {
    it('should throw BadRequestException when quiz has no questions', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: null,
      });
      prisma.quizQuestion.findMany.mockResolvedValue([]);

      await expect(service.publish(courseId, quizId)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should publish and freeze total score (10.00) into GradeItem', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: { id: gradeItemId },
      });
      prisma.quizQuestion.findMany.mockResolvedValue([
        { maxScore: new Prisma.Decimal(4) },
        { maxScore: new Prisma.Decimal(3) },
        { maxScore: new Prisma.Decimal(3) },
      ]);
      prisma.quiz.update.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        publishedAt: new Date(),
        gradeItem: { id: gradeItemId },
      });
      prisma.gradeItem.upsert.mockResolvedValue({ id: gradeItemId });

      const result = await service.publish(courseId, quizId);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.quiz.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: quizId },
          data: expect.objectContaining({ status: ActivityStatus.PUBLISHED }),
        }),
      );
      expect(prisma.gradeItem.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { quizId },
          update: { maxScore: new Prisma.Decimal(10) },
        }),
      );
      expect(result.status).toBe(ActivityStatus.PUBLISHED);
      expect(result.totalMaxScore).toBe('10.00');
      expect(result.questionCount).toBe(3);
    });

    it('should reject publishing a quiz whose dueAt already passed', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        dueAt: new Date(Date.now() - 60_000),
        gradeItem: { id: gradeItemId },
      });
      prisma.quizQuestion.findMany.mockResolvedValue([
        { maxScore: new Prisma.Decimal(4) },
      ]);

      await expect(service.publish(courseId, quizId)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should publish an unscored quiz without creating a GradeItem', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        scoringEnabled: false,
        gradeItem: null,
      });
      prisma.quizQuestion.findMany.mockResolvedValue([
        { maxScore: new Prisma.Decimal(2.5) },
      ]);
      prisma.quiz.update.mockResolvedValue({
        ...baseQuiz,
        scoringEnabled: false,
        status: ActivityStatus.PUBLISHED,
        publishedAt: new Date(),
        gradeItem: null,
      });

      const result = await service.publish(courseId, quizId);

      expect(prisma.gradeItem.upsert).not.toHaveBeenCalled();
      expect(result.status).toBe(ActivityStatus.PUBLISHED);
      expect(result.gradeItemId).toBeNull();
    });
  });

  describe('close', () => {
    it('should refuse every quiz mutation in an ARCHIVED course', async () => {
      prisma.course.findUnique.mockResolvedValue({ status: 'ARCHIVED' });
      await expect(service.close(courseId, quizId)).rejects.toThrow(/lưu trữ/);
      await expect(service.publish(courseId, quizId)).rejects.toThrow(/lưu trữ/);
      await expect(service.reopen(courseId, quizId)).rejects.toThrow(/lưu trữ/);
      await expect(service.remove(courseId, quizId)).rejects.toThrow(/lưu trữ/);
      await expect(
        service.replaceQuestions(teacherId, courseId, quizId, { questions: [] } as any),
      ).rejects.toThrow(/lưu trữ/);
      expect(prisma.quiz.findFirst).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when closing DRAFT quiz', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        gradeItem: null,
        quizQuestions: [],
      });

      await expect(service.close(courseId, quizId)).rejects.toThrow(
        ConflictException,
      );
    });

    it('should close a PUBLISHED quiz', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        gradeItem: { id: gradeItemId },
        quizQuestions: [{ maxScore: new Prisma.Decimal(5) }],
      });
      prisma.quiz.update.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.CLOSED,
        gradeItem: { id: gradeItemId },
      });

      const result = await service.close(courseId, quizId);

      expect(result.status).toBe(ActivityStatus.CLOSED);
      expect(result.totalMaxScore).toBe('5.00');
    });
  });

  describe('reopen', () => {
    it('should reopen a CLOSED quiz when no attempt was finalized by closing', async () => {
      const closedAt = new Date('2026-10-25T00:00:00.000Z');
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.CLOSED,
        updatedAt: closedAt,
        gradeItem: { id: gradeItemId },
        quizQuestions: [{ maxScore: new Prisma.Decimal(5) }],
      });
      prisma.quizAttempt.count.mockResolvedValue(0);
      prisma.quiz.update.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        gradeItem: { id: gradeItemId },
      });

      const result = await service.reopen(courseId, quizId);

      expect(prisma.quizAttempt.count).toHaveBeenCalledWith({
        where: {
          quizId,
          status: { not: AttemptStatus.IN_PROGRESS },
          submittedAt: { gte: closedAt },
        },
      });
      expect(prisma.quiz.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: ActivityStatus.PUBLISHED, hiddenFromCourse: false, closedAt: null } }),
      );
      expect(result.status).toBe(ActivityStatus.PUBLISHED);
    });

    it('should refuse to reopen when some attempt was finalized by closing', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.CLOSED,
        gradeItem: null,
        quizQuestions: [],
      });
      prisma.quizAttempt.count.mockResolvedValue(1);

      await expect(service.reopen(courseId, quizId)).rejects.toThrow(ConflictException);
      expect(prisma.quiz.update).not.toHaveBeenCalled();
    });

    it('should refuse to reopen a PUBLISHED quiz', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        ...baseQuiz,
        status: ActivityStatus.PUBLISHED,
        gradeItem: null,
        quizQuestions: [],
      });

      await expect(service.reopen(courseId, quizId)).rejects.toThrow(ConflictException);
    });
  });

  describe('replaceQuestions', () => {
    const bank = (id: bigint, key: string, ownerId = teacherId) => ({
      id,
      ownerId,
      questionKey: key,
      content: `Câu ${id}`,
      questionType: QuestionType.SINGLE,
      defaultScore: new Prisma.Decimal(1),
      version: 1,
      status: 'ACTIVE',
      choices: [{ id: 1n, content: 'A', isCorrect: true, orderIndex: 1 }],
    });

    it('should replace the whole list in one transaction, ordered by orderIndex', async () => {
      prisma.quiz.findFirst.mockResolvedValue({ id: quizId, status: ActivityStatus.DRAFT });
      prisma.questionBank.findMany.mockResolvedValue([bank(1n, 'k1'), bank(2n, 'k2')]);
      const skill = { id: '5', name: 'Địa chỉ mạng' };
      prisma.quizQuestion.findMany.mockResolvedValue([
        { ...baseQuestion, id: 1n, questionId: 2n, orderIndex: 1, questionSnapshot: { ...baseQuestion.questionSnapshot, skill } },
        { ...baseQuestion, id: 2n, questionId: 1n, orderIndex: 2 },
      ]);

      const result = await service.replaceQuestions(teacherId, courseId, quizId, {
        questions: [
          { questionId: '1', maxScore: 2, orderIndex: 2 },
          { questionId: '2', orderIndex: 1 },
        ],
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.quizQuestion.deleteMany).toHaveBeenCalledWith({ where: { quizId } });
      expect(prisma.quizQuestion.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({ quizId, questionId: 2n, orderIndex: 1, maxScore: new Prisma.Decimal(1), questionSnapshot: expect.objectContaining({ skill }) }),
          expect.objectContaining({ quizId, questionId: 1n, orderIndex: 2, maxScore: new Prisma.Decimal(2) }),
        ],
      });
      expect(result).toHaveLength(2);
      expect(result[0]?.orderIndex).toBe(1);
    });

    it('should reject RETIRED questions, other-teacher questions and duplicated questionKey', async () => {
      prisma.quiz.findFirst.mockResolvedValue({ id: quizId, status: ActivityStatus.DRAFT });

      prisma.questionBank.findMany.mockResolvedValue([{ ...bank(1n, 'k1'), status: 'RETIRED' }]);
      await expect(
        service.replaceQuestions(teacherId, courseId, quizId, { questions: [{ questionId: '1' }] }),
      ).rejects.toThrow(NotFoundException);

      prisma.questionBank.findMany.mockResolvedValue([bank(1n, 'k1', otherTeacherId)]);
      await expect(
        service.replaceQuestions(teacherId, courseId, quizId, { questions: [{ questionId: '1' }] }),
      ).rejects.toThrow(ForbiddenException);

      prisma.questionBank.findMany.mockResolvedValue([bank(1n, 'same'), bank(2n, 'same')]);
      await expect(
        service.replaceQuestions(teacherId, courseId, quizId, {
          questions: [{ questionId: '1' }, { questionId: '2' }],
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should refuse when quiz is not DRAFT', async () => {
      prisma.quiz.findFirst.mockResolvedValue({ id: quizId, status: ActivityStatus.PUBLISHED });
      await expect(
        service.replaceQuestions(teacherId, courseId, quizId, { questions: [] }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove (NC-A5: chuyển vào thùng rác)', () => {
    const updateMany = () => {
      const fn = vi.fn().mockResolvedValue({ count: 1 });
      Object.assign(prisma.quiz, { updateMany: fn });
      return fn;
    };

    it('đề nháp: đặt deletedAt / deletedBy, không xóa cứng, tìm đề chỉ trong mục còn hoạt động', async () => {
      const moved = updateMany();
      prisma.quiz.findFirst.mockResolvedValue({ id: quizId, status: ActivityStatus.DRAFT, title: 'x', moduleId, publishedAt: null });

      const result = await service.remove(courseId, quizId, teacherId);

      expect(prisma.quiz.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: quizId, courseId, deletedAt: null } }),
      );
      expect(moved).toHaveBeenCalledWith({
        where: { id: quizId, deletedAt: null },
        data: { deletedAt: expect.any(Date), deletedBy: teacherId },
      });
      expect(prisma.quiz.delete).not.toHaveBeenCalled();
      expect(result).toEqual({ id: '100', trashed: true });
    });

    it('đề đã có lượt làm vẫn vào thùng rác được — lượt làm / điểm được giữ, lượt dở được chốt', async () => {
      updateMany();
      const attempts = { finalizeOpenAttempts: vi.fn().mockResolvedValue(0) };
      const svc = new QuizService(prisma as unknown as PrismaService, undefined, attempts as never);
      prisma.quiz.findFirst.mockResolvedValue({ id: quizId, status: ActivityStatus.PUBLISHED, title: 'x', moduleId, publishedAt: null });
      prisma.quizAttempt.count.mockResolvedValue(3);

      await expect(svc.remove(courseId, quizId)).resolves.toEqual({ id: '100', trashed: true });
      expect(attempts.finalizeOpenAttempts).toHaveBeenCalledWith(quizId);
      expect(prisma.quiz.delete).not.toHaveBeenCalled();
    });

    it('đề không còn hoạt động (đã ở thùng rác / bị xóa song song) → 404', async () => {
      const moved = updateMany();
      prisma.quiz.findFirst.mockResolvedValue(null);
      await expect(service.remove(courseId, quizId)).rejects.toThrow(NotFoundException);

      prisma.quiz.findFirst.mockResolvedValue({ id: quizId, status: ActivityStatus.DRAFT, title: 'x', moduleId, publishedAt: null });
      moved.mockResolvedValue({ count: 0 });
      await expect(service.remove(courseId, quizId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('addQuestion', () => {
    const bankQuestion = {
      id: 105n,
      ownerId: teacherId,
      questionKey: '00000000-0000-0000-0000-000000000105',
      content: 'Câu hỏi mẫu?',
      questionType: QuestionType.SINGLE,
      defaultScore: new Prisma.Decimal(1),
      version: 1,
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
      choices: [
        { id: 1n, content: 'A', isCorrect: true, orderIndex: 1 },
        { id: 2n, content: 'B', isCorrect: false, orderIndex: 2 },
      ],
    };

    it('should throw ForbiddenException (403) when using another teacher question (IDOR)', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.DRAFT,
      });
      prisma.questionBank.findFirst.mockResolvedValue({
        ...bankQuestion,
        ownerId: otherTeacherId,
      });

      await expect(
        service.addQuestion(teacherId, courseId, quizId, {
          questionId: '105',
          maxScore: 2,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.quizQuestion.create).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when question (same questionKey) already exists in quiz', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.DRAFT,
      });
      prisma.questionBank.findFirst.mockResolvedValue(bankQuestion);
      // Bản mới của cùng một câu (id khác, cùng questionKey) đã có trong đề
      prisma.quizQuestion.findFirst.mockResolvedValue({ id: baseQuestion.id });

      await expect(
        service.addQuestion(teacherId, courseId, quizId, {
          questionId: '105',
        }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.quizQuestion.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { quizId, question: { questionKey: bankQuestion.questionKey } },
        }),
      );
      expect(prisma.quizQuestion.create).not.toHaveBeenCalled();
    });

    it('should only accept ACTIVE bank questions (RETIRED / old version → 404)', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.DRAFT,
      });
      prisma.questionBank.findFirst.mockResolvedValue(null);

      await expect(
        service.addQuestion(teacherId, courseId, quizId, { questionId: '105' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.questionBank.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 105n, status: 'ACTIVE' },
        }),
      );
    });

    it('should snapshot the question and use defaultScore when maxScore omitted', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.DRAFT,
      });
      prisma.questionBank.findFirst.mockResolvedValue(bankQuestion);
      prisma.quizQuestion.findFirst.mockResolvedValue(null);
      prisma.quizQuestion.aggregate.mockResolvedValue({
        _max: { orderIndex: 2 },
      });
      prisma.quizQuestion.create.mockResolvedValue({
        ...baseQuestion,
        orderIndex: 3,
        maxScore: new Prisma.Decimal(1),
      });

      const result = await service.addQuestion(
        teacherId,
        courseId,
        quizId,
        { questionId: '105' },
      );

      expect(prisma.quizQuestion.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          quizId,
          questionId: 105n,
          orderIndex: 3,
          maxScore: new Prisma.Decimal(1),
          questionSnapshot: expect.objectContaining({
            content: 'Câu hỏi mẫu?',
            choices: expect.arrayContaining([
              expect.objectContaining({ content: 'A', isCorrect: true }),
            ]),
          }),
        }),
      });
      expect(result.orderIndex).toBe(3);
    });

    it('should throw ConflictException when quiz is not DRAFT', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.PUBLISHED,
      });

      await expect(
        service.addQuestion(teacherId, courseId, quizId, {
          questionId: '105',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('question score management', () => {
    it('should update maxScore for a quiz question in DRAFT', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.DRAFT,
      });
      prisma.quizQuestion.findFirst.mockResolvedValue(baseQuestion);
      prisma.quizQuestion.update.mockResolvedValue({
        ...baseQuestion,
        maxScore: new Prisma.Decimal(3),
      });

      const result = await service.updateQuestion(courseId, quizId, 700n, {
        maxScore: 3,
      });

      expect(prisma.quizQuestion.update).toHaveBeenCalledWith({
        where: { id: 700n },
        data: { maxScore: new Prisma.Decimal(3) },
      });
      expect(result.maxScore).toBe('3.00');
    });

    it('should remove a question from a DRAFT quiz', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.DRAFT,
      });
      prisma.quizQuestion.findFirst.mockResolvedValue(baseQuestion);

      const result = await service.removeQuestion(courseId, quizId, 700n);

      expect(prisma.quizQuestion.delete).toHaveBeenCalledWith({
        where: { id: 700n },
      });
      expect(result.id).toBe('700');
    });

    it('should lock question editing after publish', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        id: quizId,
        status: ActivityStatus.PUBLISHED,
      });

      await expect(
        service.updateQuestion(courseId, quizId, 700n, { maxScore: 5 }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('findAll', () => {
    it('should hide DRAFT quizzes from students', async () => {
      prisma.quiz.findMany.mockResolvedValue([
        {
          ...baseQuiz,
          status: ActivityStatus.PUBLISHED,
          gradeItem: { id: gradeItemId },
          quizQuestions: [{ maxScore: new Prisma.Decimal(5) }],
        },
      ]);

      const result = await service.findAll(courseId, {
        id: studentId,
        role: UserRole.STUDENT,
      });

      expect(prisma.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            courseId,
            hiddenFromCourse: false,
            deletedAt: null,
            module: { hiddenFromCourse: false, deletedAt: null },
            status: {
              in: [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED],
            },
          },
        }),
      );
      expect(result).toHaveLength(1);
      expect(result[0]).not.toHaveProperty('questions');
    });

    it('should return every quiz in createdAt asc order plus attempt stats for teacher', async () => {
      prisma.quiz.findMany.mockResolvedValue([
        {
          ...baseQuiz,
          gradeItem: { id: gradeItemId },
          quizQuestions: [
            { maxScore: new Prisma.Decimal(5) },
            { maxScore: new Prisma.Decimal(5) },
          ],
        },
      ]);
      prisma.enrollment.count.mockResolvedValue(30);
      // NC-A2: số học viên (distinct) đã nộp đếm trong cơ sở dữ liệu
      const queryRaw = vi.fn().mockResolvedValue([{ quiz_id: quizId, submitted: 2 }]);
      Object.assign(prisma, { $queryRaw: queryRaw });

      const result = await service.findAll(
        courseId,
        { id: teacherId, role: UserRole.TEACHER },
        'DRAFT',
      );

      expect(prisma.quiz.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { courseId, deletedAt: null, status: ActivityStatus.DRAFT },
          orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          include: { gradeItem: { select: { id: true } }, quizQuestions: { select: { maxScore: true } } },
        }),
      );
      expect(queryRaw).toHaveBeenCalledTimes(1);
      expect(queryRaw.mock.calls[0][0].join('?')).toContain('COUNT(DISTINCT student_id)');
      expect(prisma.enrollment.count).toHaveBeenCalledWith({
        where: { courseId, status: 'ACTIVE' },
      });
      // Đếm học viên (distinct) đã nộp / sĩ số ACTIVE — không phải số lượt
      expect(result[0]?.attemptStats).toEqual({ submitted: 2, total: 30 });
      expect(result[0]?.totalMaxScore).toBe('10.00');
      expect(result[0]?.questionCount).toBe(2);
    });

    it('should reject invalid status filter', async () => {
      await expect(
        service.findAll(courseId, {
          id: teacherId,
          role: UserRole.TEACHER,
        }, 'INVALID'),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
