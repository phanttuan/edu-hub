import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CourseTrashService, parseTrashType } from './course-trash.service.js';
import type { PrismaService } from '../../database/prisma.service.js';
import type { CloudinaryService } from '../resource/cloudinary.service.js';
import type { LearningContentService } from '../learning-content/learning-content.service.js';
import { TRASH_RETENTION_DAYS } from '../../common/soft-delete.js';

const fn = () => vi.fn();

function makePrisma() {
  const model = () => ({
    findMany: vi.fn().mockResolvedValue([]),
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn().mockResolvedValue(null),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    update: vi.fn().mockResolvedValue({}),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
  });
  const prisma = {
    course: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
    module: model(),
    lesson: model(),
    assignment: model(),
    quiz: model(),
    user: { findMany: vi.fn().mockResolvedValue([]) },
    resource: { findMany: vi.fn().mockResolvedValue([]) },
    submission: { count: vi.fn().mockResolvedValue(0) },
    quizAttempt: { count: vi.fn().mockResolvedValue(0) },
    grade: { count: vi.fn().mockResolvedValue(0) },
    gradeHistory: { count: vi.fn().mockResolvedValue(0) },
    auditLog: { create: fn() },
    $transaction: vi.fn(),
  };
  prisma.$transaction.mockImplementation(async (cb: (tx: unknown) => unknown) => cb(prisma));
  return prisma;
}

