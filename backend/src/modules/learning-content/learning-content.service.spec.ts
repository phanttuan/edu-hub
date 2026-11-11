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
      delete: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    lesson: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    assignment: {
      findFirst: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
    };
    announcement: { findMany: ReturnType<typeof vi.fn> };
    quiz: { findMany: ReturnType<typeof vi.fn> };
    grade: { findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
    questionBank: { findMany: ReturnType<typeof vi.fn> };
    questionChoice: { findMany: ReturnType<typeof vi.fn> };
    lessonProgress: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
    resource: { findMany: ReturnType<typeof vi.fn> };
    submission: { count: ReturnType<typeof vi.fn> };
    quizAttempt: { count: ReturnType<typeof vi.fn> };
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
        delete: vi.fn(),
        count: vi.fn(),
      },
      lesson: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      assignment: { findFirst: vi.fn(), count: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      announcement: { findMany: vi.fn().mockResolvedValue([]) },
      // Các nơi khác có thể còn dùng ảnh nội dung (kiểm tra trước khi xóa ảnh trên Cloudinary)
      quiz: { findMany: vi.fn().mockResolvedValue([]) },
      grade: { findMany: vi.fn().mockResolvedValue([]), count: vi.fn().mockResolvedValue(0) },
      questionBank: { findMany: vi.fn().mockResolvedValue([]) },
      questionChoice: { findMany: vi.fn().mockResolvedValue([]) },
      lessonProgress: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn(),
      },
      resource: { findMany: vi.fn().mockResolvedValue([]) },
      submission: { count: vi.fn().mockResolvedValue(0) },
      quizAttempt: { count: vi.fn().mockResolvedValue(0) },
      $transaction: vi.fn(),
    };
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

    it('tính tiến độ từng khóa học chỉ với 3 truy vấn (không N+1)', async () => {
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
      // Chỉ lớp đang học (ACTIVE) và chỉ bài đã công bố, không phải LABEL
      expect(prisma.enrollment.findMany.mock.calls[0][0].where).toEqual({ studentId, status: EnrollmentStatus.ACTIVE });
      expect(prisma.lesson.findMany.mock.calls[0][0].where).toMatchObject({
        status: LessonStatus.PUBLISHED,
        type: { not: LessonType.LABEL },
        module: { courseId: { in: [1n, 2n] } },
      });
    });

    it('trả về mảng rỗng và không truy vấn thêm khi chưa vào khóa học nào', async () => {
      prisma.enrollment.findMany.mockResolvedValue([]);

      await expect(service.getMyCourseProgress(studentId)).resolves.toEqual([]);
      expect(prisma.lesson.findMany).not.toHaveBeenCalled();
      expect(prisma.lessonProgress.findMany).not.toHaveBeenCalled();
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
            { id: 1000n, title: 'Bài 1', progresses: [{ isCompleted: true, completedAt: new Date() }] },
            { id: 1001n, title: 'Bài 2', progresses: [] },
          ],
        },
      ],
    };

    it('trả về nội dung kèm tiến độ cho sinh viên đã ghi danh', async () => {
      prisma.course.findUnique
        .mockResolvedValueOnce({ ownerId: teacherId })
        .mockResolvedValueOnce(courseWithModules);
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });

      const result = await service.getCourseContent(studentId, UserRole.STUDENT, courseId);

      expect(prisma.enrollment.findUnique).toHaveBeenCalledWith({
        where: { uk_enrollments_course_student: { courseId, studentId } },
      });
      expect(result.totalLessons).toBe(2);
      expect(result.completedLessons).toBe(1);
      expect(result.progressPercent).toBe(50);
      expect(result.modules[0].lessons[0]).not.toHaveProperty('progresses');
      expect(result.modules[0].lessons[0].isCompleted).toBe(true);
    });

    it('không tính Văn bản và phương tiện (LABEL) vào tiến độ', async () => {
      prisma.course.findUnique.mockResolvedValueOnce({ ownerId: teacherId }).mockResolvedValueOnce({
        ...courseWithModules,
        modules: [
          {
            ...courseWithModules.modules[0],
            lessons: [
              { id: 1000n, type: LessonType.PAGE, progresses: [{ isCompleted: true, completedAt: new Date() }] },
              { id: 1001n, type: LessonType.LABEL, progresses: [] },
            ],
          },
        ],
      });
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });

      const result = await service.getCourseContent(studentId, UserRole.STUDENT, courseId);

      // Chỉ còn 1 bài tính tiến độ và đã hoàn thành → 100%
      expect(result.totalLessons).toBe(1);
      expect(result.completedLessons).toBe(1);
      expect(result.progressPercent).toBe(100);
    });

    it('chỉ lấy bài học PUBLISHED khi là sinh viên', async () => {
      prisma.course.findUnique
        .mockResolvedValueOnce({ ownerId: teacherId })
        .mockResolvedValueOnce(courseWithModules);
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });

      await service.getCourseContent(studentId, UserRole.STUDENT, courseId);

      const query = prisma.course.findUnique.mock.calls[1][0];
      expect(query.select.modules.include.lessons.where).toEqual({ status: LessonStatus.PUBLISHED });
    });

    it('chặn sinh viên đã bị xóa khỏi khóa học', async () => {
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

    it('vẫn xóa được topic thường', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId, isDefault: false });

      prisma.resource.findMany.mockResolvedValue([{ storageKey: 'raw:classroom-hub/lessons/1/2/a.pdf' }]);

      await service.deleteModule(teacherId, UserRole.TEACHER, 101n);
      expect(prisma.module.delete).toHaveBeenCalledWith({ where: { id: 101n } });
      // Dọn tệp đính kèm trên Cloudinary sau khi xóa
      expect(cloudinary.destroyMany).toHaveBeenCalledWith(['raw:classroom-hub/lessons/1/2/a.pdf']);
    });

    it('không cho xóa topic còn bài nộp / lượt làm bài (tránh mất điểm sinh viên do xóa dây chuyền)', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId, isDefault: false });
      prisma.submission.count.mockResolvedValue(3);

      await expect(service.deleteModule(teacherId, UserRole.TEACHER, 101n)).rejects.toThrow(/chuyển các hoạt động/);
      expect(prisma.module.delete).not.toHaveBeenCalled();

      prisma.submission.count.mockResolvedValue(0);
      prisma.quizAttempt.count.mockResolvedValue(1);
      await expect(service.deleteModule(teacherId, UserRole.TEACHER, 101n)).rejects.toThrow(/chuyển các hoạt động/);
      expect(prisma.module.delete).not.toHaveBeenCalled();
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

    it('xóa bài: chỉ xóa ảnh không còn bài nào khác dùng', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        content: img('a') + img('b'),
        description: null,
        module: { courseId },
      });
      // Ảnh "b" đã được dán sang một bài khác → vẫn còn 1 bài dùng (một truy vấn findMany cho mọi ảnh)
      prisma.lesson.findMany.mockResolvedValue([{ content: '<p>khác</p>' + img('b'), description: null }]);

      await service.deleteLesson(teacherId, UserRole.TEACHER, 1000n);

      expect(prisma.lesson.delete).toHaveBeenCalled();
      expect(prisma.lesson.findMany).toHaveBeenCalledTimes(1);
      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith(['classroom-hub/content-images/1/a']);
    });

    it('xóa bài: giữ ảnh còn được thông báo sử dụng', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        content: img('shared'),
        description: null,
        module: { courseId },
      });
      prisma.announcement.findMany.mockResolvedValue([{ content: img('shared') }]);

      await service.deleteLesson(teacherId, UserRole.TEACHER, 1000n);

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

    it('xóa bài: giữ ảnh còn dùng trong mô tả bài tập / hướng dẫn đề / nhận xét điểm', async () => {
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        content: img('bt') + img('de') + img('diem') + img('tu-do'),
        description: null,
        module: { courseId },
      });
      prisma.assignment.findMany.mockResolvedValue([{ description: img('bt') }]);
      prisma.quiz.findMany.mockResolvedValue([{ instructions: img('de') }]);
      prisma.grade.findMany.mockResolvedValue([{ feedback: img('diem') }]);

      await service.deleteLesson(teacherId, UserRole.TEACHER, 1000n);

      expect(cloudinary.destroyContentImages).toHaveBeenCalledWith(['classroom-hub/content-images/1/tu-do']);
    });

    it('không bao giờ xóa ảnh thuộc thư mục của khóa học khác (URL dán từ khóa học khác)', async () => {
      const foreign =
        '<img src="https://res.cloudinary.com/demo/image/upload/v1/classroom-hub/content-images/999/cua-nguoi-khac.png">';
      prisma.lesson.findUnique.mockResolvedValue({
        id: 1000n,
        content: foreign,
        description: null,
        module: { courseId },
      });

      await service.deleteLesson(teacherId, UserRole.TEACHER, 1000n);

      expect(prisma.lesson.delete).toHaveBeenCalled();
      expect(cloudinary.destroyContentImages).not.toHaveBeenCalled();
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
      prisma.lesson.findFirst.mockResolvedValue({ orderIndex: 2 });
      prisma.assignment.findFirst.mockResolvedValue({ orderIndex: 5 });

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

    it('nháp → xuất bản: báo cho sinh viên của khóa học', async () => {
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

    it('từ chối reorder bài học khi có ID không thuộc topic', async () => {
      prisma.module.findUnique.mockResolvedValue({ courseId });
      prisma.course.findUnique.mockResolvedValue({ ownerId: teacherId });
      prisma.lesson.count.mockResolvedValue(0);

      await expect(
        service.reorderLessons(teacherId, UserRole.TEACHER, 100n, ['1000']),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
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
        service.reorderLessons(teacherId, UserRole.TEACHER, 100n, ['1000', '1000']),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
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

    /** Sinh viên đang tham gia khóa học — các kiểm tra trạng thái bài học chỉ chạy sau khi qua bước này */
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
});
