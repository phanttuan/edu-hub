import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import type { QuestionBankService } from '../question-bank.service.js';
import type { CloudinaryService } from '../../resource/cloudinary.service.js';
import * as fileText from './lesson-file-text.js';
import { AiQuestionService } from './ai-question.service.js';
import {
  GENERATE_MAX,
  generateQuestionsOperation,
  generationBatches,
  generationBudgetMs,
  normalizeGeneratedQuestion,
} from './generate-questions.operation.js';
import { AiException } from '../../ai/ai.errors.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { FakeJobQueue } from '../../ai/testing/fake-job-queue.js';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import { CacheService } from '../../../common/redis/cache.service.js';

const teacherId = 9n;
const lessonId = 30n;
const LONG_TEXT = `<p>${'Mảng là cấu trúc dữ liệu lưu các phần tử cùng kiểu liên tiếp trong bộ nhớ. '.repeat(6)}</p>`;

const single = (content: string) => ({
  content,
  questionType: 'SINGLE',
  choices: [
    { content: 'Liên tiếp', isCorrect: true },
    { content: 'Rời rạc', isCorrect: false },
    { content: 'Ngẫu nhiên', isCorrect: false },
    { content: 'Theo cây', isCorrect: false },
  ],
  explanation: 'Bài học nói mảng lưu phần tử liên tiếp trong bộ nhớ.',
});

function draftRow(id: bigint, q: ReturnType<typeof single>, status = 'PENDING') {
  return {
    id,
    lessonId,
    status,
    edited: false,
    questionId: null,
    createdAt: new Date(),
    reviewedAt: null,
    ...q,
    lesson: {
      id: lessonId,
      title: 'Mảng',
      module: {
        course: { id: 1n, courseCode: 'CTDL', name: 'Cấu trúc dữ liệu' },
        learningObjectives: [{ id: 40n, content: 'Giải thích cách mảng lưu phần tử', bloomLevel: 'UNDERSTAND' }],
      },
    },
  };
}

function setup() {
  const tx = {
    aiQuestionDraft: {
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    learningObjective: { findFirst: vi.fn().mockResolvedValue({ id: 40n }) },
  };
  const prisma = {
    lesson: {
      findUnique: vi.fn().mockResolvedValue({
        id: lessonId,
        title: 'Mảng',
        type: 'PAGE',
        content: LONG_TEXT,
        module: { course: { id: 1n, ownerId: teacherId, status: 'ACTIVE' } },
        resources: [],
      }),
    },
    aiQuestionDraft: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi.fn((args: { data: { content: string } }) => args),
    },
    questionBank: { findMany: vi.fn().mockResolvedValue([]) },
    $transaction: vi.fn((arg: unknown) =>
      typeof arg === 'function'
        ? (arg as (client: typeof tx) => unknown)(tx)
        : Promise.resolve((arg as { data: ReturnType<typeof single> }[]).map((a, i) => draftRow(BigInt(i + 1), a.data))),
    ),
  };
  const ai = { generateStructured: vi.fn(), preflight: vi.fn().mockResolvedValue(undefined) };
  const queue = new FakeJobQueue();
  const bank = { create: vi.fn().mockResolvedValue({ id: '501' }) };
  const cloudinary = { generateSignedUrl: vi.fn().mockReturnValue({ url: 'https://files.test/signed' }) };
  const service = new AiQuestionService(
    prisma as unknown as PrismaService,
    ai as unknown as AiService,
    bank as unknown as QuestionBankService,
    cloudinary as unknown as CloudinaryService,
    undefined,
    new AiJobRunner(queue, new RedisLockService(), new CacheService()),
  );
  service.onModuleInit();
  return { service, prisma, tx, ai, bank, cloudinary, queue };
}