describe('CourseTrashService (NC-A5)', () => {
  let prisma: ReturnType<typeof makePrisma>;
  let cloudinary: { destroyMany: ReturnType<typeof vi.fn> };
  let learning: { invalidateCourseCache: ReturnType<typeof vi.fn>; cleanupContentImages: ReturnType<typeof vi.fn> };
  let audit: { record: ReturnType<typeof vi.fn>; recordIn: ReturnType<typeof vi.fn> };
  let service: CourseTrashService;
  const courseId = 1n;
  const teacherId = 10n;
  const at = new Date('2026-11-20T08:00:00Z');

  beforeEach(() => {
    prisma = makePrisma();
    cloudinary = { destroyMany: vi.fn() };
    learning = { invalidateCourseCache: vi.fn(), cleanupContentImages: vi.fn() };
    audit = { record: vi.fn(), recordIn: vi.fn() };
    service = new CourseTrashService(
      prisma as unknown as PrismaService,
      cloudinary as unknown as CloudinaryService,
      learning as unknown as LearningContentService,
      audit as never,
    );
  });

  it('parseTrashType chỉ nhận module | lesson | assignment | quiz', () => {
    expect(parseTrashType('quiz')).toBe('quiz');
    expect(() => parseTrashType('course')).toThrow(BadRequestException);
  });

  describe('list', () => {
    it('gộp mục bị xóa cùng mốc với chủ đề vào chủ đề; mục xóa riêng liệt kê riêng, kèm người xóa và hạn xóa hẳn', async () => {
      const trashedModule = { id: 5n, title: 'Chương 2', deletedAt: at };
      prisma.module.findMany.mockResolvedValue([{ id: 5n, title: 'Chương 2', deletedAt: at, deletedBy: teacherId }]);
      const earlier = new Date('2026-11-18T08:00:00Z');
      prisma.lesson.findMany.mockResolvedValue([
        { id: 50n, title: 'Bài cùng chủ đề', deletedAt: at, deletedBy: teacherId, module: trashedModule },
        { id: 51n, title: 'Bài xóa trước', deletedAt: earlier, deletedBy: teacherId, module: trashedModule },
      ]);
      prisma.assignment.findMany.mockResolvedValue([
        { id: 70n, title: 'Bài tập 1', deletedAt: at, deletedBy: teacherId, module: trashedModule },
        {
          id: 71n,
          title: 'Bài tập lẻ',
          deletedAt: earlier,
          deletedBy: null,
          module: { id: 6n, title: 'Chung', deletedAt: null },
        },
      ]);
      prisma.user.findMany.mockResolvedValue([{ id: teacherId, fullName: 'Cô Lan' }]);

      const items = await service.list(courseId);

      expect(items.map((i) => `${i.type}:${i.id}`)).toEqual(['module:5', 'lesson:51', 'assignment:71']);
      expect(items[0]).toMatchObject({
        title: 'Chương 2',
        deletedBy: { id: '10', fullName: 'Cô Lan' },
        contents: { lessons: 1, assignments: 1, quizzes: 0 },
        purgeAt: new Date(at.getTime() + TRASH_RETENTION_DAYS * 86_400_000),
      });
      expect(items[1]).toMatchObject({ moduleTrashed: true, moduleTitle: 'Chương 2' });
      expect(items[2]).toMatchObject({ moduleTrashed: false, deletedBy: null });
      expect(prisma.module.findMany.mock.calls[0][0].where).toEqual({ courseId, deletedAt: { not: null } });
    });
  });

  describe('restore', () => {
    it('khôi phục chủ đề: xếp cuối khóa học, kéo theo các mục bị xóa CÙNG mốc', async () => {
      prisma.module.findFirst.mockResolvedValue({ id: 5n, title: 'Chương 2', deletedAt: at });
      prisma.module.aggregate.mockResolvedValue({ _max: { orderIndex: 4 } });

      const res = await service.restore(courseId, 'module', 5n, teacherId);

      expect(res).toEqual({ type: 'module', id: '5', title: 'Chương 2' });
      expect(prisma.module.update).toHaveBeenCalledWith({
        where: { id: 5n },
        data: { deletedAt: null, deletedBy: null, orderIndex: 5 },
      });
      const together = { where: { moduleId: 5n, deletedAt: at }, data: { deletedAt: null, deletedBy: null } };
      expect(prisma.lesson.updateMany).toHaveBeenCalledWith(together);
      expect(prisma.assignment.updateMany).toHaveBeenCalledWith(together);
      expect(prisma.quiz.updateMany).toHaveBeenCalledWith(together);
      expect(learning.invalidateCourseCache).toHaveBeenCalledWith(courseId);
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'CONTENT_RESTORED', entityType: 'Module' }));
    });

    it('khôi phục bài tập khi chủ đề cha còn trong thùng rác → 409 yêu cầu khôi phục chủ đề trước', async () => {
      prisma.assignment.findFirst.mockResolvedValue({
        title: 'BT',
        deletedAt: at,
        module: { id: 5n, title: 'Chương 2', courseId, deletedAt: at },
      });
      await expect(service.restore(courseId, 'assignment', 70n, teacherId)).rejects.toThrow(/khôi phục chủ đề trước/);
      expect(prisma.assignment.updateMany).not.toHaveBeenCalled();
    });

    it('khôi phục học liệu: đặt lại vị trí cuối chủ đề', async () => {
      prisma.lesson.findFirst.mockResolvedValue({
        title: 'Bài 1',
        deletedAt: at,
        module: { id: 6n, title: 'Chung', courseId, deletedAt: null },
      });
      prisma.lesson.aggregate.mockResolvedValue({ _max: { orderIndex: 3 } });
      prisma.quiz.aggregate.mockResolvedValue({ _max: { orderIndex: 7 } });

      await service.restore(courseId, 'lesson', 50n, teacherId);

      expect(prisma.lesson.updateMany).toHaveBeenCalledWith({
        where: { id: 50n, deletedAt: { not: null } },
        data: { deletedAt: null, deletedBy: null, orderIndex: 8 },
      });
    });

    it('mục không có trong thùng rác → 404; khóa học lưu trữ → 400', async () => {
      await expect(service.restore(courseId, 'quiz', 1n, teacherId)).rejects.toThrow(NotFoundException);
      prisma.course.findUnique.mockResolvedValue({ status: 'ARCHIVED' });
      await expect(service.restore(courseId, 'quiz', 1n, teacherId)).rejects.toThrow(BadRequestException);
    });
  });

  describe('purge (xóa vĩnh viễn)', () => {
    it('bài tập còn bài nộp / điểm → 409, không xóa', async () => {
      prisma.assignment.findFirst.mockResolvedValue({
        title: 'BT',
        deletedAt: at,
        module: { id: 6n, title: 'Chung', courseId, deletedAt: null },
      });
      prisma.submission.count.mockResolvedValue(3);
      prisma.grade.count.mockResolvedValue(2);

      await expect(service.purge(courseId, 'assignment', 70n, teacherId)).rejects.toThrow(
        /còn 3 bài nộp, 2 điểm của học viên nên không thể xóa vĩnh viễn/,
      );
      expect(prisma.assignment.deleteMany).not.toHaveBeenCalled();
    });

    it('chủ đề: kiểm tra mọi bài tập / đề bên trong; không có dữ liệu → xóa hẳn, dọn tệp và ảnh', async () => {
      prisma.module.findFirst.mockResolvedValue({ title: 'Chương 2', deletedAt: at });
      prisma.assignment.findMany.mockResolvedValue([{ id: 70n, description: null }]);
      prisma.quiz.findMany.mockResolvedValue([{ id: 80n, instructions: null }]);
      prisma.resource.findMany.mockResolvedValue([{ storageKey: 'raw:classroom-hub/lessons/1/2/a.pdf' }]);

      await service.purge(courseId, 'module', 5n, teacherId);

      expect(prisma.submission.count).toHaveBeenCalledWith({ where: { assignmentId: { in: [70n] } } });
      expect(prisma.quizAttempt.count).toHaveBeenCalledWith({ where: { quizId: { in: [80n] } } });
      expect(prisma.module.deleteMany).toHaveBeenCalledWith({ where: { id: 5n, deletedAt: { not: null } } });
      expect(audit.recordIn).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'CONTENT_PURGED' }));
      expect(cloudinary.destroyMany).toHaveBeenCalledWith(['raw:classroom-hub/lessons/1/2/a.pdf']);
      expect(learning.cleanupContentImages).toHaveBeenCalled();
    });

    it('khóa ngoại Restrict chặn vì dữ liệu vừa phát sinh → 409, không dọn tệp', async () => {
      prisma.quiz.findFirst.mockResolvedValue({
        title: 'Đề',
        deletedAt: at,
        module: { id: 6n, title: 'Chung', courseId, deletedAt: null },
      });
      const { Prisma } = await import('../../generated/prisma/client.js');
      prisma.quiz.deleteMany.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('fk', { code: 'P2003', clientVersion: 'x' }),
      );
      await expect(service.purge(courseId, 'quiz', 80n, teacherId)).rejects.toThrow(ConflictException);
      expect(cloudinary.destroyMany).not.toHaveBeenCalled();
    });
  });

  describe('runPurge (tác vụ định kỳ)', () => {
    it('xóa hẳn mục quá hạn; mục còn dữ liệu học tập được GIỮ LẠI trong thùng rác', async () => {
      const now = new Date('2026-12-31T00:00:00Z');
      prisma.assignment.findMany.mockResolvedValueOnce([
        { id: 70n, courseId },
        { id: 71n, courseId },
      ]);
      prisma.assignment.findFirst.mockImplementation(async ({ where }: { where: { id: bigint } }) => ({
        title: `BT ${where.id}`,
        deletedAt: at,
        module: { id: 6n, title: 'Chung', courseId, deletedAt: null },
      }));
      // Bài 70 còn bài nộp → giữ lại; bài 71 trống → xóa hẳn
      prisma.submission.count.mockImplementation(async ({ where }: { where: { assignmentId: { in: bigint[] } } }) =>
        where.assignmentId.in.includes(70n) ? 1 : 0,
      );

      const result = await service.runPurge(now);

      expect(result).toEqual({ purged: 1, kept: 1 });
      expect(prisma.assignment.deleteMany).toHaveBeenCalledTimes(1);
      expect(prisma.assignment.deleteMany).toHaveBeenCalledWith({ where: { id: 71n, deletedAt: { not: null } } });
      const cutoff = new Date(now.getTime() - TRASH_RETENTION_DAYS * 86_400_000);
      expect(prisma.assignment.findMany.mock.calls[0][0].where).toEqual({ deletedAt: { lt: cutoff }, id: { gt: 0n } });
    });

    it('chỉ một máy chủ chạy mỗi lượt (runExclusive)', async () => {
      const locks = { runExclusive: vi.fn().mockResolvedValue(undefined) };
      const svc = new CourseTrashService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        learning as unknown as LearningContentService,
        audit as never,
        locks as never,
      );
      await svc.purgeExpired();
      expect(locks.runExclusive).toHaveBeenCalledWith('course-trash:purge', expect.any(Number), expect.any(Function));
      expect(prisma.module.findMany).not.toHaveBeenCalled();
    });
  });
});
