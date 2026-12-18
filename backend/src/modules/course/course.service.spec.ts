import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
  InternalServerErrorException,
  ForbiddenException,
} from '@nestjs/common';
import { CourseService } from './course.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CourseStatus, EnrollmentStatus, UserRole } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

describe('CourseService', () => {
  let service: CourseService;
  let prisma: {
    course: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    enrollment: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    calendarEvent: {
      updateMany: ReturnType<typeof vi.fn>;
    };
    auditLog: { findFirst: ReturnType<typeof vi.fn> };
    submission: { count: ReturnType<typeof vi.fn> };
    quizAttempt: { count: ReturnType<typeof vi.fn> };
    grade: { count: ReturnType<typeof vi.fn> };
    gradeHistory: { count: ReturnType<typeof vi.fn> };
    lessonProgress: { count: ReturnType<typeof vi.fn> };
    resource: { findMany: ReturnType<typeof vi.fn> };
    teachingPlanFile: { findMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let audit: { recordIn: ReturnType<typeof vi.fn> };
  let notifications: {
    notifyCourseOwner: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
    updateContent: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    prisma = {
      course: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        update: vi.fn(),
      },
      enrollment: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        create: vi.fn(),
        update: vi.fn(),
      },
      calendarEvent: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      auditLog: { findFirst: vi.fn().mockResolvedValue(null) },
      submission: { count: vi.fn().mockResolvedValue(0) },
      quizAttempt: { count: vi.fn().mockResolvedValue(0) },
      grade: { count: vi.fn().mockResolvedValue(0) },
      gradeHistory: { count: vi.fn().mockResolvedValue(0) },
      lessonProgress: { count: vi.fn().mockResolvedValue(0) },
      resource: { findMany: vi.fn().mockResolvedValue([]) },
      teachingPlanFile: { findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
    service = new CourseService(prisma as unknown as PrismaService);
  });

  /** Service đủ phụ thuộc: nhật ký + thông báo (CS-22, CS-47) */
  const fullService = () => {
    audit = { recordIn: vi.fn() };
    notifications = {
      notifyCourseOwner: vi.fn().mockResolvedValue(1),
      createMany: vi.fn().mockResolvedValue(1),
      updateContent: vi.fn().mockResolvedValue(0),
    };
    return new CourseService(
      prisma as unknown as PrismaService,
      undefined,
      undefined,
      audit as never,
      notifications as never,
    );
  };

  it('serializes teaching dates as date-only and preserves nullable legacy dates', async () => {
    prisma.course.findUnique.mockResolvedValue({ id: 1n, startDate: new Date('2028-02-26'), endDate: new Date('2028-03-03'), weekCount: 1 });
    expect(await service.findOne(1n)).toMatchObject({ startDate: '2028-02-26', endDate: '2028-03-03', weekCount: 1 });
    prisma.course.findUnique.mockResolvedValue({ id: 1n, startDate: null, endDate: null, weekCount: null });
    expect(await service.findOne(1n)).toMatchObject({ startDate: null, endDate: null, weekCount: null });
  });

  describe('create', () => {
    it('should create a new course with auto-generated courseCode and ACTIVE status', async () => {
      const teacherId = 10n;
      const dto = { name: 'Môn Lập trình Web', description: 'Mô tả khóa học' };
      const createdCourse = {
        id: 1n,
        ownerId: teacherId,
        courseCode: 'ABCDEFGH',
        name: dto.name,
        description: dto.description,
        status: CourseStatus.ACTIVE,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      prisma.course.create.mockResolvedValue(createdCourse);

      const result = await service.create(teacherId, dto);
      expect(result).toEqual(createdCourse);
      expect(prisma.course.create).toHaveBeenCalledTimes(1);
      expect(prisma.course.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          ownerId: teacherId,
          name: dto.name,
          description: dto.description,
          status: CourseStatus.ACTIVE,
          courseCode: expect.any(String),
          modules: { create: { title: 'Chung', orderIndex: 1, isDefault: true } },
        }),
      });
    });

    it('should retry code generation when unique constraint P2002 is violated and succeed', async () => {
      const teacherId = 10n;
      const dto = { name: 'Môn Lập trình' };
      const p2002Error = new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        { code: 'P2002', clientVersion: '7.10.0' },
      );

      const successCourse = {
        id: 2n,
        ownerId: teacherId,
        courseCode: 'XYZ98765',
        name: dto.name,
        description: null,
        status: CourseStatus.ACTIVE,
      };

      prisma.course.create
        .mockRejectedValueOnce(p2002Error)
        .mockResolvedValueOnce(successCourse);

      const result = await service.create(teacherId, dto);
      expect(result).toEqual(successCourse);
      expect(prisma.course.create).toHaveBeenCalledTimes(2);
    });

    it('should throw InternalServerErrorException when max retries exceeded', async () => {
      const teacherId = 10n;
      const dto = { name: 'Môn Lập trình' };
      const p2002Error = new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        { code: 'P2002', clientVersion: '7.10.0' },
      );

      prisma.course.create.mockRejectedValue(p2002Error);

      await expect(service.create(teacherId, dto)).rejects.toThrow(
        InternalServerErrorException,
      );
      expect(prisma.course.create).toHaveBeenCalledTimes(5);
    });
  });

  describe('update', () => {
    it('should update name and description of an active course', async () => {
      const courseId = 1n;
      const existing = {
        id: courseId,
        name: 'Tên cũ',
        description: 'Mô tả cũ',
        status: CourseStatus.ACTIVE,
      };
      const dto = { name: 'Tên mới', description: 'Mô tả mới' };
      const updated = { ...existing, ...dto };

      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue(updated);

      const result = await service.update(courseId, dto);
      expect(result).toEqual(updated);
      expect(prisma.course.update).toHaveBeenCalledWith({
        where: { id: courseId },
        data: { name: 'Tên mới', description: 'Mô tả mới' },
      });
    });

    it('should throw NotFoundException if course does not exist', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.update(999n, { name: 'New' })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('should throw ConflictException if course is ARCHIVED', async () => {
      const existing = {
        id: 1n,
        name: 'Môn cũ',
        status: CourseStatus.ARCHIVED,
      };
      prisma.course.findUnique.mockResolvedValue(existing);

      await expect(service.update(1n, { name: 'Tên mới' })).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.course.update).not.toHaveBeenCalled();
    });
  });

  describe('nhật ký sửa thông tin khóa học (COURSE_UPDATED)', () => {
    const courseId = 1n;
    const actorId = 10n;
    const existing = {
      id: courseId,
      name: 'Tên cũ',
      description: 'Mô tả cũ',
      joinEnabled: true,
      status: CourseStatus.ACTIVE,
    };

    it('ghi nhật ký trong cùng giao dịch, chỉ gồm các trường thực sự đổi', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue({ ...existing, name: 'Tên mới', joinEnabled: false });

      await svc.update(courseId, { name: 'Tên mới', description: 'Mô tả cũ', joinEnabled: false }, actorId);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(audit.recordIn).toHaveBeenCalledWith(prisma, {
        actorId,
        action: 'COURSE_UPDATED',
        entityType: 'Course',
        entityId: courseId,
        before: { name: 'Tên cũ', joinEnabled: true },
        after: { name: 'Tên mới', joinEnabled: false },
      });
    });

    it('không ghi nhật ký khi gửi lại đúng giá trị cũ', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue(existing);

      await svc.update(courseId, { name: 'Tên cũ' }, actorId);

      expect(prisma.course.update).toHaveBeenCalled();
      expect(audit.recordIn).not.toHaveBeenCalled();
    });

    it('không ghi nhật ký khi không có người thực hiện (gọi nội bộ)', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue({ ...existing, name: 'Tên mới' });

      await svc.update(courseId, { name: 'Tên mới' });

      expect(audit.recordIn).not.toHaveBeenCalled();
    });

    it('khóa học đã lưu trữ bị chặn trước khi ghi gì', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue({ ...existing, status: CourseStatus.ARCHIVED });

      await expect(svc.update(courseId, { name: 'Tên mới' }, actorId)).rejects.toThrow(ConflictException);
      expect(prisma.course.update).not.toHaveBeenCalled();
      expect(audit.recordIn).not.toHaveBeenCalled();
    });
  });

  describe('nhật ký đổi trạng thái do giáo viên (COURSE_STATUS_CHANGED)', () => {
    it('ghi người thực hiện, trạng thái trước/sau và không kèm lý do', async () => {
      const courseId = 1n;
      const updatedAt = new Date('2026-12-01T00:00:00Z');
      const auditLogCreate = vi.fn();
      const tx = {
        course: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: vi.fn().mockResolvedValue({ id: courseId, status: CourseStatus.CLOSED }),
        },
        auditLog: { create: auditLogCreate },
      };
      prisma.course.findUnique.mockResolvedValue({ id: courseId, status: CourseStatus.ACTIVE, updatedAt });
      prisma.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(tx));

      const result = await service.changeStatus(courseId, { status: CourseStatus.CLOSED }, { actorId: 10n });

      expect(result.status).toBe(CourseStatus.CLOSED);
      expect(tx.course.updateMany).toHaveBeenCalledWith({
        where: { id: courseId, status: CourseStatus.ACTIVE, updatedAt },
        data: { status: CourseStatus.CLOSED },
      });
      expect(auditLogCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorId: 10n,
          action: 'COURSE_STATUS_CHANGED',
          entityType: 'Course',
          entityId: courseId,
          beforeData: { status: CourseStatus.ACTIVE },
          afterData: { status: CourseStatus.CLOSED },
        }),
      });
    });
  });

  describe('changeStatus', () => {
    it('should change status from ACTIVE to CLOSED', async () => {
      const courseId = 1n;
      const existing = { id: courseId, status: CourseStatus.ACTIVE };
      const updated = { id: courseId, status: CourseStatus.CLOSED };

      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue(updated);

      const result = await service.changeStatus(courseId, {
        status: CourseStatus.CLOSED,
      });
      expect(result.status).toBe(CourseStatus.CLOSED);
      expect(prisma.course.update).toHaveBeenCalledWith({
        where: { id: courseId },
        data: { status: CourseStatus.CLOSED },
      });
    });

    it('should change status from ACTIVE to ARCHIVED', async () => {
      const courseId = 1n;
      const existing = { id: courseId, status: CourseStatus.ACTIVE };
      const updated = { id: courseId, status: CourseStatus.ARCHIVED };

      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue(updated);

      const result = await service.changeStatus(courseId, {
        status: CourseStatus.ARCHIVED,
      });
      expect(result.status).toBe(CourseStatus.ARCHIVED);
    });

    it('should allow restoring CLOSED to ACTIVE', async () => {
      const courseId = 1n;
      const existing = { id: courseId, status: CourseStatus.CLOSED };
      const updated = { id: courseId, status: CourseStatus.ACTIVE };

      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue(updated);

      const result = await service.changeStatus(courseId, {
        status: CourseStatus.ACTIVE,
      });
      expect(result.status).toBe(CourseStatus.ACTIVE);
    });

    it('should allow restoring ARCHIVED to ACTIVE', async () => {
      const courseId = 1n;
      const existing = { id: courseId, status: CourseStatus.ARCHIVED };
      const updated = { id: courseId, status: CourseStatus.ACTIVE };

      prisma.course.findUnique.mockResolvedValue(existing);
      prisma.course.update.mockResolvedValue(updated);

      const result = await service.changeStatus(courseId, {
        status: CourseStatus.ACTIVE,
      });
      expect(result.status).toBe(CourseStatus.ACTIVE);
    });

    it('should throw ConflictException if target status is same as current status', async () => {
      const courseId = 1n;
      const existing = { id: courseId, status: CourseStatus.ACTIVE };

      prisma.course.findUnique.mockResolvedValue(existing);

      await expect(
        service.changeStatus(courseId, { status: CourseStatus.ACTIVE }),
      ).rejects.toThrow(ConflictException);
    });

    it('should throw BadRequestException if transition from ARCHIVED to CLOSED is attempted', async () => {
      const courseId = 1n;
      const existing = { id: courseId, status: CourseStatus.ARCHIVED };

      prisma.course.findUnique.mockResolvedValue(existing);

      await expect(
        service.changeStatus(courseId, { status: CourseStatus.CLOSED }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findOne', () => {
    it('should return course with counts', async () => {
      const courseId = 1n;
      const mockCourse = {
        id: courseId,
        name: 'Môn 1',
        courseCode: 'ABCDEFGH',
        status: CourseStatus.ACTIVE,
        owner: { id: 10n, fullName: 'Thầy A', email: 'teacher@school.edu.vn' },
        _count: {
          enrollments: 15,
          modules: 2,
          assignments: 3,
          quizzes: 1,
        },
      };

      prisma.course.findUnique.mockResolvedValue(mockCourse);

      const result = await service.findOne(courseId);
      expect(result).toEqual(mockCourse);
    });

    it('should throw NotFoundException if course not found', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.findOne(99n)).rejects.toThrow(NotFoundException);
    });
  });

  describe('findMembers', () => {
    const courseId = 1n;
    const joinedAt = new Date('2026-09-01T00:00:00Z');
    const owner = { id: 10n, fullName: 'Thầy A', email: 'teacher@school.edu.vn', avatarUrl: null };
    const mockMembers = () => {
      prisma.course.findUnique.mockResolvedValue({ owner });
      prisma.enrollment.findMany.mockResolvedValue([
        {
          status: EnrollmentStatus.ACTIVE,
          joinedAt,
          removedAt: null,
          student: { id: 20n, fullName: 'Học viên B', email: 'sv@school.edu.vn', avatarUrl: null },
        },
        {
          status: EnrollmentStatus.ACTIVE,
          joinedAt,
          removedAt: null,
          student: { id: 21n, fullName: 'Học viên C', email: 'svc@school.edu.vn', avatarUrl: null },
        },
      ]);
      // Lần đếm thứ nhất: tổng theo bộ lọc; lần hai (chỉ chủ khóa / admin): số học viên đã rời
      prisma.enrollment.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    };

    it('NC-A2: trả { owner, items, meta, removedCount } cho chủ khóa học, kèm email học viên', async () => {
      mockMembers();

      const result = await service.findMembers(courseId, { id: 10n, role: UserRole.TEACHER }, { page: 1, limit: 20 });

      expect(result.owner).toEqual(owner);
      expect(result.items).toEqual([
        { id: 20n, fullName: 'Học viên B', email: 'sv@school.edu.vn', avatarUrl: null, status: EnrollmentStatus.ACTIVE, joinedAt },
        { id: 21n, fullName: 'Học viên C', email: 'svc@school.edu.vn', avatarUrl: null, status: EnrollmentStatus.ACTIVE, joinedAt },
      ]);
      expect(result.meta).toEqual({ total: 2, page: 1, limit: 20, totalPages: 1 });
      expect(result.removedCount).toBe(1);
      expect(prisma.enrollment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { courseId, status: EnrollmentStatus.ACTIVE },
          skip: 0,
          take: 20,
        }),
      );
    });

    it('should include student emails for admin', async () => {
      mockMembers();

      const result = await service.findMembers(courseId, { id: 999n, role: UserRole.ADMIN });

      expect(result.items.map((s) => s.email)).toEqual(['sv@school.edu.vn', 'svc@school.edu.vn']);
    });

    it('should hide classmates emails from a student (only own email kept), không có removedCount', async () => {
      mockMembers();

      const result = await service.findMembers(courseId, { id: 20n, role: UserRole.STUDENT });

      expect(result.owner).toEqual(owner);
      expect(result.items[0]).toEqual({
        id: 20n, fullName: 'Học viên B', email: 'sv@school.edu.vn', avatarUrl: null, status: EnrollmentStatus.ACTIVE, joinedAt,
      });
      expect(result.items[1]).toEqual({
        id: 21n, fullName: 'Học viên C', avatarUrl: null, status: EnrollmentStatus.ACTIVE, joinedAt,
      });
      expect(result.items[1]).not.toHaveProperty('email');
      expect(result).not.toHaveProperty('removedCount');
    });

    it('tìm kiếm: học viên chỉ tìm theo họ tên, chủ khóa học tìm được cả email', async () => {
      mockMembers();
      await service.findMembers(courseId, { id: 20n, role: UserRole.STUDENT }, { search: ' An ' });
      expect(prisma.enrollment.findMany.mock.calls[0][0].where.student).toEqual({
        OR: [{ fullName: { contains: 'An', mode: 'insensitive' } }],
      });

      prisma.enrollment.findMany.mockClear();
      mockMembers();
      await service.findMembers(courseId, { id: 10n, role: UserRole.TEACHER }, { search: 'an@' });
      expect(prisma.enrollment.findMany.mock.calls[0][0].where.student.OR).toHaveLength(2);
    });

    it('status=REMOVED: chủ khóa học xem được (kèm removedAt), học viên bị chặn 403', async () => {
      const removedAt = new Date('2026-10-01T00:00:00Z');
      prisma.course.findUnique.mockResolvedValue({ owner });
      prisma.enrollment.findMany.mockResolvedValue([
        {
          status: EnrollmentStatus.REMOVED,
          joinedAt,
          removedAt,
          student: { id: 22n, fullName: 'Học viên D', email: 'd@school.edu.vn', avatarUrl: null },
        },
      ]);
      prisma.enrollment.count.mockResolvedValue(1);

      const result = await service.findMembers(courseId, { id: 10n, role: UserRole.TEACHER }, { status: 'REMOVED' });
      expect(result.items[0]).toMatchObject({ id: 22n, status: EnrollmentStatus.REMOVED, removedAt });
      expect(prisma.enrollment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ removedAt: 'desc' }, { id: 'desc' }] }),
      );

      await expect(
        service.findMembers(courseId, { id: 20n, role: UserRole.STUDENT }, { status: 'REMOVED' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw NotFoundException if course not found', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.findMembers(99n, { id: 10n, role: UserRole.TEACHER })).rejects.toThrow(NotFoundException);
    });
  });

  describe('findTeacherCourses', () => {
    it('should list teacher courses with pagination and default exclude archived', async () => {
      const teacherId = 10n;
      const mockCourses = [
        {
          id: 1n,
          name: 'Môn A',
          courseCode: 'ABCDEFGH',
          status: CourseStatus.ACTIVE,
          _count: { enrollments: 20, modules: 1, assignments: 2, quizzes: 0 },
        },
      ];

      prisma.course.count.mockResolvedValue(1);
      prisma.course.findMany.mockResolvedValue(mockCourses);

      const result = await service.findTeacherCourses(teacherId, {});
      expect(result.items).toEqual(mockCourses);
      expect(result.meta.total).toBe(1);
      expect(prisma.course.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            ownerId: teacherId,
          }),
        }),
      );
    });
  });

  describe('findStudentCourses', () => {
    it('should list active enrolled courses for student', async () => {
      const studentId = 20n;
      const mockCourses = [
        {
          id: 1n,
          name: 'Môn Lập trình Web',
          courseCode: 'WEB101XX',
          status: CourseStatus.ACTIVE,
          owner: { id: 10n, fullName: 'Thầy A', email: 'teacher@school.edu.vn', avatarUrl: null },
          _count: { enrollments: 25, modules: 2, assignments: 3, quizzes: 1 },
        },
      ];

      prisma.course.count.mockResolvedValue(1);
      prisma.course.findMany.mockResolvedValue(mockCourses);

      const result = await service.findStudentCourses(studentId, {});
      // CS-22: học viên không nhận mã khóa học
      const { courseCode: _code, ...withoutCode } = mockCourses[0];
      expect(result.items).toEqual([withoutCode]);
      expect(result.meta.total).toBe(1);
      expect(prisma.course.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            enrollments: {
              some: {
                studentId,
                status: EnrollmentStatus.ACTIVE,
              },
            },
            status: {
              in: [CourseStatus.ACTIVE, CourseStatus.CLOSED],
            },
          }),
        }),
      );
    });
  });

  describe('findAllCourses', () => {
    it('should list all courses for admin with pagination', async () => {
      const mockCourses = [
        {
          id: 1n,
          name: 'Môn A',
          courseCode: 'ABCDEFGH',
          status: CourseStatus.ACTIVE,
        },
      ];

      prisma.course.count.mockResolvedValue(1);
      prisma.course.findMany.mockResolvedValue(mockCourses);

      const result = await service.findAllCourses({});
      expect(prisma.course.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {}, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: 0, take: 20,
      }));
      expect(result.items).toEqual(mockCourses);
      expect(result.meta.total).toBe(1);
    });
  });

  describe('joinCourse', () => {
    const studentId = 20n;
    const courseCode = 'CODE1234';

    it('should throw NotFoundException if course code does not exist', async () => {
      prisma.course.findUnique.mockResolvedValue(null);

      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.course.findUnique).toHaveBeenCalledWith({
        where: { courseCode: 'CODE1234' },
      });
    });

    it('should throw ForbiddenException if course is CLOSED', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        courseCode: 'CODE1234',
        status: CourseStatus.CLOSED,
      });

      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should throw ForbiddenException if course is ARCHIVED', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        courseCode: 'CODE1234',
        status: CourseStatus.ARCHIVED,
      });

      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('should throw ConflictException if student is already an ACTIVE member', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        courseCode: 'CODE1234',
        status: CourseStatus.ACTIVE,
        joinEnabled: true,
      });
      prisma.enrollment.findUnique.mockResolvedValue({
        id: 100n,
        courseId: 1n,
        studentId,
        status: EnrollmentStatus.ACTIVE,
      });

      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(
        ConflictException,
      );
    });

    it('should NOT let a REMOVED student rejoin with the invite code', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        courseCode: 'CODE1234',
        status: CourseStatus.ACTIVE,
        joinEnabled: true,
      });
      prisma.enrollment.findUnique.mockResolvedValue({
        id: 100n,
        courseId: 1n,
        studentId,
        status: EnrollmentStatus.REMOVED,
        removedAt: new Date(),
      });

      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(ForbiddenException);
      expect(prisma.enrollment.update).not.toHaveBeenCalled();
      expect(prisma.enrollment.create).not.toHaveBeenCalled();
    });

    it('should create new enrollment when student joins for the first time', async () => {
      const mockCourse = {
        id: 1n,
        courseCode: 'CODE1234',
        status: CourseStatus.ACTIVE,
        joinEnabled: true,
      };
      const newEnrollment = {
        id: 200n,
        courseId: 1n,
        studentId,
        status: EnrollmentStatus.ACTIVE,
      };

      prisma.course.findUnique.mockResolvedValue(mockCourse);
      prisma.enrollment.findUnique.mockResolvedValue(null);
      prisma.enrollment.create.mockResolvedValue(newEnrollment);

      const result = await service.joinCourse(studentId, '  code1234  ');

      expect(prisma.course.findUnique).toHaveBeenCalledWith({
        where: { courseCode: 'CODE1234' },
      });
      expect(prisma.enrollment.create).toHaveBeenCalledWith({
        data: {
          courseId: 1n,
          studentId,
          status: EnrollmentStatus.ACTIVE,
        },
      });
      expect(result.isReactivated).toBe(false);
      const { courseCode: _code, ...courseWithoutCode } = mockCourse;
      expect(result.course).toEqual(courseWithoutCode);
      expect(result.enrollment).toEqual(newEnrollment);
    });

    it('should throw ConflictException if concurrent requests hit P2002 unique constraint race', async () => {
      const mockCourse = {
        id: 1n,
        courseCode: 'CODE1234',
        status: CourseStatus.ACTIVE,
        joinEnabled: true,
      };

      prisma.course.findUnique.mockResolvedValue(mockCourse);
      prisma.enrollment.findUnique.mockResolvedValue(null);
      const p2002Error = new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed',
        {
          code: 'P2002',
          clientVersion: '7.10.0',
        },
      );
      prisma.enrollment.create.mockRejectedValue(p2002Error);

      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.joinCourse(studentId, courseCode)).rejects.toThrow(
        'Bạn đã là thành viên của khóa học này',
      );
    });
  });

  describe('ghi danh mở rộng (CS-21, CS-22)', () => {
    const studentId = 20n;
    const course = { id: 1n, name: 'Web', courseCode: 'CODE1234', status: CourseStatus.ACTIVE, joinEnabled: true };

    it('khóa đang tắt nhận học viên (joinEnabled = false) → từ chối dù đang ACTIVE', async () => {
      prisma.course.findUnique.mockResolvedValue({ ...course, joinEnabled: false });
      await expect(service.joinCourse(studentId, 'CODE1234')).rejects.toThrow(/tạm ngừng nhận học viên/);
      expect(prisma.enrollment.create).not.toHaveBeenCalled();
    });

    it('học viên từng TỰ rời khóa được tham gia lại bằng mã', async () => {
      prisma.course.findUnique.mockResolvedValue(course);
      prisma.enrollment.findUnique.mockResolvedValue({ id: 100n, status: EnrollmentStatus.REMOVED });
      prisma.auditLog.findFirst.mockResolvedValue({ action: 'ENROLLMENT_LEFT' });
      prisma.enrollment.update.mockResolvedValue({ id: 100n, status: EnrollmentStatus.ACTIVE });

      const result = await service.joinCourse(studentId, 'CODE1234');

      expect(result.isReactivated).toBe(true);
      expect(prisma.enrollment.update).toHaveBeenCalledWith({
        where: { id: 100n },
        data: { status: EnrollmentStatus.ACTIVE, removedAt: null },
      });
    });

    it('báo giáo viên khi có học viên tham gia, gộp theo khóa học trong một giờ (ENROLLMENT_NEW)', async () => {
      const svc = fullService();
      (prisma as unknown as { user: unknown }).user = { findUnique: vi.fn().mockResolvedValue({ fullName: 'An' }) };
      (prisma.enrollment as unknown as { count: unknown }).count = vi.fn().mockResolvedValue(1);
      prisma.course.findUnique.mockResolvedValue(course);
      prisma.enrollment.findUnique.mockResolvedValue(null);
      prisma.enrollment.create.mockResolvedValue({ id: 1n });

      await svc.joinCourse(studentId, 'CODE1234');

      expect(notifications.notifyCourseOwner).toHaveBeenCalledWith(
        1n,
        expect.objectContaining({ type: 'ENROLLMENT_NEW', targetType: 'COURSE', targetId: 1n }),
      );
    });

    it('học viên tự rời khóa: chuyển REMOVED và ghi nhật ký ENROLLMENT_LEFT trong cùng giao dịch', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue({ id: 1n, status: CourseStatus.ACTIVE });
      prisma.enrollment.findUnique.mockResolvedValue({ id: 100n, status: EnrollmentStatus.ACTIVE });

      await svc.leaveCourse(studentId, 1n);

      expect(prisma.enrollment.update).toHaveBeenCalledWith({
        where: { id: 100n },
        data: { status: EnrollmentStatus.REMOVED, removedAt: expect.any(Date) },
      });
      expect(audit.recordIn).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'ENROLLMENT_LEFT', entityId: 100n }));
    });

    it('vẫn ghi nhật ký ghi danh trực tiếp vào tx.auditLog khi AuditLogService không được inject', async () => {
      const createAudit = vi.fn().mockResolvedValue({ id: 1n });
      (prisma.auditLog as unknown as { create: unknown }).create = createAudit;
      prisma.course.findUnique.mockResolvedValue({ id: 1n, status: CourseStatus.ACTIVE });
      prisma.enrollment.findUnique.mockResolvedValue({ id: 100n, status: EnrollmentStatus.ACTIVE });

      await service.leaveCourse(studentId, 1n);

      expect(createAudit).toHaveBeenCalledWith({
        data: expect.objectContaining({
          actorId: studentId,
          action: 'ENROLLMENT_LEFT',
          entityType: 'Enrollment',
          entityId: 100n,
        }),
      });
    });

    it('xóa khóa học đã có dữ liệu học tập → 409, không xóa', async () => {
      prisma.course.findUnique.mockResolvedValue({ id: 1n, status: CourseStatus.ACTIVE, name: 'Web', courseCode: 'X' });
      prisma.submission.count.mockResolvedValue(1);
      (prisma.course as unknown as { delete: unknown }).delete = vi.fn();

      await expect(service.deleteCourse(1n, 10n)).rejects.toThrow(ConflictException);
      expect((prisma.course as unknown as { delete: ReturnType<typeof vi.fn> }).delete).not.toHaveBeenCalled();
    });

    it('xóa khóa học chưa có dữ liệu học tập: xóa và ghi nhật ký COURSE_DELETED', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue({ id: 1n, status: CourseStatus.ACTIVE, name: 'Web', courseCode: 'X' });
      const del = vi.fn();
      (prisma.course as unknown as { delete: unknown }).delete = del;

      await svc.deleteCourse(1n, 10n);

      expect(del).toHaveBeenCalledWith({ where: { id: 1n } });
      expect(audit.recordIn).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'COURSE_DELETED' }));
    });

    it('đổi mã khóa học: mã mới khác mã cũ, ghi nhật ký COURSE_CODE_REGENERATED', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue({ id: 1n, status: CourseStatus.ACTIVE, courseCode: 'OLDCODE1' });
      prisma.course.update.mockImplementation(async ({ data }: { data: { courseCode: string } }) => ({ id: 1n, ...data }));

      const updated = await svc.regenerateCourseCode(1n, 10n);

      expect(updated.courseCode).toMatch(/^[A-Z0-9]{8}$/);
      expect(audit.recordIn).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ action: 'COURSE_CODE_REGENERATED', before: { courseCode: 'OLDCODE1' } }),
      );
    });
  });

  describe('removeMember', () => {
    const courseId = 1n;
    const ownerId = 10n;
    const studentId = 20n;

    it('should throw ConflictException if owner tries to remove themselves', async () => {
      await expect(
        service.removeMember(ownerId, courseId, ownerId),
      ).rejects.toThrow(ConflictException);
      await expect(
        service.removeMember(ownerId, courseId, ownerId),
      ).rejects.toThrow('Không thể tự gỡ chính mình khỏi khóa học');
    });

    it('should throw NotFoundException if course does not exist', async () => {
      prisma.course.findUnique.mockResolvedValue(null);

      await expect(
        service.removeMember(ownerId, courseId, studentId),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.removeMember(ownerId, courseId, studentId),
      ).rejects.toThrow('Khóa học không tồn tại');
    });

    it('should throw ForbiddenException if requester is not the course owner', async () => {
      const otherTeacherId = 99n;
      prisma.course.findUnique.mockResolvedValue({
        id: courseId,
        ownerId: ownerId,
      });

      await expect(
        service.removeMember(otherTeacherId, courseId, studentId),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.removeMember(otherTeacherId, courseId, studentId),
      ).rejects.toThrow('Chỉ chủ sở hữu khóa học mới có quyền gỡ học viên');
    });

    it('should throw NotFoundException if enrollment not found or already REMOVED', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: courseId,
        ownerId: ownerId,
      });
      prisma.enrollment.findUnique.mockResolvedValue(null);

      await expect(
        service.removeMember(ownerId, courseId, studentId),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.removeMember(ownerId, courseId, studentId),
      ).rejects.toThrow('Thành viên không tồn tại trong khóa học');

      // Test already REMOVED
      prisma.enrollment.findUnique.mockResolvedValue({
        id: 100n,
        status: EnrollmentStatus.REMOVED,
      });
      await expect(
        service.removeMember(ownerId, courseId, studentId),
      ).rejects.toThrow(NotFoundException);
    });

    it('should soft delete enrollment by setting status to REMOVED and setting removedAt', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: courseId,
        ownerId: ownerId,
      });
      const activeEnrollment = {
        id: 100n,
        courseId,
        studentId,
        status: EnrollmentStatus.ACTIVE,
      };
      prisma.enrollment.findUnique.mockResolvedValue(activeEnrollment);
      const updatedEnrollment = {
        ...activeEnrollment,
        status: EnrollmentStatus.REMOVED,
        removedAt: new Date(),
      };
      prisma.enrollment.update.mockResolvedValue(updatedEnrollment);

      const result = await service.removeMember(ownerId, courseId, studentId);

      expect(prisma.enrollment.update).toHaveBeenCalledWith({
        where: { id: activeEnrollment.id },
        data: {
          status: EnrollmentStatus.REMOVED,
          removedAt: expect.any(Date),
        },
      });
      // Lịch cá nhân gắn thẻ khóa này được bỏ thẻ
      expect(prisma.calendarEvent.updateMany).toHaveBeenCalledWith({
        where: { createdBy: studentId, scope: 'PERSONAL', tagCourseId: courseId },
        data: { tagCourseId: null },
      });
      expect(result).toEqual({
        message: 'Đã gỡ học viên khỏi khóa học',
        data: updatedEnrollment,
      });
    });

    it('báo cho học viên bị gỡ (ENROLLMENT_UPDATED) và ghi nhật ký ENROLLMENT_REMOVED', async () => {
      const svc = fullService();
      prisma.course.findUnique.mockResolvedValue({ id: courseId, ownerId, name: 'Web' });
      prisma.enrollment.findUnique.mockResolvedValue({ id: 100n, status: EnrollmentStatus.ACTIVE });
      prisma.enrollment.update.mockResolvedValue({ id: 100n });

      await svc.removeMember(ownerId, courseId, studentId);

      expect(audit.recordIn).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'ENROLLMENT_REMOVED' }));
      expect(notifications.createMany).toHaveBeenCalledWith(
        expect.objectContaining({ recipientIds: [studentId], type: 'ENROLLMENT_UPDATED', courseId }),
        prisma, // NC-A3: outbox cùng giao dịch gỡ học viên
      );
    });
  });
});

