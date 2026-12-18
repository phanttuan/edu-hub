import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { LearningContentService } from './learning-content.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';
import type { NotificationService } from '../notification/notification.service.js';
import { UserRole, LessonStatus, LessonType, EnrollmentStatus, CourseStatus } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { extractContentImageIds } from './utils/content-images.js';

describe('LearningContentService', () => {
  let service: LearningContentService;
  let prisma: {
    course: { findUnique: ReturnType<typeof vi.fn> };
    enrollment: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    module: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    lesson: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
    assignment: {
      findFirst: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
      groupBy: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    announcement: { findMany: ReturnType<typeof vi.fn> };
    quiz: {
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
      groupBy: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    grade: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
    gradeHistory: { count: ReturnType<typeof vi.fn> };
    questionBank: { findMany: ReturnType<typeof vi.fn> };
    questionChoice: { findMany: ReturnType<typeof vi.fn> };
    lessonProgress: {
      count: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
    resource: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
    submission: { count: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    quizAttempt: { count: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };

  let cloudinary: { destroyMany: ReturnType<typeof vi.fn>; destroyContentImages: ReturnType<typeof vi.fn> };

  const teacherId = 10n;
  const studentId = 20n;
  const courseId = 1n;

  beforeEach(() => {
    prisma = {
      course: { findUnique: vi.fn() },
      enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
      module: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        delete: vi.fn(),
        count: vi.fn(),
      },
      lesson: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        delete: vi.fn(),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
        create: vi.fn(),
      },
      assignment: {
        findFirst: vi.fn(),
        count: vi.fn().mockResolvedValue(0),
        findMany: vi.fn().mockResolvedValue([]),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
        groupBy: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      announcement: { findMany: vi.fn().mockResolvedValue([]) },
      // Các nơi khác có thể còn dùng ảnh nội dung (kiểm tra trước khi xóa ảnh trên Cloudinary)
      quiz: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
        groupBy: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      grade: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      gradeHistory: { count: vi.fn().mockResolvedValue(0) },
      questionBank: { findMany: vi.fn().mockResolvedValue([]) },
      questionChoice: { findMany: vi.fn().mockResolvedValue([]) },
      lessonProgress: {
        count: vi.fn().mockResolvedValue(0),
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
      },
      resource: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(1) },
      submission: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
      quizAttempt: { count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    };
    // Giao dịch dạng callback chạy trên chính mock prisma
    prisma.$transaction.mockImplementation(async (fn: unknown) =>
      typeof fn === 'function' ? (fn as (tx: unknown) => unknown)(prisma) : Promise.all(fn as unknown[]),
    );
    cloudinary = { destroyMany: vi.fn(), destroyContentImages: vi.fn() };
    service = new LearningContentService(
      prisma as unknown as PrismaService,
      cloudinary as unknown as CloudinaryService,
    );
  });

  describe('getMyCourseProgress', () => {
    const course = (id: bigint, modules: number) => ({
      id,
      courseCode: `C${id}`,
      name: `Khóa học ${id}`,
      _count: { modules },
    });
    const ofCourse = (id: bigint) => ({ module: { courseId: id } });

    it('tính tiến độ từng khóa học với số truy vấn cố định (không N+1)', async () => {
      prisma.enrollment.findMany.mockResolvedValue([{ course: course(1n, 3) }, { course: course(2n, 1) }]);
      // Lớp 1: 4 bài tính tiến độ, hoàn thành 3 — Lớp 2: 2 bài, chưa hoàn thành
      prisma.lesson.findMany.mockResolvedValue([
        ofCourse(1n),
        ofCourse(1n),
        ofCourse(1n),
        ofCourse(1n),
        ofCourse(2n),
        ofCourse(2n),
      ]);
      prisma.lessonProgress.findMany.mockResolvedValue([
        { lesson: ofCourse(1n) },
        { lesson: ofCourse(1n) },
        { lesson: ofCourse(1n) },
      ]);

      const result = await service.getMyCourseProgress(studentId);

      expect(result).toEqual([
        expect.objectContaining({ id: 1n, moduleCount: 3, totalLessons: 4, completedLessons: 3, progressPercent: 75 }),
        expect.objectContaining({ id: 2n, moduleCount: 1, totalLessons: 2, completedLessons: 0, progressPercent: 0 }),
      ]);
      expect(result[0]).not.toHaveProperty('_count');
      // Học viên không nhận mã khóa học (CS-22)
      expect(prisma.enrollment.findMany.mock.calls[0][0].select.course.select).not.toHaveProperty('courseCode');
      // Chỉ lớp đang học (ACTIVE) và chỉ bài đã công bố, không phải LABEL
      expect(prisma.enrollment.findMany.mock.calls[0][0].where).toEqual({ studentId, status: EnrollmentStatus.ACTIVE });
      expect(prisma.lesson.findMany.mock.calls[0][0].where).toMatchObject({
        status: LessonStatus.PUBLISHED,
        type: { not: LessonType.LABEL },
        deletedAt: null,
        module: { courseId: { in: [1n, 2n] }, deletedAt: null },
      });
      // NC-A5: số chủ đề không tính chủ đề trong thùng rác
      expect(prisma.enrollment.findMany.mock.calls[0][0].select.course.select._count).toEqual({
        select: { modules: { where: { hiddenFromCourse: false, deletedAt: null } } },
      });
    });

    it('trả về mảng rỗng và không truy vấn thêm khi chưa vào khóa học nào', async () => {
      prisma.enrollment.findMany.mockResolvedValue([]);

      await expect(service.getMyCourseProgress(studentId)).resolves.toEqual([]);
      expect(prisma.lesson.findMany).not.toHaveBeenCalled();
      expect(prisma.lessonProgress.findMany).not.toHaveBeenCalled();
    });
  });

  describe('tiến độ tính cả bài tập đã nộp và đề đã làm (CS-26)', () => {
    it('2 bài học (1 xong) + 2 bài tập (1 đã nộp) + 1 đề (đã làm) → 3/5 = 60%', async () => {
      prisma.enrollment.findMany.mockResolvedValue([{ course: { id: 1n, name: 'K', _count: { modules: 1 } } }]);
      prisma.lesson.findMany.mockResolvedValue([{ module: { courseId: 1n } }, { module: { courseId: 1n } }]);
      prisma.lessonProgress.findMany.mockResolvedValue([{ lesson: { module: { courseId: 1n } } }]);
      // NC-A2: tổng bài tập / đề đếm bằng groupBy
      prisma.assignment.groupBy.mockResolvedValue([{ courseId: 1n, _count: { _all: 2 } }]);
      prisma.submission.findMany.mockResolvedValue([{ assignment: { courseId: 1n } }]);
      prisma.quiz.groupBy.mockResolvedValue([{ courseId: 1n, _count: { _all: 1 } }]);
      prisma.quizAttempt.findMany.mockResolvedValue([{ quiz: { courseId: 1n } }]);

      const [row] = await service.getMyCourseProgress(studentId);

      expect(row).toMatchObject({ totalItems: 5, completedItems: 3, progressPercent: 60, totalLessons: 2, completedLessons: 1 });
      // Chỉ lượt đã nộp mới tính "đã làm", mỗi đề tính một lần
      expect(prisma.quizAttempt.findMany.mock.calls[0][0]).toMatchObject({
        where: { studentId, status: { in: ['SUBMITTED', 'GRADED'] } },
        distinct: ['quizId'],
      });
      // Bài tập / đề trong thùng rác không tính vào tiến độ
      expect(prisma.assignment.groupBy.mock.calls[0][0]).toMatchObject({
        by: ['courseId'],
        where: { deletedAt: null, module: { deletedAt: null } },
      });
    });
  });

  describe('getCourseContent', () => {
    const courseWithModules = {
      id: courseId,
      ownerId: teacherId,
      courseCode: 'WEB301',
      name: 'Lập trình Web',
      modules: [
        {
          id: 100n,
          courseId,
          title: 'Chương 1',
          orderIndex: 1,
          lessons: [
            { id: 1000n, title: 'Bài 1', type: LessonType.PAGE, content: '<p>dài</p>' },
            { id: 1001n, title: 'Bài 2', type: LessonType.PAGE, content: '<p>dài</p>' },
          ],
        },
      ],
    };

    it('trả về nội dung kèm tiến độ cho học viên đã ghi danh', async () => {
      prisma.course.findUnique
        .mockResolvedValueOnce({ ownerId: teacherId })
        .mockResolvedValueOnce(courseWithModules);
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });
      // Lần gọi 1: bài đã hoàn thành của học viên; lần 2: đếm tiến độ theo khóa
      prisma.lessonProgress.findMany
        .mockResolvedValueOnce([{ lessonId: 1000n, completedAt: new Date() }])
        .mockResolvedValueOnce([{ lesson: { module: { courseId } } }]);
      prisma.lesson.findMany.mockResolvedValue([{ module: { courseId } }, { module: { courseId } }]);

      const result = await service.getCourseContent(studentId, UserRole.STUDENT, courseId);

      expect(prisma.enrollment.findUnique).toHaveBeenCalledWith({
        where: { uk_enrollments_course_student: { courseId, studentId } },
      });
      expect(result.totalLessons).toBe(2);
      expect(result.completedLessons).toBe(1);
      expect(result.progressPercent).toBe(50);
      expect(result.modules[0].lessons[0].isCompleted).toBe(true);
      expect(result.modules[0].lessons[1].isCompleted).toBe(false);
      // CS-29: cây không chứa HTML của trang; CS-22: học viên không thấy mã khóa học
      expect(result.modules[0].lessons[0].content).toBe('');
      expect(result).not.toHaveProperty('courseCode');
    });

    it('cây nội dung đệm dùng chung cho mọi học viên, không theo từng người (CS-29)', () => {
      expect(LearningContentService.courseContentCacheSubKey(UserRole.STUDENT)).toBe('content:STUDENT');
      expect(LearningContentService.courseContentCacheSubKey(UserRole.TEACHER)).toBe('content:STAFF');
    });

    it('NC-A4: đệm theo phiên bản của khóa học; ghi nội dung thì tăng phiên bản thay vì quét khóa', async () => {
      const cache = {
        wrapVersioned: vi.fn(async (_ns: string, _sub: string, _ttl: number, loader: () => Promise<unknown>) => loader()),
        bumpVersion: vi.fn().mockResolvedValue(1),
        delByPrefix: vi.fn(),
      };
      const svc = new LearningContentService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        undefined,
        cache as never,
      );
      prisma.course.findUnique.mockResolvedValueOnce({ ownerId: teacherId }).mockResolvedValueOnce(courseWithModules);
      await svc.getCourseContent(teacherId, UserRole.TEACHER, courseId);
      expect(cache.wrapVersioned).toHaveBeenCalledWith('course:1', 'content:STAFF', 60_000, expect.any(Function));

      await svc.invalidateCourseCache(courseId);
      expect(cache.bumpVersion).toHaveBeenCalledWith('course:1');
      expect(cache.delByPrefix).not.toHaveBeenCalled();
    });

    it('không tính Văn bản và phương tiện (LABEL) vào tiến độ', async () => {
      prisma.course.findUnique.mockResolvedValueOnce({ ownerId: teacherId }).mockResolvedValueOnce(courseWithModules);
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });

      await service.getCourseContent(studentId, UserRole.STUDENT, courseId);

      expect(prisma.lesson.findMany.mock.calls[0][0].where).toMatchObject({
        status: LessonStatus.PUBLISHED,
        type: { not: LessonType.LABEL },
      });
    });

    it('chỉ lấy bài học PUBLISHED khi là học viên', async () => {
      prisma.course.findUnique
        .mockResolvedValueOnce({ ownerId: teacherId })
        .mockResolvedValueOnce(courseWithModules);
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });

      await service.getCourseContent(studentId, UserRole.STUDENT, courseId);

      const query = prisma.course.findUnique.mock.calls[1][0];
      expect(query.select.modules.where).toEqual({ hiddenFromCourse: false, deletedAt: null });
      expect(query.select.modules.include.lessons.where).toEqual({ status: LessonStatus.PUBLISHED, deletedAt: null });
    });

    it('NC-A5: giáo viên cũng không thấy chủ đề / học liệu trong thùng rác', async () => {
      prisma.course.findUnique.mockResolvedValueOnce({ ownerId: teacherId }).mockResolvedValueOnce(courseWithModules);

      await service.getCourseContent(teacherId, UserRole.TEACHER, courseId);

      const query = prisma.course.findUnique.mock.calls[1][0];
      expect(query.select.modules.where).toEqual({ deletedAt: null });
      expect(query.select.modules.include.lessons.where).toEqual({ deletedAt: null });
    });

    it('chặn học viên đã bị xóa khỏi khóa học', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.REMOVED });

      await expect(
        service.getCourseContent(studentId, UserRole.STUDENT, courseId),
      ).rejects.toThrow(ForbiddenException);
    });

    it('chặn giáo viên không sở hữu khóa học', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: 999n });

      await expect(
        service.getCourseContent(teacherId, UserRole.TEACHER, courseId),
      ).rejects.toThrow(ForbiddenException);
    });

    it('báo 404 khi khóa học không tồn tại', async () => {
      prisma.course.findUnique.mockResolvedValue(null);

      await expect(
        service.getCourseContent(teacherId, UserRole.TEACHER, courseId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('createModule', () => {
    it('tạo topic trực tiếp dưới khóa học với orderIndex kế tiếp', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.module.findFirst.mockResolvedValue({ orderIndex: 3 });
      prisma.module.create.mockResolvedValue({ id: 5n });

      await service.createModule(teacherId, UserRole.TEACHER, courseId, { title: '  Chương 4 ' });

      expect(prisma.module.create).toHaveBeenCalledWith({
        data: { courseId, title: 'Chương 4', orderIndex: 4 },
        include: { lessons: true },
      });
    });
  });

  describe('quy tắc ghi theo trạng thái khóa học (CS-21)', () => {
    it('khóa đã kết thúc (CLOSED): không tạo chủ đề / bài học mới', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId, status: CourseStatus.CLOSED });
      prisma.module.findUnique.mockResolvedValue({ courseId });

      await expect(service.createModule(teacherId, UserRole.TEACHER, courseId, { title: 'Mới' })).rejects.toThrow(/đã kết thúc/);
      await expect(
        service.createLesson(teacherId, UserRole.TEACHER, 100n, { type: LessonType.PAGE, title: 'A', content: '<p>x</p>' }),
      ).rejects.toThrow(/đã kết thúc/);
      expect(prisma.module.create).not.toHaveBeenCalled();
      expect(prisma.lesson.create).not.toHaveBeenCalled();
    });

    it('khóa đã kết thúc (CLOSED): vẫn sửa được bài học sẵn có', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId, status: CourseStatus.CLOSED });
      const lesson = {
        id: 1000n, moduleId: 100n, type: LessonType.PAGE, title: 'A', status: LessonStatus.DRAFT,
        content: '<p>x</p>', description: null, externalUrl: null, settings: null, module: { courseId },
      };
      prisma.lesson.findUnique.mockResolvedValue(lesson);
      prisma.lesson.update.mockResolvedValue(lesson);

      await expect(service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { title: 'B' })).resolves.toBeDefined();
    });
  });

  describe('bài Tệp / Thư mục phải có tệp mới công bố (CS-23)', () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId, status: CourseStatus.ACTIVE });
      prisma.module.findUnique.mockResolvedValue({ courseId });
    });

    it('không tạo bài FILE ở trạng thái công bố (lúc tạo chưa có tệp)', async () => {
      await expect(
        service.createLesson(teacherId, UserRole.TEACHER, 100n, { type: LessonType.FILE, title: 'Tệp', status: LessonStatus.PUBLISHED }),
      ).rejects.toThrow(/ít nhất một tệp/);
    });

    it('không công bố bài FOLDER chưa có tệp nào', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n, moduleId: 100n, type: LessonType.FOLDER, title: 'TM', status: LessonStatus.DRAFT,
        content: '', description: null, externalUrl: null, settings: null, module: { courseId },
      });
      prisma.resource.count.mockResolvedValue(0);

      await expect(
        service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { status: LessonStatus.PUBLISHED }),
      ).rejects.toThrow(/chưa có tệp/);
      expect(prisma.lesson.update).not.toHaveBeenCalled();
    });

    it('bài mới xếp sau mục cuối của cả bài học, bài tập và đề kiểm tra (CS-25)', async () => {
      prisma.lesson.aggregate.mockResolvedValue({ _max: { orderIndex: 2 } });
      prisma.assignment.aggregate.mockResolvedValue({ _max: { orderIndex: 4 } });
      prisma.quiz.aggregate.mockResolvedValue({ _max: { orderIndex: 7 } });
      prisma.lesson.create.mockResolvedValue({ id: 1n, status: LessonStatus.DRAFT });

      await service.createLesson(teacherId, UserRole.TEACHER, 100n, { type: LessonType.PAGE, title: 'A', content: '<p>x</p>' });

      expect(prisma.lesson.create.mock.calls[0][0].data.orderIndex).toBe(8);
    });
  });

  describe('topic mặc định "Chung"', () => {
    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
    });

    it('không cho xóa topic mặc định', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId, isDefault: true });

      await expect(service.deleteModule(teacherId, UserRole.TEACHER, 100n)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.module.delete).not.toHaveBeenCalled();
    });

    it('không cho đổi tên topic mặc định', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId, isDefault: true });

      await expect(
        service.updateModule(teacherId, UserRole.TEACHER, 100n, { title: 'Tên khác' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.module.update).not.toHaveBeenCalled();
    });

    it('NC-A5: xóa topic thường = chuyển cả topic và mục bên trong vào thùng rác với CÙNG một mốc', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId, isDefault: false, title: 'Chương 2' });
      prisma.lesson.updateMany.mockResolvedValue({ count: 2 });
      prisma.assignment.findMany.mockResolvedValue([{ id: 7n }]);

      const res = await service.deleteModule(teacherId, UserRole.TEACHER, 101n);

      expect(res.message).toMatch(/thùng rác/);
      expect(prisma.module.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 101n, deletedAt: null } }),
      );
      const moduleCall = prisma.module.updateMany.mock.calls[0][0];
      expect(moduleCall).toEqual({
        where: { id: 101n, deletedAt: null },
        data: { deletedAt: expect.any(Date), deletedBy: teacherId, orderIndex: -101 },
      });
      const at = moduleCall.data.deletedAt;
      const children = { moduleId: 101n, deletedAt: null };
      // Học liệu giữ nguyên orderIndex; bài tập / đề cũng vào thùng rác cùng mốc
      expect(prisma.lesson.updateMany).toHaveBeenCalledWith({ where: children, data: { deletedAt: at, deletedBy: teacherId } });
      expect(prisma.assignment.updateMany).toHaveBeenCalledWith({ where: children, data: { deletedAt: at, deletedBy: teacherId } });
      expect(prisma.quiz.updateMany).toHaveBeenCalledWith({ where: children, data: { deletedAt: at, deletedBy: teacherId } });
      // Không xóa cứng, không xóa tệp trên kho lưu trữ, không chặn vì bài nộp / lượt làm (dữ liệu được giữ)
      expect(prisma.module.delete).not.toHaveBeenCalled();
      expect(cloudinary.destroyMany).not.toHaveBeenCalled();
      expect(prisma.submission.count).not.toHaveBeenCalled();
    });

    it('NC-A5: topic đã ở thùng rác (hoặc bị xóa song song) → 404', async () => {
      prisma.module.findUnique.mockResolvedValue(null);
      await expect(service.deleteModule(teacherId, UserRole.TEACHER, 101n)).rejects.toThrow(NotFoundException);

      prisma.module.findUnique.mockResolvedValue({ courseId, isDefault: false, title: 'x' });
      prisma.module.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.deleteModule(teacherId, UserRole.TEACHER, 101n)).rejects.toThrow(NotFoundException);
      expect(prisma.lesson.updateMany).not.toHaveBeenCalled();
    });

    it('reorder luôn giữ topic mặc định ở vị trí đầu', async () => {
      prisma.module.findFirst.mockResolvedValue({ id: 100n });
      prisma.module.count.mockResolvedValue(3);
      // Gom tham số của từng câu UPDATE raw (chuyển tạm sang âm → gán vị trí mới bằng CASE)
      const statements: Prisma.Sql[] = [];
      prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) =>
        fn({
          $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
            statements.push(Prisma.sql(strings, ...values));
            return 0;
          }),
        }),
      );

      await service.reorderModules(teacherId, UserRole.TEACHER, courseId, ['102', '100', '101']);

      expect(statements).toHaveLength(2);
      // Dời tạm lên vùng rất lớn (không sang số âm — vùng của mục trong thùng rác)
      expect(statements[0].sql).toContain('order_index = order_index + ');
      expect(statements[0].values[0]).toBe(1_000_000_000);
      expect(statements[1].sql).toContain('UPDATE modules SET order_index = CASE id');
      // Cặp (id, vị trí) theo thứ tự mới: topic mặc định 100 lên đầu
      expect(statements[1].values.slice(0, 6)).toEqual([100n, 1, 102n, 2, 101n, 3]);
    });
  });

  describe('dọn ảnh trong nội dung trên Cloudinary', () => {
    const img = (name: string) =>
      `<img src="https://res.cloudinary.com/demo/image/upload/v1/classroom-hub/content-images/1/${name}.png">`;

    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
    });

    // Xóa hẳn (thùng rác) gọi cleanupContentImages với ảnh của mục bị xóa
    const cleanup = (html: string) => service.cleanupContentImages(courseId, extractContentImageIds(html));

    it('NC-A5: xóa bài = chuyển vào thùng rác, giữ tệp và ảnh (còn khôi phục được), giải phóng vị trí', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        title: 'Bài 1',
        type: LessonType.PAGE,
        status: LessonStatus.PUBLISHED,
        moduleId: 100n,
        content: img('a'),
        description: null,
        module: { courseId },
      });
      prisma.lessonProgress.count.mockResolvedValue(5);

      const res = await service.deleteLesson(teacherId, UserRole.TEACHER, 1000n);

      expect(res.message).toMatch(/thùng rác/);
      expect(prisma.lesson.updateMany).toHaveBeenCalledWith({
        where: { id: 1000n, deletedAt: null },
        data: { deletedAt: expect.any(Date), deletedBy: teacherId, orderIndex: -1000 },
      });
      expect(prisma.lesson.delete).not.toHaveBeenCalled();
      expect(cloudinary.destroyMany).not.toHaveBeenCalled();
      expect(cloudinary.destroyContentImages).not.toHaveBeenCalled();
    });

    it('NC-A5: học liệu trong thùng rác coi như không tồn tại (xem, sửa, đánh dấu hoàn thành → 404)', async () => {
      prisma.lesson.findUnique.mockResolvedValue(null);
      await expect(service.getLessonDetail(teacherId, UserRole.TEACHER, 1000n)).rejects.toThrow(NotFoundException);
      await expect(service.toggleLessonProgress(studentId, 1000n)).rejects.toThrow(NotFoundException);
      await expect(service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { title: 'x' })).rejects.toThrow(NotFoundException);
      for (const call of prisma.lesson.findUnique.mock.calls) {
        expect(call[0].where).toEqual({ id: 1000n, deletedAt: null });
      }
    });

    it('dọn ảnh: chỉ xóa ảnh không còn bài nào khác dùng', async () => {
      // Ảnh "b" đã được dán sang một bài khác → vẫn còn 1 bài dùng (một truy vấn findMany cho mọi ảnh)
      prisma.lesson.findMany.mockResolvedValue([{ content: '<p>khác</p>' + img('b'), description: null }]);

      await cleanup(img('a') + img('b'));

      expect(prisma.lesson.findMany).toHaveBeenCalledTimes(1);
      // Không lọc mục trong thùng rác: mục đó còn khôi phục được nên ảnh của nó phải được giữ
      expect(prisma.lesson.findMany.mock.calls[0][0].where).not.toHaveProperty('deletedAt');
      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith(['classroom-hub/content-images/1/a']);
    });

    it('dọn ảnh: giữ ảnh còn được thông báo sử dụng', async () => {
      prisma.announcement.findMany.mockResolvedValue([{ content: img('shared') }]);

      await cleanup(img('shared'));

      expect(prisma.announcement.findMany).toHaveBeenCalledWith({
        where: { OR: [{ content: { contains: 'classroom-hub/content-images/1/shared' } }] },
        select: { content: true },
      });
      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith([]);
    });

    it('sửa bài: chỉ dọn ảnh bị gỡ khỏi nội dung, giữ ảnh còn dùng', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        type: LessonType.PAGE,
        title: 'Bài 1',
        status: LessonStatus.PUBLISHED,
        content: img('giu') + img('bo'),
        description: null,
        externalUrl: null,
        settings: null,
        module: { courseId },
      });
      prisma.lesson.update.mockImplementation(async ({ data }: { data: { content: string } }) => ({
        id: 1000n,
        content: data.content,
        description: null,
      }));
      await service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { content: '<p>x</p>' + img('giu') });

      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith(['classroom-hub/content-images/1/bo']);
    });

    it('dọn ảnh: giữ ảnh còn dùng trong mô tả bài tập / hướng dẫn đề / nhận xét điểm', async () => {
      prisma.assignment.findMany.mockResolvedValue([{ description: img('bt') }]);
      prisma.quiz.findMany.mockResolvedValue([{ instructions: img('de') }]);
      prisma.grade.findMany.mockResolvedValue([{ feedback: img('diem') }]);

      await cleanup(img('bt') + img('de') + img('diem') + img('tu-do'));

      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith(['classroom-hub/content-images/1/tu-do']);
    });

    it('không bao giờ xóa ảnh thuộc thư mục của khóa học khác (URL dán từ khóa học khác)', async () => {
      const foreign =
        '<img src="https://res.cloudinary.com/demo/image/upload/v1/classroom-hub/content-images/999/cua-nguoi-khac.png">';
      await cleanup(foreign);

      expect(cloudinary.destroyContentImages).not.toHaveBeenCalled();
    });

    it('NC-A8: ảnh tải thẳng (thư mục u<ownerId>/) chỉ được dọn khi là của chủ khóa học', async () => {
      const mine = '<img src="https://res.cloudinary.com/demo/image/upload/v1/classroom-hub/content-images/u10/anh.png">';
      const other = '<img src="https://res.cloudinary.com/demo/image/upload/v1/classroom-hub/content-images/u77/anh.png">';
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });

      await cleanup(mine + other);

      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith(['classroom-hub/content-images/u10/anh']);
    });

    it('dọn ảnh mồ côi định kỳ: xử lý cả thư mục khóa học và thư mục người tải, chạy trong khóa phân tán', async () => {
      const locks = { runExclusive: vi.fn(async (_k: string, _t: number, run: () => Promise<unknown>) => run()) };
      Object.assign(cloudinary, {
        listContentImages: vi.fn().mockResolvedValue([
          'classroom-hub/content-images/1/a',
          'classroom-hub/content-images/u10/b',
          'classroom-hub/content-images/la/c',
        ]),
      });
      const svc = new LearningContentService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        undefined, undefined, undefined, undefined, locks as never,
      );
      await svc.cleanupOrphanContentImages();
      expect(locks.runExclusive).toHaveBeenCalledWith('content-images:orphan-cleanup', expect.any(Number), expect.any(Function));
      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith([
        'classroom-hub/content-images/1/a',
        'classroom-hub/content-images/u10/b',
      ]);
    });
  });

  describe('chuyển bài học sang topic khác', () => {
    const existingLesson = {
      id: 1000n,
      moduleId: 100n,
      type: LessonType.PAGE,
      title: 'Bài 1',
      status: LessonStatus.PUBLISHED,
      content: '<p>x</p>',
      description: null,
      externalUrl: null,
      settings: null,
      module: { courseId },
    };

    beforeEach(() => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.lesson.findUnique.mockResolvedValue(existingLesson);
      prisma.lesson.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        ...existingLesson,
        ...data,
      }));
    });

    it('xếp bài vào cuối topic đích (sau cả bài học lẫn bài tập)', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId });
      prisma.lesson.aggregate.mockResolvedValue({ _max: { orderIndex: 2 } });
      prisma.assignment.aggregate.mockResolvedValue({ _max: { orderIndex: 5 } });

      await service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { moduleId: '200' });

      expect(prisma.lesson.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ module: { connect: { id: 200n } }, orderIndex: 6 }),
        }),
      );
    });

    it('từ chối topic đích thuộc khóa học khác', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId: 99n });

      await expect(
        service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { moduleId: '200' }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.lesson.update).not.toHaveBeenCalled();
    });
  });

  describe('thông báo bài học mới (LESSON_NEW)', () => {
    const draftLesson = {
      id: 1000n,
      moduleId: 100n,
      type: LessonType.PAGE,
      title: 'Bài 1',
      status: LessonStatus.DRAFT,
      content: '<p>x</p>',
      description: null,
      externalUrl: null,
      settings: null,
      module: { courseId },
    };
    let notifications: { notifyCourseStudents: ReturnType<typeof vi.fn> };

    beforeEach(() => {
      notifications = { notifyCourseStudents: vi.fn().mockResolvedValue(1) };
      service = new LearningContentService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        notifications as unknown as NotificationService,
      );
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.module.findUnique.mockResolvedValue({ title: 'Tuần 1' });
      prisma.lesson.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        ...draftLesson,
        ...data,
      }));
    });

    it('nháp → xuất bản: báo cho học viên của khóa học', async () => {
      prisma.lesson.findUnique.mockResolvedValue(draftLesson);
      await service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { status: LessonStatus.PUBLISHED });

      expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(
        courseId,
        expect.objectContaining({
          type: 'LESSON_NEW',
          title: 'Bài học mới: Bài 1',
          message: 'Giáo viên vừa đăng bài học mới trong chủ đề “Tuần 1”',
          targetType: 'LESSON',
          targetId: 1000n,
        }),
        prisma, // NC-A3: outbox cùng giao dịch công bố
      );
    });

    it('"Văn bản và phương tiện" (LABEL) xuất bản → không báo (không có trang riêng để mở)', async () => {
      prisma.lesson.findUnique.mockResolvedValue({ ...draftLesson, type: LessonType.LABEL });
      prisma.lesson.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        ...draftLesson,
        type: LessonType.LABEL,
        ...data,
      }));
      await service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { status: LessonStatus.PUBLISHED });
      expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    });

    it('sửa bài đã xuất bản hoặc vẫn để nháp → không báo', async () => {
      prisma.lesson.findUnique.mockResolvedValue({ ...draftLesson, status: LessonStatus.PUBLISHED });
      await service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { title: 'Bài 1 (sửa)' });

      prisma.lesson.findUnique.mockResolvedValue(draftLesson);
      await service.updateLesson(teacherId, UserRole.TEACHER, 1000n, { title: 'Bài 1 (nháp)' });

      expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    });
  });

  describe('reorder', () => {
    it('từ chối reorder topic khi có ID không thuộc khóa học', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.module.count.mockResolvedValue(1);

      await expect(
        service.reorderModules(teacherId, UserRole.TEACHER, courseId, ['100', '999']),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('sắp xếp chung bài học + bài tập + đề kiểm tra trong một dãy (CS-25)', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId });
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.lesson.count.mockResolvedValue(1);
      prisma.assignment.count.mockResolvedValue(1);
      prisma.quiz.count.mockResolvedValue(1);
      const statements: Prisma.Sql[] = [];
      prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) =>
        fn({
          $executeRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
            statements.push(Prisma.sql(strings, ...values));
            return 0;
          }),
        }),
      );

      await service.reorderModuleItems(teacherId, UserRole.TEACHER, 100n, [
        { type: 'QUIZ', id: '7' },
        { type: 'LESSON', id: '1000' },
        { type: 'ASSIGNMENT', id: '5' },
      ]);

      const quizUpdate = statements.find((s) => s.sql.includes('UPDATE quizzes SET order_index = CASE'));
      expect(quizUpdate?.values.slice(0, 2)).toEqual([7n, 1]);
    });

    it('từ chối khi thiếu đề kiểm tra của chủ đề trong danh sách', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId });
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.lesson.count.mockResolvedValue(1);
      prisma.quiz.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

      await expect(
        service.reorderModuleItems(teacherId, UserRole.TEACHER, 100n, [{ type: 'LESSON', id: '1000' }]),
      ).rejects.toThrow(BadRequestException);
    });

    it('từ chối danh sách thiếu mục (tránh đụng unique order_index → 500) hoặc bị trùng', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      // 2 id gửi lên đều thuộc khóa học, nhưng khóa học có 3 topic
      prisma.module.count.mockResolvedValueOnce(2).mockResolvedValueOnce(3);
      await expect(
        service.reorderModules(teacherId, UserRole.TEACHER, courseId, ['100', '101']),
      ).rejects.toThrow(BadRequestException);

      prisma.module.findUnique.mockResolvedValue({ courseId });
      prisma.lesson.count.mockResolvedValue(2);
      await expect(
        service.reorderModuleItems(teacherId, UserRole.TEACHER, 100n, [
          { type: 'LESSON', id: '1000' },
          { type: 'LESSON', id: '1000' },
        ]),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('saveFileContent với tệp tải thẳng (NC-A8)', () => {
    it('consume uploadId trong giao dịch với purpose lesson-file và lưu Resource; FILE thay tệp cũ', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId, status: CourseStatus.ACTIVE });
      const lesson = {
        id: 1000n,
        type: LessonType.FILE,
        title: 'Tệp',
        status: LessonStatus.DRAFT,
        content: null,
        description: null,
        externalUrl: null,
        settings: null,
        moduleId: 100n,
        module: { courseId },
      };
      prisma.lesson.findUnique.mockResolvedValue(lesson);
      prisma.lesson.update.mockResolvedValue({ ...lesson, resources: [] });
      prisma.resource.findMany.mockResolvedValue([{ id: 5n, storageKey: 'raw:cu' }]);
      Object.assign(prisma.resource, { deleteMany: vi.fn(), createMany: vi.fn() });
      const fileUploads = {
        consume: vi.fn().mockResolvedValue({
          storageKey: 'raw:moi', fileName: 'moi.pdf', mimeType: 'application/pdf', fileSizeBytes: 99n, url: 'x',
        }),
      };
      const svc = new LearningContentService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        undefined, undefined, undefined, undefined, undefined, fileUploads as never,
      );

      await svc.saveFileContent(teacherId, 1000n, {}, [], [], ['up-1']);

      expect(fileUploads.consume).toHaveBeenCalledWith('up-1', teacherId, 'lesson-file', prisma);
      expect((prisma.resource as unknown as { createMany: ReturnType<typeof vi.fn> }).createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ lessonId: 1000n, storageKey: 'raw:moi', fileSizeBytes: 99n, mimeType: 'application/pdf' })],
      });
      // Tệp cũ của bài FILE bị thay → dọn trên kho sau khi lưu xong
      expect(cloudinary.destroyMany).toHaveBeenCalledWith(['raw:cu']);
    });
  });

  describe('toggleLessonProgress', () => {
    it('kiểm tra ghi danh qua courseId của topic rồi lưu tiến độ', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        status: LessonStatus.PUBLISHED,
        module: { courseId, course: { status: CourseStatus.ACTIVE } },
      });
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });
      prisma.lessonProgress.findUnique.mockResolvedValue(null);
      prisma.lessonProgress.upsert.mockResolvedValue({ isCompleted: true, completedAt: new Date() });

      const result = await service.toggleLessonProgress(studentId, 1000n);

      expect(prisma.course.findUnique).toHaveBeenCalledWith({
        where: { id: courseId },
        select: { ownerId: true },
      });
      expect(result.isCompleted).toBe(true);
    });

    /** Học viên đang tham gia khóa học — các kiểm tra trạng thái bài học chỉ chạy sau khi qua bước này */
    const asActiveMember = () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });
    };

    it('người ngoài khóa học bị từ chối trước mọi kiểm tra trạng thái (không lộ bài nháp / loại bài / lưu trữ)', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.enrollment.findUnique.mockResolvedValue(null);
      for (const lesson of [
        { status: LessonStatus.DRAFT, module: { courseId, course: { status: CourseStatus.ACTIVE } } },
        { status: LessonStatus.PUBLISHED, type: LessonType.LABEL, module: { courseId, course: { status: CourseStatus.ACTIVE } } },
        { status: LessonStatus.PUBLISHED, type: LessonType.PAGE, module: { courseId, course: { status: CourseStatus.ARCHIVED } } },
      ]) {
        prisma.lesson.findUnique.mockResolvedValue({ id: 1000n, ...lesson });
        await expect(service.toggleLessonProgress(studentId, 1000n)).rejects.toThrow(ForbiddenException);
      }
      expect(prisma.lessonProgress.upsert).not.toHaveBeenCalled();
    });

    it('không cho đánh dấu hoàn thành Văn bản và phương tiện (LABEL)', async () => {
      asActiveMember();
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        type: LessonType.LABEL,
        status: LessonStatus.PUBLISHED,
        module: { courseId },
      });

      await expect(service.toggleLessonProgress(studentId, 1000n)).rejects.toThrow(BadRequestException);
      expect(prisma.lessonProgress.upsert).not.toHaveBeenCalled();
    });

    it('không cho đánh dấu bài học chưa xuất bản', async () => {
      asActiveMember();
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        status: LessonStatus.DRAFT,
        module: { courseId },
      });

      await expect(service.toggleLessonProgress(studentId, 1000n)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('không cho đổi tiến độ khi khóa học đã lưu trữ', async () => {
      asActiveMember();
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        type: LessonType.PAGE,
        status: LessonStatus.PUBLISHED,
        module: { courseId, course: { status: CourseStatus.ARCHIVED } },
      });

      await expect(service.toggleLessonProgress(studentId, 1000n)).rejects.toThrow(BadRequestException);
      expect(prisma.lessonProgress.upsert).not.toHaveBeenCalled();
    });
  });

  describe('bài học trong chủ đề bị ẩn khỏi khóa học', () => {
    const hiddenLesson = (overrides: Record<string, unknown> = {}) => ({
      id: 1000n,
      title: 'Bài trong chủ đề ẩn',
      type: LessonType.PAGE,
      status: LessonStatus.PUBLISHED,
      resources: [],
      module: {
        courseId,
        hiddenFromCourse: true,
        deletedAt: null,
        course: { status: CourseStatus.ACTIVE },
      },
      ...overrides,
    });

    const asActiveMember = () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });
    };

    it('học viên mở thẳng bằng link bị từ chối, không đọc tiến độ', async () => {
      asActiveMember();
      prisma.lesson.findUnique.mockResolvedValue(hiddenLesson());

      await expect(service.getLessonDetail(studentId, UserRole.STUDENT, 1000n)).rejects.toThrow(
        'Bài học này hiện không mở cho học viên',
      );
      expect(prisma.lessonProgress.findUnique).not.toHaveBeenCalled();
    });

    it('học viên không đánh dấu hoàn thành được', async () => {
      asActiveMember();
      prisma.lesson.findUnique.mockResolvedValue(hiddenLesson());

      await expect(service.toggleLessonProgress(studentId, 1000n)).rejects.toThrow(ForbiddenException);
      expect(prisma.lessonProgress.upsert).not.toHaveBeenCalled();
    });

    it('người ngoài khóa học vẫn nhận lỗi ghi danh trước (không lộ trạng thái ẩn)', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.enrollment.findUnique.mockResolvedValue(null);
      prisma.lesson.findUnique.mockResolvedValue(hiddenLesson());

      const error = await service.getLessonDetail(studentId, UserRole.STUDENT, 1000n).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as Error).message).not.toBe('Bài học này hiện không mở cho học viên');
    });

    it('giáo viên chủ khóa vẫn xem được; phản hồi không lộ cột hiển thị của chủ đề', async () => {
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.lesson.findUnique.mockResolvedValue(hiddenLesson());

      const result = await service.getLessonDetail(teacherId, UserRole.TEACHER, 1000n);

      expect(result.id).toBe(1000n);
      expect(result.module).toEqual({ courseId });
    });

    it('chủ đề đang hiện thì học viên xem bình thường', async () => {
      asActiveMember();
      prisma.lesson.findUnique.mockResolvedValue(
        hiddenLesson({ module: { courseId, hiddenFromCourse: false, deletedAt: null } }),
      );
      prisma.lessonProgress.findUnique.mockResolvedValue(null);

      const result = await service.getLessonDetail(studentId, UserRole.STUDENT, 1000n);

      expect(result).toMatchObject({ id: 1000n, isCompleted: false, module: { courseId } });
    });
  });
});
