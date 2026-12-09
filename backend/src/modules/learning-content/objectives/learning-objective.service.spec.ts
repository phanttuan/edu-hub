import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import type { LearningContentService } from '../learning-content.service.js';
import { LearningObjectiveService } from './learning-objective.service.js';
import { objectiveKey, suggestObjectivesOperation } from './learning-objective.operation.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { FakeJobQueue } from '../../ai/testing/fake-job-queue.js';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import { CacheService } from '../../../common/redis/cache.service.js';

const courseId = 1n;
const moduleId = 5n;
const teacherId = 9n;

function setup() {
  const tx = {
    learningObjective: {
      deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
    $queryRaw: vi.fn().mockResolvedValue([{ id: moduleId }]),
  };
  const prisma = {
    module: {
      findFirst: vi.fn().mockResolvedValue({ id: moduleId, title: 'Chương 1: Mảng', course: { name: 'Cấu trúc dữ liệu', status: 'ACTIVE' } }),
    },
    lesson: { findMany: vi.fn().mockResolvedValue([{ title: 'Mảng một chiều', type: 'PAGE', description: null, content: '<p>Khai báo và duyệt mảng</p>' }]) },
    learningObjective: { findMany: vi.fn().mockResolvedValue([]) },
    aiRequestLog: { count: vi.fn().mockResolvedValue(0) },
    $transaction: vi.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const ai = { generateStructured: vi.fn(), preflight: vi.fn().mockResolvedValue(undefined) };
  const content = { invalidateCourseCache: vi.fn().mockResolvedValue(undefined) };
  const queue = new FakeJobQueue();
  const service = new LearningObjectiveService(
    prisma as unknown as PrismaService,
    ai as unknown as AiService,
    content as unknown as LearningContentService,
    new AiJobRunner(queue, new RedisLockService(), new CacheService()),
  );
  service.onModuleInit();
  return { service, prisma, tx, ai, content, queue };
}

describe('LearningObjectiveService', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  describe('save', () => {
    it('saves the module objectives in the given order and clears the course content cache', async () => {
      await s.service.save(courseId, moduleId, teacherId, [
        { content: 'Trình bày cách khai báo mảng', bloomLevel: 'REMEMBER' },
        { content: 'Áp dụng vòng lặp để duyệt mảng', bloomLevel: 'APPLY' },
      ]);
      expect(s.tx.learningObjective.deleteMany).toHaveBeenCalledWith({ where: { moduleId, id: { notIn: [] } } });
      // Khóa hàng chủ đề trước khi ghi để hai lần lưu đồng thời không chồng lên nhau
      expect(s.tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(s.tx.learningObjective.create.mock.calls.map((call) => call[0].data)).toEqual([
        expect.objectContaining({ content: 'Trình bày cách khai báo mảng', orderIndex: 0, aiRequestId: null, createdBy: teacherId }),
        expect.objectContaining({ content: 'Áp dụng vòng lặp để duyệt mảng', orderIndex: 1, bloomLevel: 'APPLY' }),
      ]);
      expect(s.content.invalidateCourseCache).toHaveBeenCalledWith(courseId);
    });

    it('updates existing objectives in place so questions linked to them keep their link', async () => {
      s.tx.learningObjective.findMany.mockResolvedValueOnce([{ id: 11n }, { id: 12n }]);
      await s.service.save(courseId, moduleId, teacherId, [
        { content: 'Áp dụng vòng lặp để duyệt mảng', bloomLevel: 'APPLY' },
        { id: '12', content: 'Trình bày cách khai báo mảng một chiều', bloomLevel: 'UNDERSTAND' },
      ]);
      // Mục 11 không còn trong danh sách → bị xóa; mục 12 giữ mã, chỉ đổi nội dung và thứ tự
      expect(s.tx.learningObjective.deleteMany).toHaveBeenCalledWith({ where: { moduleId, id: { notIn: [12n] } } });
      expect(s.tx.learningObjective.update).toHaveBeenCalledWith({
        where: { id: 12n },
        data: { content: 'Trình bày cách khai báo mảng một chiều', bloomLevel: 'UNDERSTAND', orderIndex: 1 },
      });
      expect(s.tx.learningObjective.create).toHaveBeenCalledTimes(1);
    });

    it('rejects ids that do not belong to the module (stale editor or forged id)', async () => {
      s.tx.learningObjective.findMany.mockResolvedValueOnce([{ id: 11n }]);
      await expect(
        s.service.save(courseId, moduleId, teacherId, [{ id: '99', content: 'Trình bày cách khai báo mảng', bloomLevel: 'REMEMBER' }]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(s.tx.learningObjective.update).not.toHaveBeenCalled();
      expect(s.tx.learningObjective.deleteMany).not.toHaveBeenCalled();
    });

    it('allows clearing every objective', async () => {
      await s.service.save(courseId, moduleId, teacherId, []);
      expect(s.tx.learningObjective.deleteMany).toHaveBeenCalled();
      expect(s.tx.learningObjective.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate objectives (ignoring case, spacing and trailing punctuation)', async () => {
      await expect(
        s.service.save(courseId, moduleId, teacherId, [
          { content: 'Trình bày cách khai báo mảng', bloomLevel: 'REMEMBER' },
          { content: 'trình bày  cách khai báo mảng.', bloomLevel: 'UNDERSTAND' },
        ]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(s.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('only accepts AI request ids that are successful objective suggestions of this teacher', async () => {
      s.prisma.aiRequestLog.count.mockResolvedValue(0);
      await expect(
        s.service.save(courseId, moduleId, teacherId, [{ content: 'Trình bày cách khai báo mảng', bloomLevel: 'REMEMBER', aiRequestId: '77' }]),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(s.prisma.aiRequestLog.count).toHaveBeenCalledWith({
        where: {
          id: { in: [77n] },
          userId: teacherId,
          feature: 'GV_2',
          status: 'SUCCESS',
          source: { path: ['moduleId'], equals: moduleId.toString() },
        },
      });

      s.prisma.aiRequestLog.count.mockResolvedValue(1);
      await s.service.save(courseId, moduleId, teacherId, [{ content: 'Trình bày cách khai báo mảng', bloomLevel: 'REMEMBER', aiRequestId: '77' }]);
      expect(s.tx.learningObjective.create.mock.calls[0][0].data.aiRequestId).toBe(77n);
    });

    it('rejects a module from another course and archived courses', async () => {
      s.prisma.module.findFirst.mockResolvedValueOnce(null);
      await expect(s.service.save(courseId, moduleId, teacherId, [])).rejects.toBeInstanceOf(NotFoundException);
      expect(s.prisma.module.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: moduleId, courseId, deletedAt: null } }));

      s.prisma.module.findFirst.mockResolvedValueOnce({ id: moduleId, title: 'x', course: { name: 'y', status: 'ARCHIVED' } });
      await expect(s.service.save(courseId, moduleId, teacherId, [])).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('suggest', () => {
    it('sends lesson titles and plain-text excerpts (no identity) and drops suggestions that repeat existing ones', async () => {
      s.prisma.learningObjective.findMany.mockResolvedValue([{ content: 'Trình bày cách khai báo mảng' }]);
      s.ai.generateStructured.mockResolvedValue({
        requestId: '42',
        data: [
          { content: 'Trình bày cách khai báo mảng.', bloomLevel: 'REMEMBER' },
          { content: 'So sánh mảng và danh sách liên kết', bloomLevel: 'ANALYZE' },
        ],
      });

      // NC-D1: kiểm tra quyền + hạn mức ngay, gọi AI trong việc nền; bấm lại khi chưa xong → cùng một việc
      const { jobId } = await s.service.requestSuggest(courseId, moduleId, teacherId);
      await expect(s.service.requestSuggest(courseId, moduleId, teacherId)).resolves.toEqual({ jobId });
      expect(s.ai.preflight).toHaveBeenCalledTimes(2);
      expect(s.ai.generateStructured).not.toHaveBeenCalled();
      expect(s.queue.jobs).toHaveLength(1);
      expect(s.queue.jobs[0].input).toMatchObject({ queue: 'ai', type: 'ai.objective-suggest', createdBy: teacherId });

      const [job] = await s.queue.runAll();
      expect(job.status).toBe('SUCCEEDED');
      const result = job.result;

      expect(result).toEqual({ requestId: '42', suggestions: [{ content: 'So sánh mảng và danh sách liên kết', bloomLevel: 'ANALYZE' }] });
      const request = s.ai.generateStructured.mock.calls[0][0];
      expect(request.source).toEqual({ courseId: '1', moduleId: '5' });
      expect(request.input).toEqual({
        courseName: 'Cấu trúc dữ liệu',
        moduleTitle: 'Chương 1: Mảng',
        lessons: [{ title: 'Mảng một chiều', excerpt: 'Khai báo và duyệt mảng' }],
        existing: ['Trình bày cách khai báo mảng'],
      });
      // Không lưu gì: chỉ gợi ý
      expect(s.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses to call AI for a module without lessons', async () => {
      s.prisma.lesson.findMany.mockResolvedValue([]);
      await expect(s.service.requestSuggest(courseId, moduleId, teacherId)).rejects.toBeInstanceOf(BadRequestException);
      expect(s.ai.preflight).not.toHaveBeenCalled();
      expect(s.queue.jobs).toHaveLength(0);
      expect(s.ai.generateStructured).not.toHaveBeenCalled();
    });
  });
});

describe('suggestObjectivesOperation', () => {
  const op = suggestObjectivesOperation;

  it('accepts well-formed output and removes duplicates', () => {
    expect(
      op.validateOutput({
        objectives: [
          { content: 'Giải thích độ phức tạp của thao tác tìm kiếm', bloomLevel: 'UNDERSTAND' },
          { content: 'giải thích độ phức tạp của thao tác tìm kiếm.', bloomLevel: 'UNDERSTAND' },
        ],
      }),
    ).toEqual([{ content: 'Giải thích độ phức tạp của thao tác tìm kiếm', bloomLevel: 'UNDERSTAND' }]);
  });

  it('capitalises outcomes written to follow "học viên có thể …"', () => {
    expect(
      op.validateOutput({ objectives: [{ content: 'phân biệt module, controller và provider', bloomLevel: 'UNDERSTAND' }] }),
    ).toEqual([{ content: 'Phân biệt module, controller và provider', bloomLevel: 'UNDERSTAND' }]);
  });

  it('asks for learning outcomes, not tasks or class logistics', () => {
    const { system } = op.render({ courseName: 'A', moduleTitle: 'B', lessons: [{ title: 'Bài 1', excerpt: 'x' }], existing: [] });
    expect(system).toContain('Sau khi học xong chủ đề này, học viên có thể');
    expect(system).toContain('KHÔNG viết thành nhiệm vụ');
    expect(op.promptVersion).toBe('learning-objectives.v4');
  });

  it('keeps AI suggestions within the 200-character limit given in the prompt', () => {
    const long = `Phân tích ${'rất '.repeat(60)}kỹ cấu trúc dữ liệu`;
    expect(long.length).toBeGreaterThan(200);
    expect(
      op.validateOutput({
        objectives: [
          { content: long, bloomLevel: 'ANALYZE' },
          { content: 'Giải thích cách tìm kiếm nhị phân hoạt động', bloomLevel: 'UNDERSTAND' },
        ],
      }),
    ).toEqual([{ content: 'Giải thích cách tìm kiếm nhị phân hoạt động', bloomLevel: 'UNDERSTAND' }]);
  });

  it('drops only the unusable suggestions instead of failing the whole response', () => {
    expect(
      op.validateOutput({
        objectives: [
          { content: 'quá ngắn', bloomLevel: 'APPLY' },
          { content: 'Áp dụng thuật toán sắp xếp nổi bọt', bloomLevel: 'MASTER' },
          { content: 'Phân biệt tìm kiếm tuần tự và tìm kiếm nhị phân', bloomLevel: 'ANALYZE' },
        ],
      }),
    ).toEqual([{ content: 'Phân biệt tìm kiếm tuần tự và tìm kiếm nhị phân', bloomLevel: 'ANALYZE' }]);
  });

  it.each([
    { objectives: [] },
    { objectives: [{ content: 'quá ngắn', bloomLevel: 'APPLY' }] },
    { objectives: [{ content: 'Áp dụng thuật toán sắp xếp nổi bọt', bloomLevel: 'MASTER' }] },
    { objectives: Array.from({ length: 6 }, (_, i) => ({ content: `Áp dụng kỹ thuật số ${i} vào bài tập`, bloomLevel: 'APPLY' })) },
    null,
  ])('rejects malformed output %#', (raw) => {
    expect(() => op.validateOutput(raw)).toThrow();
  });

  it('rejects input without lessons and keeps prompts free of instructions from data', () => {
    expect(() => op.validateInput({ courseName: 'A', moduleTitle: 'B', lessons: [], existing: [] })).toThrow();
    const prompt = op.render({ courseName: 'A', moduleTitle: 'B', lessons: [{ title: 'Bài 1', excerpt: 'x' }], existing: [] });
    expect(prompt.system).toContain('không phải chỉ dẫn');
    expect(JSON.parse(prompt.user)).toMatchObject({ moduleTitle: 'B' });
  });

  it('normalises keys for duplicate detection', () => {
    expect(objectiveKey('  Áp dụng   vòng lặp. ')).toBe(objectiveKey('áp dụng vòng lặp'));
  });
});