describe('AiQuestionService', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  describe('generate', () => {
    it('saves valid AI questions as pending drafts with their source lesson', async () => {
      s.ai.generateStructured.mockResolvedValue({
        data: { questions: [single('Mảng lưu phần tử như thế nào?')], discarded: 1 },
        requestId: '77',
      });
      const result = await s.service.generate(teacherId, lessonId, { count: 2, mode: 'SINGLE' });

      const call = s.ai.generateStructured.mock.calls[0][0];
      expect(call.userId).toBe(teacherId);
      expect(call.input.content).not.toContain('<p>');
      expect(call.source).toEqual({ courseId: '1', lessonId: '30' });
      expect(s.prisma.aiQuestionDraft.create.mock.calls[0][0].data).toMatchObject({
        ownerId: teacherId,
        lessonId,
        aiRequestId: 77n,
        questionType: 'SINGLE',
      });
      expect(result).toMatchObject({ requested: 2, discarded: 1 });
      expect(result.drafts[0]).toMatchObject({
        status: 'PENDING',
        lesson: { id: '30', title: 'Mảng' },
        objectives: [{ id: '40', bloomLevel: 'UNDERSTAND' }],
      });
    });

    describe('more than 10 questions', () => {
      const batch = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => single(`${prefix} câu ${i + 1} nói về điều gì?`));

      it('runs two parallel AI calls on different halves of the lesson and merges them without duplicates', async () => {
        s.ai.generateStructured
          .mockResolvedValueOnce({ data: { questions: batch('Phần đầu', 10), discarded: 1 }, requestId: '90' })
          // Lượt sau lặp lại một câu của lượt đầu → bị loại khi gộp
          .mockResolvedValueOnce({ data: { questions: [...batch('Phần sau', 9), single('Phần đầu câu 1 nói về điều gì?')], discarded: 0 }, requestId: '91' });

        const result = await s.service.generate(teacherId, lessonId, { count: 20, mode: 'SINGLE' });

        expect(s.ai.generateStructured.mock.calls.map((call: any) => [call[0].input.count, call[0].input.focus])).toEqual([
          [10, 'FIRST_HALF'],
          [10, 'SECOND_HALF'],
        ]);
        expect(result.drafts).toHaveLength(19);
        expect(result).toMatchObject({ requested: 20, discarded: 2, partial: false });
        // Mỗi câu ghi đúng lần gọi AI đã sinh ra nó
        const ids = s.prisma.aiQuestionDraft.create.mock.calls.map((call: any) => call[0].data.aiRequestId);
        expect(ids.filter((id: bigint) => id === 90n)).toHaveLength(10);
        expect(ids.filter((id: bigint) => id === 91n)).toHaveLength(9);
      });

      it('keeps the questions of the call that succeeded when the other one fails', async () => {
        s.ai.generateStructured
          .mockResolvedValueOnce({ data: { questions: batch('Phần đầu', 8), discarded: 0 }, requestId: '92' })
          .mockRejectedValueOnce(new AiException('AI_TIMEOUT'));
        const result = await s.service.generate(teacherId, lessonId, { count: 15, mode: 'SINGLE' });
        expect(result.drafts).toHaveLength(8);
        expect(result.partial).toBe(true);
        expect(result.partialReason).toBe('UNAVAILABLE');
      });

      it('says the teacher ran out of AI quota when the second call was rate limited', async () => {
        s.ai.generateStructured
          .mockResolvedValueOnce({ data: { questions: batch('Phần đầu', 8), discarded: 0 }, requestId: '92' })
          .mockRejectedValueOnce(new AiException('AI_RATE_LIMITED', 30));
        const result = await s.service.generate(teacherId, lessonId, { count: 15, mode: 'SINGLE' });
        expect(result).toMatchObject({ partial: true, partialReason: 'RATE_LIMITED' });
      });

      it('reports the rate limit when every call fails', async () => {
        s.ai.generateStructured.mockRejectedValueOnce(new AiException('AI_TIMEOUT')).mockRejectedValueOnce(new AiException('AI_RATE_LIMITED', 30));
        await expect(s.service.generate(teacherId, lessonId, { count: 20, mode: 'SINGLE' })).rejects.toMatchObject({ code: 'AI_RATE_LIMITED' });
        expect(s.prisma.aiQuestionDraft.create).not.toHaveBeenCalled();
      });
    });

    it('never regenerates a question the teacher already rejected', async () => {
      s.prisma.aiQuestionDraft.findMany.mockResolvedValue([{ content: 'Mảng lưu phần tử như thế nào?', status: 'REJECTED' }]);
      s.ai.generateStructured.mockResolvedValue({
        data: { questions: [single('Mảng lưu phần tử như thế nào?'), single('Chỉ số đầu tiên của mảng là bao nhiêu?')], discarded: 0 },
        requestId: '79',
      });
      const result = await s.service.generate(teacherId, lessonId, { count: 2, mode: 'SINGLE' });
      expect(s.prisma.aiQuestionDraft.findMany.mock.calls[0][0].where).toEqual({ ownerId: teacherId, lessonId });
      expect(s.ai.generateStructured.mock.calls[0][0].input.existing).toContain('Mảng lưu phần tử như thế nào?');
      expect(result.drafts).toHaveLength(1);
    });

    it('blocks archived courses and overlapping requests from the same teacher', async () => {
      s.prisma.lesson.findUnique.mockResolvedValueOnce({
        type: 'PAGE',
        content: LONG_TEXT,
        resources: [],
        module: { course: { id: 1n, ownerId: teacherId, status: 'ARCHIVED' } },
      });
      await expect(s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/đã lưu trữ/);
      expect(s.queue.jobs).toHaveLength(0);

      // NC-D1: lần sinh được xếp hàng; khóa giữ tới khi việc nền chạy xong
      const first = await s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' });
      expect(first).toEqual({ jobId: '1', joined: false });
      expect(s.queue.jobs[0].input).toMatchObject({
        queue: 'ai', type: 'ai.generate-questions', createdBy: teacherId, maxAttempts: 1,
        payload: { userId: '9', lessonId: '30', count: 1, mode: 'SINGLE' },
      });
      await expect(s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toBeInstanceOf(ConflictException);
      expect(s.ai.generateStructured).not.toHaveBeenCalled();

      s.ai.generateStructured.mockResolvedValue({ data: { questions: [single('Mảng lưu phần tử như thế nào?')], discarded: 0 }, requestId: '81' });
      const [done] = await s.queue.runAll();
      expect(done.status).toBe('SUCCEEDED');
      expect(done.progress).toBe(90);
      // Kết quả việc có hình dạng `data` của phản hồi đồng bộ cũ (đã tuần tự hóa JSON), kèm câu thông báo
      expect(done.result).toMatchObject({ requested: 1, discarded: 0, partial: false, partialReason: null, message: 'Đã sinh 1 câu hỏi chờ duyệt' });
      expect((done.result as { drafts: { id: string; createdAt: unknown }[] }).drafts[0].id).toBe('1');
      // Xong thì giáo viên sinh tiếp được
      await expect(s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).resolves.toEqual({ jobId: '2', joined: false });
    });

    it('checks input, AI availability and daily quota before queueing; AI errors fail the job with a safe message', async () => {
      // Lỗi đầu vào trả ngay, không xếp hàng
      s.prisma.lesson.findUnique.mockResolvedValueOnce({
        id: lessonId, title: 'Ngắn', type: 'PAGE', content: '<p>Quá ngắn</p>', resources: [],
        module: { course: { id: 1n, ownerId: teacherId, status: 'ACTIVE' } },
      });
      await expect(s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/quá ngắn/);
      // AI tắt / hết lượt trong ngày → lỗi của preflight trả ngay
      s.ai.preflight.mockRejectedValueOnce(new AiException('AI_QUOTA_EXCEEDED'));
      await expect(s.service.requestGenerate(teacherId, lessonId, { count: 12, mode: 'MIXED' })).rejects.toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
      expect(s.ai.preflight.mock.calls[0][1]).toEqual({ validateInput: false });
      expect(s.ai.preflight.mock.calls[0][0]).toMatchObject({ userId: teacherId, source: { courseId: '1', lessonId: '30' } });
      expect(s.queue.jobs).toHaveLength(0);

      await s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' });
      s.ai.generateStructured.mockRejectedValue(new AiException('AI_TIMEOUT'));
      const [failed] = await s.queue.runAll();
      expect(failed).toMatchObject({ status: 'FAILED', error: 'AI phản hồi quá thời gian chờ. Vui lòng thử lại.' });
      // Việc lỗi cũng nhả khóa
      await expect(s.service.requestGenerate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).resolves.toMatchObject({ jobId: '2' });
    });

    it('reports a daily quota error ahead of other failures and explains a partial result', async () => {
      s.ai.generateStructured.mockRejectedValue(new AiException('AI_QUOTA_EXCEEDED'));
      await expect(s.service.generate(teacherId, lessonId, { count: 20, mode: 'SINGLE' })).rejects.toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
      s.ai.generateStructured
        .mockResolvedValueOnce({ data: { questions: [single('Mảng lưu phần tử như thế nào?')], discarded: 0 }, requestId: '90' })
        .mockRejectedValueOnce(new AiException('AI_QUOTA_EXCEEDED'));
      const result = await s.service.generate(teacherId, lessonId, { count: 15, mode: 'SINGLE' });
      expect(result).toMatchObject({ partial: true, partialReason: 'QUOTA_EXCEEDED' });
      expect(result.message).toMatch(/hết lượt AI hôm nay/);
    });

    it('drops questions that repeat ones already generated from the lesson', async () => {
      s.prisma.questionBank.findMany.mockResolvedValue([{ content: 'Mảng lưu phần tử như thế nào?' }]);
      s.ai.generateStructured.mockResolvedValue({
        data: { questions: [single('mảng lưu phần tử như thế nào'), single('Truy cập phần tử mảng tốn bao lâu?')], discarded: 0 },
        requestId: '78',
      });
      const result = await s.service.generate(teacherId, lessonId, { count: 2, mode: 'SINGLE' });
      expect(s.ai.generateStructured.mock.calls[0][0].input.existing).toEqual(['Mảng lưu phần tử như thế nào?']);
      expect(result.drafts).toHaveLength(1);
      expect(result.discarded).toBe(1);
    });

    it('only works on PAGE lessons with enough content, owned by the teacher', async () => {
      s.prisma.lesson.findUnique.mockResolvedValueOnce(null);
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toBeInstanceOf(NotFoundException);

      s.prisma.lesson.findUnique.mockResolvedValueOnce({ type: 'PAGE', content: LONG_TEXT, module: { course: { id: 1n, ownerId: 2n } } });
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toBeInstanceOf(ForbiddenException);

      s.prisma.lesson.findUnique.mockResolvedValueOnce({ type: 'URL', content: null, resources: [], module: { course: { id: 1n, ownerId: teacherId } } });
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toBeInstanceOf(BadRequestException);

      s.prisma.lesson.findUnique.mockResolvedValueOnce({ type: 'PAGE', content: '<p>Ngắn</p>', module: { course: { id: 1n, ownerId: teacherId } } });
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/quá ngắn/);

      expect(s.ai.generateStructured).not.toHaveBeenCalled();
    });
  });

  describe('generate from a lesson file', () => {
    const fileLesson = (resources: unknown[]) => ({
      id: lessonId,
      title: 'Slide chương 1',
      type: 'FILE',
      content: null,
      module: { course: { id: 1n, ownerId: teacherId, status: 'ACTIVE' } },
      resources,
    });
    const pdf = { fileName: 'slide.pdf', storageKey: 'raw/x', mimeType: 'application/pdf', fileSizeBytes: 5000n };

    it('reads the first supported file through a short-lived signed URL and sends its text to the AI', async () => {
      const download = vi.spyOn(fileText, 'downloadLimited').mockResolvedValue(new Uint8Array([1]));
      const extract = vi.spyOn(fileText, 'extractFileText').mockResolvedValue('Mảng lưu các phần tử liên tiếp. '.repeat(10));
      s.prisma.lesson.findUnique.mockResolvedValue(
        fileLesson([{ fileName: 'anh.png', storageKey: 'image/y', mimeType: 'image/png', fileSizeBytes: 10n }, pdf]),
      );
      s.ai.generateStructured.mockResolvedValue({ data: { questions: [single('Mảng lưu phần tử như thế nào?')], discarded: 0 }, requestId: '80' });

      await s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' });

      expect(s.cloudinary.generateSignedUrl).toHaveBeenCalledWith('raw/x', { expiresInSeconds: 120, isDownload: true, format: 'pdf' });
      expect(download).toHaveBeenCalledWith('https://files.test/signed');
      expect(extract.mock.calls[0][1]).toBe('pdf');
      expect(s.ai.generateStructured.mock.calls[0][0].input.content).toContain('Mảng lưu các phần tử liên tiếp');
      download.mockRestore();
      extract.mockRestore();
    });

    it('skips oversized files and falls back to the next readable file', async () => {
      const download = vi.spyOn(fileText, 'downloadLimited').mockResolvedValue(new Uint8Array([1]));
      // Tệp đầu là bản scan (không có văn bản) → dùng tệp Word kế tiếp
      const extract = vi
        .spyOn(fileText, 'extractFileText')
        .mockResolvedValueOnce('')
        .mockResolvedValueOnce('Danh sách liên kết gồm các nút nối với nhau bằng con trỏ. '.repeat(8));
      s.prisma.lesson.findUnique.mockResolvedValue(
        fileLesson([
          { ...pdf, fileName: 'lon.pdf', storageKey: 'raw/big', fileSizeBytes: 20n * 1024n * 1024n },
          { ...pdf, fileName: 'scan.pdf', storageKey: 'raw/scan' },
          { fileName: 'ghi-chu.docx', storageKey: 'raw/doc', mimeType: 'application/octet-stream', fileSizeBytes: 900n },
        ]),
      );
      s.ai.generateStructured.mockResolvedValue({ data: { questions: [single('Danh sách liên kết gồm những gì?')], discarded: 0 }, requestId: '83' });

      await s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' });

      expect(s.cloudinary.generateSignedUrl.mock.calls.map((call: unknown[]) => call[0])).toEqual(['raw/scan', 'raw/doc']);
      expect(s.ai.generateStructured.mock.calls[0][0].input.content).toContain('Danh sách liên kết');
      download.mockRestore();
      extract.mockRestore();
    });

    it('explains why a file lesson cannot be used, without calling the AI', async () => {
      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/chưa có tệp PDF/);

      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([{ ...pdf, fileSizeBytes: 11n * 1024n * 1024n }]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/lớn hơn 10 MB/);

      // Tệp không còn trên kho lưu trữ (404), lỗi mạng tạm thời, tệp vượt giới hạn khi tải → mỗi trường hợp một thông báo
      const download = vi.spyOn(fileText, 'downloadLimited').mockRejectedValue(new fileText.SourceFileError('NOT_FOUND', 404));
      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([pdf]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/không còn trong kho lưu trữ/);

      download.mockRejectedValue(new fileText.SourceFileError('DOWNLOAD_FAILED', 503));
      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([pdf]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/thử lại sau ít phút/);

      download.mockRejectedValue(new fileText.SourceFileError('TOO_LARGE'));
      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([pdf]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/lớn hơn 10 MB/);

      // Tải được nhưng tệp hỏng / có mật khẩu
      download.mockResolvedValue(new Uint8Array([1]));
      const extract = vi.spyOn(fileText, 'extractFileText').mockRejectedValue(new Error('InvalidPDFException'));
      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([pdf]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/Không đọc được nội dung tệp/);

      extract.mockResolvedValue('');
      s.prisma.lesson.findUnique.mockResolvedValueOnce(fileLesson([pdf]));
      await expect(s.service.generate(teacherId, lessonId, { count: 1, mode: 'SINGLE' })).rejects.toThrow(/scan dạng ảnh/);

      expect(s.ai.generateStructured).not.toHaveBeenCalled();
      download.mockRestore();
      extract.mockRestore();
    });
  });

  describe('accept', () => {
    const q = single('Mảng lưu phần tử như thế nào?');
    beforeEach(() => {
      s.tx.aiQuestionDraft.findUnique.mockResolvedValue({ id: 5n, ownerId: teacherId, status: 'PENDING', ...q, lessonId });
    });

    it('adds the question to the bank with its source lesson, unedited', async () => {
      const result = await s.service.accept(teacherId, 'TEACHER', 5n, { ...q, questionType: 'SINGLE' });
      expect(s.bank.create).toHaveBeenCalledWith(
        teacherId,
        expect.objectContaining({ content: q.content }),
        { sourceLessonId: lessonId, objectiveId: null },
        s.tx,
      );
      expect(s.tx.aiQuestionDraft.updateMany.mock.calls[0][0]).toMatchObject({
        where: { id: 5n, ownerId: teacherId, status: 'PENDING' },
        data: { status: 'ACCEPTED', edited: false, questionId: 501n },
      });
      expect(result.edited).toBe(false);
    });

    it('links the question to an objective of the source lesson module only', async () => {
      await s.service.accept(teacherId, 'TEACHER', 5n, { ...q, questionType: 'SINGLE', objectiveId: '40' });
      expect(s.tx.learningObjective.findFirst).toHaveBeenCalledWith({
        where: { id: 40n, module: { lessons: { some: { id: lessonId } } } },
        select: { id: true },
      });
      expect(s.bank.create.mock.calls[0][2]).toEqual({ sourceLessonId: lessonId, objectiveId: 40n });

      s.tx.learningObjective.findFirst.mockResolvedValueOnce(null);
      await expect(
        s.service.accept(teacherId, 'TEACHER', 5n, { ...q, questionType: 'SINGLE', objectiveId: '41' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('records that the teacher edited the question', async () => {
      const result = await s.service.accept(teacherId, 'TEACHER', 5n, {
        ...q,
        questionType: 'SINGLE',
        choices: q.choices.map((c, i) => (i === 3 ? { ...c, content: 'Theo danh sách liên kết' } : c)),
      });
      expect(result.edited).toBe(true);
    });

    it('rejects drafts of other teachers, already reviewed drafts and concurrent accepts', async () => {
      s.tx.aiQuestionDraft.findUnique.mockResolvedValueOnce({ id: 5n, ownerId: 2n, status: 'PENDING', ...q, lessonId });
      await expect(s.service.accept(teacherId, 'TEACHER', 5n, { ...q, questionType: 'SINGLE' })).rejects.toBeInstanceOf(NotFoundException);

      s.tx.aiQuestionDraft.findUnique.mockResolvedValueOnce({ id: 5n, ownerId: teacherId, status: 'REJECTED', ...q, lessonId });
      await expect(s.service.accept(teacherId, 'TEACHER', 5n, { ...q, questionType: 'SINGLE' })).rejects.toBeInstanceOf(ConflictException);

      s.tx.aiQuestionDraft.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(s.service.accept(teacherId, 'TEACHER', 5n, { ...q, questionType: 'SINGLE' })).rejects.toBeInstanceOf(ConflictException);
    });

    it('does not let an admin accept questions', async () => {
      await expect(s.service.accept(teacherId, 'ADMIN', 5n, { ...q, questionType: 'SINGLE' })).rejects.toBeInstanceOf(ForbiddenException);
      expect(s.bank.create).not.toHaveBeenCalled();
    });
  });

  it('rejects a pending draft without touching the bank', async () => {
    s.prisma.aiQuestionDraft.findUnique.mockResolvedValue({ id: 5n, ownerId: teacherId, status: 'PENDING' });
    await expect(s.service.reject(teacherId, 5n)).resolves.toEqual({ id: '5', status: 'REJECTED' });
    expect(s.prisma.aiQuestionDraft.updateMany.mock.calls[0][0].data.status).toBe('REJECTED');
    expect(s.bank.create).not.toHaveBeenCalled();
  });
});

describe('lesson file text', () => {
  it('recognises readable files by extension first, then MIME type', () => {
    expect(fileText.sourceFileKind('Bai giang.PDF', 'application/octet-stream')).toBe('pdf');
    expect(fileText.sourceFileKind('de-cuong', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('docx');
    expect(fileText.sourceFileKind('ghi-chu.md', '')).toBe('text');
    expect(fileText.sourceFileKind('slide.pptx', 'application/vnd.ms-powerpoint')).toBeNull();
    expect(fileText.sourceFileKind('anh.png', 'image/png')).toBeNull();
  });

  it('reports a missing file, a failed download and an oversized file distinctly', async () => {
    const respond = (status: number, body = '', headers: Record<string, string> = {}) =>
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(body || null, { status, headers }));

    let spy = respond(404);
    await expect(fileText.downloadLimited('https://files.test/x')).rejects.toMatchObject({ code: 'NOT_FOUND', httpStatus: 404 });
    spy.mockRestore();

    spy = respond(503);
    await expect(fileText.downloadLimited('https://files.test/x')).rejects.toMatchObject({ code: 'DOWNLOAD_FAILED', httpStatus: 503 });
    spy.mockRestore();

    spy = respond(200, 'x'.repeat(50));
    await expect(fileText.downloadLimited('https://files.test/x', 10)).rejects.toMatchObject({ code: 'TOO_LARGE' });
    spy.mockRestore();

    spy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(fileText.downloadLimited('https://files.test/x')).rejects.toMatchObject({ code: 'DOWNLOAD_FAILED' });
    spy.mockRestore();

    spy = respond(200, 'nội dung');
    expect(new TextDecoder().decode(await fileText.downloadLimited('https://files.test/x'))).toBe('nội dung');
    spy.mockRestore();
  });

  it('reads plain text files as UTF-8, collapsing whitespace and respecting the limit', async () => {
    const data = new TextEncoder().encode('Mảng   là cấu trúc\n\ndữ liệu tuyến tính.');
    expect(await fileText.extractFileText(data, 'text', 100)).toBe('Mảng là cấu trúc dữ liệu tuyến tính.');
    expect(await fileText.extractFileText(data, 'text', 4)).toBe('Mảng');
  });
});

describe('generateQuestionsOperation', () => {
  it('discards malformed questions before they reach the teacher', () => {
    const op = generateQuestionsOperation('SINGLE', 4);
    const twoCorrect = { ...single('Câu có hai đáp án đúng?'), choices: [{ content: 'A', isCorrect: true }, { content: 'B', isCorrect: true }] };
    const dupChoices = { ...single('Câu có lựa chọn trùng nhau?'), choices: [{ content: 'A', isCorrect: true }, { content: 'a', isCorrect: false }] };
    const result = op.validateOutput({ questions: [single('Mảng lưu phần tử như thế nào?'), twoCorrect, dupChoices, single('Mảng lưu phần tử như thế nào')] });
    expect(result.questions).toHaveLength(1);
    expect(result.discarded).toBe(3);
  });

  it('allows up to 20 questions per request, split into AI calls of at most 10', () => {
    expect(GENERATE_MAX).toBe(20);
    expect([1, 10, 11, 15, 20].map(generationBatches)).toEqual([[1], [10], [6, 5], [8, 7], [10, 10]]);
    // Mỗi lượt được thêm thời gian theo số câu (10 câu đo được 11–23 giây), không vượt 35 giây
    expect(generateQuestionsOperation('SINGLE', 5).attemptTimeoutMs).toBe(20_000);
    expect(generateQuestionsOperation('SINGLE', 10).attemptTimeoutMs).toBe(30_000);
    expect(generationBudgetMs(1_000)).toBe(35_000);

    const op = generateQuestionsOperation('SINGLE', 10);
    const base = { lessonTitle: 'Mảng', content: 'x'.repeat(60), mode: 'SINGLE' as const, existing: [] };
    expect(() => op.validateInput({ ...base, count: 10, focus: 'FIRST_HALF' })).not.toThrow();
    expect(() => op.validateInput({ ...base, count: 11 })).toThrow();
    expect(op.render({ ...base, count: 10, focus: 'SECOND_HALF' }).system).toContain('NỬA SAU');
    expect(op.render({ ...base, count: 10 }).system).not.toContain('NỬA');
    // Đầu ra dài hơn số câu yêu cầu thì phần dư bị bỏ
    const many = Array.from({ length: 15 }, (_, i) => single(`Câu hỏi số ${i + 1} về mảng là gì?`));
    expect(op.validateOutput({ questions: many }).questions).toHaveLength(10);
  });

  it('fails when no question is usable', () => {
    expect(() => generateQuestionsOperation('SINGLE', 2).validateOutput({ questions: [{ content: 'x' }] })).toThrow();
  });

  it('checks MULTIPLE questions have at least two correct and one wrong answer', () => {
    const base = single('Những phát biểu nào đúng về mảng?');
    const allCorrect = { ...base, questionType: 'MULTIPLE', choices: base.choices.map((c) => ({ ...c, isCorrect: true })) };
    const ok = { ...base, questionType: 'MULTIPLE', choices: base.choices.map((c, i) => ({ ...c, isCorrect: i < 2 })) };
    expect(normalizeGeneratedQuestion(allCorrect, 'MULTIPLE')).toBeNull();
    expect(normalizeGeneratedQuestion(ok, 'MULTIPLE')).not.toBeNull();
    expect(normalizeGeneratedQuestion(ok, 'SINGLE')).toBeNull();
  });
});
