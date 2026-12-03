import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { QuestionBankService } from './question-bank.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ActivityStatus,
  QuestionStatus,
  QuestionType,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

describe('QuestionBankService', () => {
  let service: QuestionBankService;
  let prisma: {
    questionBank: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    questionSet: {
      findMany: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    quizQuestion: {
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    learningObjective: { findFirst: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };

  const teacherId = 10n;
  const setId = 9n;
  const questionId = 700n;
  const questionKey = '11111111-1111-1111-1111-111111111111';

  const baseQuestion = {
    id: questionId,
    ownerId: teacherId,
    setId,
    questionKey,
    content: 'Câu hỏi mẫu?',
    questionType: QuestionType.SINGLE,
    defaultScore: new Prisma.Decimal(1),
    version: 1,
    status: QuestionStatus.ACTIVE,
    createdAt: new Date('2026-10-20T00:00:00.000Z'),
    updatedAt: new Date('2026-10-20T00:00:00.000Z'),
    choices: [
      { id: 1n, content: 'Đáp án A', isCorrect: true, orderIndex: 1 },
      { id: 2n, content: 'Đáp án B', isCorrect: false, orderIndex: 2 },
    ],
    set: { id: setId, name: 'Bộ A' },
    _count: { quizQuestions: 2 },
  };

  beforeEach(() => {
    prisma = {
      questionBank: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        aggregate: vi.fn(),
        count: vi.fn().mockResolvedValue(1),
      },
      questionSet: {
        findMany: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      quizQuestion: {
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn(),
        count: vi.fn().mockResolvedValue(1),
      },
      learningObjective: { findFirst: vi.fn().mockResolvedValue({ id: 40n }), findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (cb: (tx: typeof prisma) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    service = new QuestionBankService(prisma as unknown as PrismaService);
  });

  describe('findAll', () => {
    it('chỉ lấy câu ACTIVE và lọc theo bộ câu hỏi', async () => {
      prisma.questionBank.findMany.mockResolvedValue([baseQuestion]);

      const result = await service.findAll(
        teacherId,
        '  mẫu  ',
        'single',
        '9',
        false,
      );

      expect(prisma.questionBank.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            ownerId: teacherId,
            status: QuestionStatus.ACTIVE,
            content: { contains: 'mẫu', mode: 'insensitive' },
            questionType: QuestionType.SINGLE,
            setId,
          },
        }),
      );
      // NC-A2: hợp đồng phân trang chung
      expect(result.meta).toEqual({ total: 1, page: 1, limit: 50, totalPages: 1 });
      expect(result.items[0]).toMatchObject({
        id: '700',
        setId: '9',
        setName: 'Bộ A',
        usageCount: 2,
      });
    });

    it('NC-A2: phân trang theo hợp đồng chung, mỗi trang tối đa 100 câu', async () => {
      prisma.questionBank.findMany.mockResolvedValue([]);
      prisma.questionBank.count.mockResolvedValue(250);

      const result = await service.findAll(teacherId, undefined, undefined, undefined, false, { page: 2, limit: 500 });

      expect(prisma.questionBank.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 100, take: 100 }));
      expect(result.meta).toEqual({ total: 250, page: 2, limit: 100, totalPages: 3 });
    });

    it('lọc câu chưa phân bộ bằng setId = null', async () => {
      prisma.questionBank.findMany.mockResolvedValue([]);

      await service.findAll(teacherId, undefined, undefined, undefined, true);

      expect(prisma.questionBank.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            ownerId: teacherId,
            status: QuestionStatus.ACTIVE,
            setId: null,
          },
        }),
      );
    });

    it('không cho lọc đồng thời setId và unfiled', async () => {
      await expect(
        service.findAll(teacherId, undefined, undefined, '9', true),
      ).rejects.toThrow(BadRequestException);
    });

    it('từ chối loại câu hỏi không hợp lệ', async () => {
      await expect(
        service.findAll(teacherId, undefined, 'ESSAY'),
      ).rejects.toThrow('Loại câu hỏi không hợp lệ');
    });
  });

  describe('findOne', () => {
    it('trả 404 khi câu hỏi thuộc giáo viên khác (chống IDOR)', async () => {
      prisma.questionBank.findFirst.mockResolvedValue(null);

      await expect(service.findOne(teacherId, questionId)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.questionBank.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: questionId, ownerId: teacherId },
        }),
      );
    });
  });

  describe('create', () => {
    const payload = {
      content: ' Câu hỏi mới? ',
      questionType: QuestionType.SINGLE,
      choices: [
        { content: ' Đúng ', isCorrect: true },
        { content: 'Sai', isCorrect: false },
      ],
    };

    it('từ chối setId thuộc giáo viên khác', async () => {
      prisma.questionSet.findFirst.mockResolvedValue(null);

      await expect(
        service.create(teacherId, { ...payload, setId: '9' }),
      ).rejects.toThrow('Bộ câu hỏi không tồn tại hoặc không thuộc về bạn');
      expect(prisma.questionBank.create).not.toHaveBeenCalled();
    });

    it('tạo câu hỏi trong bộ và trim nội dung', async () => {
      prisma.questionSet.findFirst.mockResolvedValue({ id: setId });
      prisma.questionBank.create.mockResolvedValue(baseQuestion);

      const result = await service.create(teacherId, {
        ...payload,
        setId: '9',
      });

      expect(prisma.questionBank.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            ownerId: teacherId,
            setId,
            content: 'Câu hỏi mới?',
          }),
        }),
      );
      expect(result.id).toBe('700');
    });

    it('nhận mục tiêu học tập khi tạo câu hỏi, từ chối mục tiêu không thuộc giáo viên', async () => {
      prisma.questionBank.create.mockResolvedValue({ ...baseQuestion, objectiveId: 40n });
      const dto = {
        content: 'Câu hỏi mẫu?',
        questionType: QuestionType.SINGLE,
        objectiveId: '40',
        choices: [
          { content: 'A', isCorrect: true },
          { content: 'B', isCorrect: false },
        ],
      };
      await service.create(teacherId, dto);
      expect(prisma.questionBank.create.mock.calls[0][0].data.objectiveId).toBe(40n);

      prisma.learningObjective.findFirst.mockResolvedValue(null);
      await expect(service.create(teacherId, dto)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.questionBank.create).toHaveBeenCalledTimes(1);
    });

    it('từ chối câu SINGLE có nhiều hơn một đáp án đúng', async () => {
      await expect(
        service.create(teacherId, {
          ...payload,
          choices: [
            { content: 'A', isCorrect: true },
            { content: 'B', isCorrect: true },
          ],
        }),
      ).rejects.toThrow(
        'Câu hỏi một đáp án chỉ được có đúng một lựa chọn đúng',
      );
    });

    it('từ chối câu MULTIPLE có ít hơn hai đáp án đúng', async () => {
      await expect(
        service.create(teacherId, {
          ...payload,
          questionType: QuestionType.MULTIPLE,
        }),
      ).rejects.toThrow(
        'Câu hỏi nhiều đáp án phải có ít nhất hai lựa chọn đúng',
      );
    });
  });

  describe('validateChoices (CS-19)', () => {
    const base = { content: 'Câu hỏi?', questionType: QuestionType.MULTIPLE };
    it('từ chối hai lựa chọn trùng nội dung (không phân biệt hoa thường / khoảng trắng)', async () => {
      await expect(
        service.create(teacherId, { ...base, questionType: QuestionType.SINGLE, choices: [{ content: 'Hà  Nội', isCorrect: true }, { content: 'hà nội', isCorrect: false }] }),
      ).rejects.toThrow('Lựa chọn 2 trùng nội dung với lựa chọn 1');
    });
    it('từ chối câu nhiều đáp án mà mọi lựa chọn đều đúng', async () => {
      await expect(
        service.create(teacherId, { ...base, choices: [{ content: 'A', isCorrect: true }, { content: 'B', isCorrect: true }] }),
      ).rejects.toThrow('Câu hỏi nhiều đáp án phải có ít nhất một lựa chọn sai');
    });
  });

  describe('update', () => {
    it('chỉ đổi bộ câu hỏi thì cập nhật trực tiếp, không tạo phiên bản', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        setId: null,
        set: null,
        _count: { quizQuestions: 0 },
      });
      prisma.questionSet.findFirst.mockResolvedValue({ id: setId });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        setId,
        set: { id: setId, name: 'Bộ A' },
      });

      const result = await service.update(teacherId, questionId, {
        setId: '9',
      });

      expect(prisma.questionBank.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: questionId },
          data: { set: { connect: { id: setId } } },
        }),
      );
      expect(prisma.questionBank.create).not.toHaveBeenCalled();
      expect(result.version).toBe(1);
      expect(result.setId).toBe('9');
    });

    it('chỉ sửa lời giải thích của câu đã dùng: cập nhật tại chỗ, không tạo phiên bản', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ ...baseQuestion, explanation: 'Cũ', _count: { quizQuestions: 2 } });
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, explanation: 'Giải thích mới' });

      await service.update(teacherId, questionId, { explanation: '  Giải thích mới ' });

      expect(prisma.questionBank.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: questionId }, data: { explanation: 'Giải thích mới' } }),
      );
      expect(prisma.questionBank.create).not.toHaveBeenCalled();
    });

    it('sửa lời giải thích: cập nhật luôn snapshot của đề còn ở dạng nháp', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ ...baseQuestion, explanation: 'Cũ' });
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, explanation: 'Mới' });
      prisma.quizQuestion.findMany.mockResolvedValue([{ id: 5n, questionSnapshot: { content: 'Câu hỏi mẫu?', explanation: 'Cũ' } }]);

      await service.update(teacherId, questionId, { explanation: 'Mới' });

      expect(prisma.quizQuestion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { questionId, quiz: { status: 'DRAFT' } } }),
      );
      expect(prisma.quizQuestion.update).toHaveBeenCalledWith({
        where: { id: 5n },
        data: { questionSnapshot: { content: 'Câu hỏi mẫu?', explanation: 'Mới' } },
      });
      // Đề nháp và câu trong ngân hàng được ghi trong cùng một giao dịch
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('gắn / đổi / bỏ mục tiêu học tập tại chỗ, chỉ nhận mục tiêu thuộc khóa học của giáo viên', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ ...baseQuestion, objectiveId: null });
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, objectiveId: 40n });

      await service.update(teacherId, questionId, { objectiveId: '40' });
      expect(prisma.learningObjective.findFirst).toHaveBeenCalledWith({
        where: { id: 40n, module: { course: { ownerId: teacherId } } },
        select: { id: true },
      });
      expect(prisma.questionBank.update.mock.calls[0][0].data).toEqual({ objective: { connect: { id: 40n } } });
      expect(prisma.questionBank.create).not.toHaveBeenCalled();

      // Bỏ gắn
      prisma.questionBank.findFirst.mockResolvedValue({ ...baseQuestion, objectiveId: 40n });
      await service.update(teacherId, questionId, { objectiveId: null });
      expect(prisma.questionBank.update.mock.calls[1][0].data).toEqual({ objective: { disconnect: true } });

      // Mục tiêu của giáo viên khác
      prisma.learningObjective.findFirst.mockResolvedValue(null);
      await expect(service.update(teacherId, questionId, { objectiveId: '41' })).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.questionBank.update).toHaveBeenCalledTimes(2);
    });

    it('câu đã dùng nhưng chỉ đổi bộ: update in-place dù client gửi lại nội dung', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        setId: null,
        set: null,
        _count: { quizQuestions: 1 },
      });
      prisma.questionSet.findFirst.mockResolvedValue({ id: setId });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        version: 1,
        setId,
      });

      const result = await service.update(teacherId, questionId, {
        content: baseQuestion.content,
        questionType: QuestionType.SINGLE,
        defaultScore: 1,
        setId: '9',
        choices: baseQuestion.choices.map((choice) => ({
          content: choice.content,
          isCorrect: choice.isCorrect,
        })),
      });

      expect(prisma.questionBank.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            set: { connect: { id: setId } },
            defaultScore: expect.anything(),
          }),
        }),
      );
      expect(prisma.questionBank.aggregate).not.toHaveBeenCalled();
      expect(prisma.questionBank.create).not.toHaveBeenCalled();
      expect(result.version).toBe(1);
    });

    it('chuyển câu hỏi về chưa phân bộ bằng setId = null', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        _count: { quizQuestions: 0 },
      });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        setId: null,
        set: null,
      });

      await service.update(teacherId, questionId, { setId: null });

      expect(prisma.questionBank.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { set: { disconnect: true } },
        }),
      );
    });

    it('câu chưa được dùng: sửa nội dung trực tiếp và thay toàn bộ lựa chọn', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        _count: { quizQuestions: 0 },
      });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        content: 'Nội dung mới',
        setId: null,
        set: null,
      });

      await service.update(teacherId, questionId, {
        content: ' Nội dung mới ',
        setId: null,
        choices: [
          { content: 'A', isCorrect: true },
          { content: 'B', isCorrect: false },
        ],
      });

      expect(prisma.questionBank.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: questionId },
          data: expect.objectContaining({
            content: 'Nội dung mới',
            set: { disconnect: true },
            choices: expect.objectContaining({
              deleteMany: {},
              create: [
                { content: 'A', isCorrect: true, orderIndex: 1 },
                { content: 'B', isCorrect: false, orderIndex: 2 },
              ],
            }),
          }),
        }),
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('câu đã được quiz dùng: tạo version mới và giữ setId cũ', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        _count: { quizQuestions: 1 },
      });
      prisma.questionBank.aggregate.mockResolvedValue({
        _max: { version: 3 },
      });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        status: QuestionStatus.RETIRED,
      });
      prisma.questionBank.create.mockResolvedValue({
        ...baseQuestion,
        id: 900n,
        content: 'Nội dung mới',
        version: 4,
        _count: { quizQuestions: 0 },
      });

      const result = await service.update(teacherId, questionId, {
        content: 'Nội dung mới',
      });

      expect(prisma.questionBank.update).toHaveBeenCalledWith({
        where: { id: questionId },
        data: { status: QuestionStatus.RETIRED },
      });
      expect(prisma.questionBank.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            questionKey,
            setId,
            content: 'Nội dung mới',
            version: 4,
            status: QuestionStatus.ACTIVE,
          }),
        }),
      );
      expect(result).toMatchObject({
        id: '900',
        version: 4,
        setId: '9',
        usageCount: 0,
      });
    });

    it('chỉ tìm câu ACTIVE khi sửa: câu RETIRED → 404, không hồi sinh', async () => {
      prisma.questionBank.findFirst.mockResolvedValue(null);

      await expect(
        service.update(teacherId, questionId, { content: 'Nội dung mới' }),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.questionBank.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: questionId, ownerId: teacherId, status: QuestionStatus.ACTIVE },
        }),
      );
      expect(prisma.questionBank.create).not.toHaveBeenCalled();
    });

    it('CS-19: câu chỉ nằm trong đề nháp → sửa tại chỗ (không sinh phiên bản) và làm mới snapshot đề nháp', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ ...baseQuestion, _count: { quizQuestions: 1 } });
      prisma.quizQuestion.count.mockResolvedValue(0);
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, content: 'Nội dung mới' });
      prisma.quizQuestion.findMany.mockResolvedValue([{ id: 5000n, questionSnapshot: {}, quiz: { status: ActivityStatus.DRAFT } }]);

      await service.update(teacherId, questionId, {
        content: 'Nội dung mới',
        choices: [
          { content: 'Mới A', isCorrect: true },
          { content: 'Mới B', isCorrect: false },
        ],
      });

      expect(prisma.questionBank.create).not.toHaveBeenCalled();
      expect(prisma.questionBank.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: questionId } }));
      expect(prisma.quizQuestion.update).toHaveBeenCalledWith({
        where: { id: 5000n },
        data: { questionSnapshot: expect.objectContaining({ content: 'Nội dung mới' }) },
      });
    });

    it('câu đã dùng trong đề DRAFT: version mới + đề nháp được chuyển sang bản mới với snapshot mới', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        _count: { quizQuestions: 1 },
      });
      prisma.questionBank.aggregate.mockResolvedValue({ _max: { version: 1 } });
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, status: QuestionStatus.RETIRED });
      const nextVersion = {
        ...baseQuestion,
        id: 901n,
        content: 'Nội dung mới',
        version: 2,
        choices: [
          { id: 11n, content: 'Mới A', isCorrect: true, orderIndex: 1 },
          { id: 12n, content: 'Mới B', isCorrect: false, orderIndex: 2 },
        ],
        _count: { quizQuestions: 0 },
      };
      prisma.questionBank.create.mockResolvedValue(nextVersion);
      prisma.quizQuestion.findMany.mockResolvedValue([{ id: 5000n }]);

      const result = await service.update(teacherId, questionId, {
        content: 'Nội dung mới',
        choices: [
          { content: 'Mới A', isCorrect: true },
          { content: 'Mới B', isCorrect: false },
        ],
      });

      expect(prisma.quizQuestion.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { questionId, quiz: { status: ActivityStatus.DRAFT } },
        }),
      );
      expect(prisma.quizQuestion.update).toHaveBeenCalledWith({
        where: { id: 5000n },
        data: {
          questionId: 901n,
          questionSnapshot: expect.objectContaining({
            questionId: '901',
            questionKey,
            version: 2,
            content: 'Nội dung mới',
            choices: [
              { id: '11', content: 'Mới A', isCorrect: true, orderIndex: 1 },
              { id: '12', content: 'Mới B', isCorrect: false, orderIndex: 2 },
            ],
          }),
        },
      });
      expect(result).toMatchObject({ id: '901', version: 2, usageCount: 1 });
    });

    it('làm mới snapshot đề nháp nhưng giữ nhãn kỹ năng giáo viên đã duyệt cho câu trong đề', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ ...baseQuestion, _count: { quizQuestions: 2 } });
      prisma.questionBank.aggregate.mockResolvedValue({ _max: { version: 1 } });
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, status: QuestionStatus.RETIRED });
      prisma.questionBank.create.mockResolvedValue({
        ...baseQuestion,
        id: 901n,
        content: 'Nội dung mới',
        version: 2,
        choices: [
          { id: 11n, content: 'Mới A', isCorrect: true, orderIndex: 1 },
          { id: 12n, content: 'Mới B', isCorrect: false, orderIndex: 2 },
        ],
        _count: { quizQuestions: 0 },
      });
      const skill = { id: '9', name: 'Mảng' };
      prisma.quizQuestion.findMany.mockResolvedValue([
        { id: 5000n, questionSnapshot: { content: 'Cũ', skill } },
        { id: 5001n, questionSnapshot: { content: 'Cũ' } },
      ]);

      await service.update(teacherId, questionId, {
        content: 'Nội dung mới',
        choices: [
          { content: 'Mới A', isCorrect: true },
          { content: 'Mới B', isCorrect: false },
        ],
      });

      const [withSkill, withoutSkill] = prisma.quizQuestion.update.mock.calls.map((call) => call[0]);
      expect(withSkill.data.questionSnapshot).toMatchObject({ content: 'Nội dung mới', skill });
      expect(withoutSkill.data.questionSnapshot).toMatchObject({ content: 'Nội dung mới' });
      expect(withoutSkill.data.questionSnapshot).not.toHaveProperty('skill');
    });

    it('sửa câu đã dùng kèm đổi bộ → version mới mang setId mới', async () => {
      const newSetId = 20n;
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        _count: { quizQuestions: 1 },
      });
      prisma.questionSet.findFirst.mockResolvedValue({ id: newSetId });
      prisma.questionBank.aggregate.mockResolvedValue({
        _max: { version: 3 },
      });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        status: QuestionStatus.RETIRED,
      });
      prisma.questionBank.create.mockResolvedValue({
        ...baseQuestion,
        id: 901n,
        setId: newSetId,
        content: 'Nội dung mới và bộ mới',
        version: 4,
        _count: { quizQuestions: 0 },
        set: { id: newSetId, name: 'Bộ mới' },
      });

      const result = await service.update(teacherId, questionId, {
        content: 'Nội dung mới và bộ mới',
        setId: '20',
      });

      expect(prisma.questionSet.findFirst).toHaveBeenCalledWith({
        where: { id: newSetId, ownerId: teacherId },
        select: { id: true },
      });
      expect(prisma.questionBank.update).toHaveBeenCalledWith({
        where: { id: questionId },
        data: { status: QuestionStatus.RETIRED },
      });
      expect(prisma.questionBank.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            questionKey,
            setId: newSetId,
            content: 'Nội dung mới và bộ mới',
            version: 4,
            status: QuestionStatus.ACTIVE,
          }),
        }),
      );
      expect(result).toMatchObject({
        id: '901',
        version: 4,
        setId: '20',
        usageCount: 0,
      });
    });

    it('sửa câu đã dùng kèm chuyển về chưa phân bộ → version mới mang setId = null', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({
        ...baseQuestion,
        _count: { quizQuestions: 1 },
      });
      prisma.questionBank.aggregate.mockResolvedValue({
        _max: { version: 3 },
      });
      prisma.questionBank.update.mockResolvedValue({
        ...baseQuestion,
        status: QuestionStatus.RETIRED,
      });
      prisma.questionBank.create.mockResolvedValue({
        ...baseQuestion,
        id: 902n,
        setId: null,
        set: null,
        content: 'Nội dung mới chưa phân bộ',
        version: 4,
        _count: { quizQuestions: 0 },
      });

      const result = await service.update(teacherId, questionId, {
        content: 'Nội dung mới chưa phân bộ',
        setId: null,
      });

      expect(prisma.questionBank.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            questionKey,
            setId: null,
            content: 'Nội dung mới chưa phân bộ',
            version: 4,
            status: QuestionStatus.ACTIVE,
          }),
        }),
      );
      expect(result).toMatchObject({
        id: '902',
        version: 4,
        setId: null,
        usageCount: 0,
      });
    });

    it('trả 404 khi sửa câu hỏi của giáo viên khác', async () => {
      prisma.questionBank.findFirst.mockResolvedValue(null);

      await expect(
        service.update(teacherId, questionId, { content: 'Hack' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('xóa mềm câu hỏi bằng trạng thái RETIRED', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ id: questionId });
      prisma.questionBank.update.mockResolvedValue({ id: questionId });

      const result = await service.remove(teacherId, questionId);

      expect(prisma.questionBank.update).toHaveBeenCalledWith({
        where: { id: questionId },
        data: { status: QuestionStatus.RETIRED },
        select: { id: true },
      });
      expect(result).toEqual({ id: '700' });
    });

    it('CS-18: câu đang nằm trong đề nháp → 409 trừ khi đã xác nhận (force)', async () => {
      prisma.questionBank.findFirst.mockResolvedValue({ id: questionId });
      prisma.questionBank.update.mockResolvedValue({ id: questionId });
      prisma.quizQuestion.findMany.mockResolvedValue([{ quiz: { title: 'Đề 1' } }]);
      await expect(service.remove(teacherId, questionId)).rejects.toThrow(ConflictException);
      await expect(service.remove(teacherId, questionId, true)).resolves.toEqual({ id: '700' });
    });

    it('CS-18: khôi phục câu đã ẩn khi là bản mới nhất; có bản ACTIVE mới hơn thì 409', async () => {
      prisma.questionBank.findFirst
        .mockResolvedValueOnce({ id: questionId, status: QuestionStatus.RETIRED, questionKey, version: 1 })
        .mockResolvedValueOnce(null);
      prisma.questionBank.update.mockResolvedValue({ ...baseQuestion, status: QuestionStatus.ACTIVE });
      await expect(service.restore(teacherId, questionId)).resolves.toMatchObject({ status: QuestionStatus.ACTIVE });

      prisma.questionBank.findFirst
        .mockResolvedValueOnce({ id: questionId, status: QuestionStatus.RETIRED, questionKey, version: 1 })
        .mockResolvedValueOnce({ version: 2, status: QuestionStatus.ACTIVE });
      await expect(service.restore(teacherId, questionId)).rejects.toThrow(ConflictException);
    });

    it('trả 404 khi xóa câu hỏi của giáo viên khác', async () => {
      prisma.questionBank.findFirst.mockResolvedValue(null);

      await expect(service.remove(teacherId, questionId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('question sets', () => {
    it('đếm số câu ACTIVE trong từng bộ', async () => {
      prisma.questionSet.findMany.mockResolvedValue([
        {
          id: setId,
          ownerId: teacherId,
          name: 'Bộ A',
          createdAt: new Date('2026-10-20T00:00:00.000Z'),
          updatedAt: new Date('2026-10-20T00:00:00.000Z'),
          _count: { questions: 2 },
        },
      ]);

      const result = await service.findSets(teacherId);

      expect(result[0]).toMatchObject({ name: 'Bộ A', questionCount: 2 });
    });

    it('từ chối tạo bộ trùng tên', async () => {
      prisma.questionSet.findFirst.mockResolvedValue({ id: setId });

      await expect(
        service.createSet(teacherId, { name: 'Bộ A' }),
      ).rejects.toThrow('Tên bộ câu hỏi đã tồn tại');
      expect(prisma.questionSet.create).not.toHaveBeenCalled();
    });

    it('tạo bộ câu hỏi mới', async () => {
      prisma.questionSet.findFirst.mockResolvedValue(null);
      prisma.questionSet.create.mockResolvedValue({
        id: setId,
        ownerId: teacherId,
        name: 'Bộ A',
        createdAt: new Date('2026-10-20T00:00:00.000Z'),
        updatedAt: new Date('2026-10-20T00:00:00.000Z'),
        _count: { questions: 0 },
      });

      const result = await service.createSet(teacherId, { name: ' Bộ A ' });

      expect(prisma.questionSet.create).toHaveBeenCalledWith({
        data: { ownerId: teacherId, name: 'Bộ A' },
        include: { _count: { select: { questions: { where: { status: QuestionStatus.ACTIVE } } } } },
      });
      expect(result).toMatchObject({ id: '9', name: 'Bộ A', questionCount: 0 });
    });

    it('trả 404 khi đổi tên bộ của giáo viên khác', async () => {
      prisma.questionSet.findFirst.mockResolvedValue(null);

      await expect(
        service.updateSet(teacherId, setId, { name: 'Mới' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('từ chối đổi tên trùng với bộ khác', async () => {
      prisma.questionSet.findFirst
        .mockResolvedValueOnce({ id: setId })
        .mockResolvedValueOnce({ id: 99n });

      await expect(
        service.updateSet(teacherId, setId, { name: 'Bộ B' }),
      ).rejects.toThrow('Tên bộ câu hỏi đã tồn tại');
    });

    it('xóa bộ câu hỏi của chính giáo viên', async () => {
      prisma.questionSet.findFirst.mockResolvedValue({ id: setId });
      prisma.questionSet.delete.mockResolvedValue({ id: setId });

      const result = await service.removeSet(teacherId, setId);

      expect(prisma.questionSet.delete).toHaveBeenCalledWith({
        where: { id: setId },
      });
      expect(result).toEqual({ id: '9' });
    });

    it('trả 404 khi xóa bộ của giáo viên khác', async () => {
      prisma.questionSet.findFirst.mockResolvedValue(null);

      await expect(service.removeSet(teacherId, setId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
