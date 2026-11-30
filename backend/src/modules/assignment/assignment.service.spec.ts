import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AssignmentService } from './assignment.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { NotificationService } from '../notification/notification.service.js';
import {
  ActivityStatus,
  GradeCategory,
  SubmissionStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

describe('AssignmentService', () => {
  let service: AssignmentService;
  let prisma: {
    course: { findUnique: ReturnType<typeof vi.fn> };
    assignment: {
      create: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      aggregate: ReturnType<typeof vi.fn>;
    };
    lesson: {
      aggregate: ReturnType<typeof vi.fn>;
    };
    quiz: { aggregate: ReturnType<typeof vi.fn> };
    assignmentOverride: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
    gradeHistory: { create: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
    module: {
      findUnique: ReturnType<typeof vi.fn>;
    };
    gradeItem: {
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    grade: {
      aggregate: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    submission: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      groupBy: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };

  const teacherId = 10n;
  const studentId = 20n;
  const courseId = 1n;
  const moduleId = 50n;
  const assignmentId = 100n;
  const gradeItemId = 500n;

  const baseAssignment = {
    id: assignmentId,
    courseId,
    moduleId,
    createdBy: teacherId,
    title: 'Bài tập 1',
    description: 'Mô tả bài tập 1',
    maxScore: new Prisma.Decimal(10),
    openAt: new Date('2026-10-15T08:00:00.000Z'),
    dueAt: new Date('2026-10-20T23:59:59.000Z'),
    status: ActivityStatus.DRAFT,
    publishedAt: null,
    createdAt: new Date('2026-10-13T00:00:00.000Z'),
    updatedAt: new Date('2026-10-13T00:00:00.000Z'),
  };

  beforeEach(() => {
    // Mốc thời gian cố định trước hạn nộp mẫu (20/10/2026) — xuất bản bài quá hạn bị chặn (CS-10)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-14T00:00:00.000Z'));
    prisma = {
      // Khóa học ACTIVE mặc định — test riêng cho ARCHIVED / CLOSED ghi đè
      course: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      assignment: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }),
      },
      // Chủ đề đã có 3 bài học → bài tập mới xếp ở vị trí 4
      lesson: {
        aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: 3 } }),
      },
      quiz: { aggregate: vi.fn().mockResolvedValue({ _max: { orderIndex: null } }) },
      assignmentOverride: { findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue(null) },
      gradeHistory: { create: vi.fn().mockResolvedValue({ id: 900n }), count: vi.fn().mockResolvedValue(0) },
      module: {
        findUnique: vi.fn().mockResolvedValue({ id: moduleId, courseId }),
      },
      gradeItem: {
        create: vi.fn(),
        update: vi.fn(),
      },
      // Mặc định chưa có điểm nào → đổi thang điểm thoải mái
      grade: {
        aggregate: vi.fn().mockResolvedValue({ _max: { score: null } }),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        update: vi.fn(),
      },
      submission: {
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn(async (cb: (tx: typeof prisma) => Promise<unknown>) =>
        cb(prisma),
      ),
    };
    service = new AssignmentService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    it('should refuse to create in an ARCHIVED or CLOSED course and to edit in an ARCHIVED one', async () => {
      const dto = {
        moduleId: '50',
        title: 'Bài tập',
        maxScore: 10,
        openAt: '2026-10-15T08:00:00.000Z',
        dueAt: '2026-10-20T23:59:59.000Z',
      };
      prisma.course.findUnique.mockResolvedValue({ status: 'ARCHIVED' });
      await expect(service.create(teacherId, courseId, dto)).rejects.toThrow(/lưu trữ/);
      await expect(service.publish(courseId, assignmentId)).rejects.toThrow(/lưu trữ/);
      await expect(service.close(courseId, assignmentId)).rejects.toThrow(/lưu trữ/);
      await expect(service.update(teacherId, courseId, assignmentId, { title: 'x' })).rejects.toThrow(/lưu trữ/);

      prisma.course.findUnique.mockResolvedValue({ status: 'CLOSED' });
      await expect(service.create(teacherId, courseId, dto)).rejects.toThrow(/kết thúc/);
      expect(prisma.assignment.create).not.toHaveBeenCalled();
      expect(prisma.assignment.findUnique).not.toHaveBeenCalled();
    });

    it('should create assignment (DRAFT) and GradeItem (ASSIGNMENT) in the same transaction', async () => {
      prisma.assignment.create.mockResolvedValue(baseAssignment);
      prisma.gradeItem.create.mockResolvedValue({
        id: gradeItemId,
        courseId,
        category: GradeCategory.ASSIGNMENT,
        assignmentId,
        maxScore: new Prisma.Decimal(10),
      });

      const result = await service.create(teacherId, courseId, {
        moduleId: '50',
        title: 'Bài tập 1',
        description: 'Mô tả bài tập 1',
        maxScore: 10,
        openAt: '2026-10-15T08:00:00.000Z',
        dueAt: '2026-10-20T23:59:59.000Z',
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.assignment.create).toHaveBeenCalledWith({
        data: {
          courseId,
          moduleId,
          createdBy: teacherId,
          title: 'Bài tập 1',
          description: 'Mô tả bài tập 1',
          maxScore: new Prisma.Decimal(10),
          openAt: new Date('2026-10-15T08:00:00.000Z'),
          dueAt: new Date('2026-10-20T23:59:59.000Z'),
          cutoffAt: null,
          manualGradeRelease: false,
          status: ActivityStatus.DRAFT,
          // Xếp sau bài học cuối cùng của chủ đề (orderIndex 3) → vị trí 4
          orderIndex: 4,
          // Mặc định: không nộp trễ, nhận cả bài làm văn bản lẫn tệp
          allowLateSubmission: false,
          allowTextSubmission: true,
          allowFileSubmission: true,
        },
      });
      expect(prisma.gradeItem.create).toHaveBeenCalledWith({
        data: {
          courseId,
          category: GradeCategory.ASSIGNMENT,
          assignmentId,
          maxScore: new Prisma.Decimal(10),
        },
      });
      expect(result).toMatchObject({
        id: '100',
        courseId: '1',
        moduleId: '50',
        createdBy: '10',
        title: 'Bài tập 1',
        maxScore: '10.00',
        status: ActivityStatus.DRAFT,
        gradeItemId: '500',
      });
    });

    it('BT-1: làm sạch HTML mô tả (bỏ script / on*) trước khi lưu', async () => {
      prisma.assignment.create.mockResolvedValue(baseAssignment);
      prisma.gradeItem.create.mockResolvedValue({ id: gradeItemId });

      await service.create(teacherId, courseId, {
        moduleId: '50',
        title: 'Bài tập 1',
        description: '<p onclick="x()">Xin chào</p><script>alert(1)</script>',
        maxScore: 10,
        openAt: '2026-10-15T08:00:00.000Z',
        dueAt: '2026-10-20T23:59:59.000Z',
      });

      expect(prisma.assignment.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ description: '<p>Xin chào</p>' }),
      });
    });

    it('should throw BadRequestException when both text and file submission are disabled', async () => {
      await expect(
        service.create(teacherId, courseId, {
          moduleId: '50',
          title: 'Bài tập 1',
          maxScore: 10,
          openAt: '2026-10-15T08:00:00.000Z',
          dueAt: '2026-10-20T23:59:59.000Z',
          allowTextSubmission: false,
          allowFileSubmission: false,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException when module does not exist or belongs to another course', async () => {
      prisma.module.findUnique.mockResolvedValue(null);

      await expect(
        service.create(teacherId, courseId, {
          moduleId: '999',
          title: 'Bài tập 1',
          maxScore: 10,
          openAt: '2026-10-15T08:00:00.000Z',
          dueAt: '2026-10-20T23:59:59.000Z',
        }),
      ).rejects.toThrow('Chủ đề không tồn tại hoặc không thuộc khóa học này');
    });

    it('should throw BadRequestException when dueAt <= openAt', async () => {
      await expect(
        service.create(teacherId, courseId, {
          moduleId: '50',
          title: 'Bài tập lỗi hạn nộp',
          maxScore: 10,
          openAt: '2026-10-20T10:00:00.000Z',
          dueAt: '2026-10-20T09:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('should filter PUBLISHED and CLOSED for student and attach mySubmission', async () => {
      const publishedAssignment = {
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
      };
      prisma.assignment.findMany.mockResolvedValue([publishedAssignment]);
      // Một truy vấn lấy toàn bộ bài nộp của học viên (không N+1 theo từng bài tập)
      prisma.submission.findMany.mockResolvedValue([
        {
          id: 900n,
          assignmentId,
          studentId,
          status: SubmissionStatus.SUBMITTED,
          isLate: true,
          submittedAt: new Date('2026-10-16T10:00:00.000Z'),
        },
      ]);

      const result = await service.findAll(courseId, {
        id: studentId,
        role: UserRole.STUDENT,
      });

      expect(prisma.assignment.findMany).toHaveBeenCalledWith({
        where: {
          courseId,
          hiddenFromCourse: false,
          deletedAt: null,
          module: { hiddenFromCourse: false, deletedAt: null },
          status: { in: [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED] },
        },
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
      });
      expect(prisma.submission.findMany).toHaveBeenCalledTimes(1);
      expect(prisma.submission.findMany).toHaveBeenCalledWith({
        where: { studentId, assignmentId: { in: [assignmentId] } },
      });
      expect(result).toHaveLength(1);
      expect(result[0]?.mySubmission).toEqual({
        id: '900',
        status: SubmissionStatus.SUBMITTED,
        isLate: true,
        submittedAt: new Date('2026-10-16T10:00:00.000Z'),
        // Dữ liệu cũ chưa có firstSubmittedAt → lấy thời điểm nộp
        firstSubmittedAt: new Date('2026-10-16T10:00:00.000Z'),
      });
    });

    it('should return all assignments for teacher and support status filter', async () => {
      prisma.assignment.findMany.mockResolvedValue([baseAssignment]);
      prisma.submission.groupBy.mockResolvedValue([
        { assignmentId, isLate: false, _count: { _all: 1 } },
        { assignmentId, isLate: true, _count: { _all: 1 } },
      ]);

      const result = await service.findAll(
        courseId,
        { id: teacherId, role: UserRole.TEACHER },
        'DRAFT',
      );

      // NC-A5: không liệt kê bài trong thùng rác
      expect(prisma.assignment.findMany).toHaveBeenCalledWith({
        where: { courseId, deletedAt: null, status: ActivityStatus.DRAFT },
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
      });
      // NC-A2 + BT-5: đếm bằng groupBy, chỉ bài nộp của học viên đang tham gia khóa học (khớp bảng bài nộp)
      expect(prisma.submission.groupBy).toHaveBeenCalledWith({
        by: ['assignmentId', 'isLate'],
        where: {
          assignmentId: { in: [assignmentId] },
          student: { enrollments: { some: { courseId, status: 'ACTIVE' } } },
        },
        _count: { _all: true },
      });
      expect(result).toHaveLength(1);
      expect(result[0]).not.toHaveProperty('mySubmission');
      // Giáo viên thấy số bài đã nộp / nộp trễ
      expect(result[0]?.submissionStats).toEqual({ submitted: 2, late: 1 });
    });
  });

  describe('findOne', () => {
    it('should throw NotFoundException when assignment does not exist', async () => {
      prisma.assignment.findUnique.mockResolvedValue(null);

      await expect(
        service.findOne(courseId, 999n, {
          id: teacherId,
          role: UserRole.TEACHER,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException when student accesses DRAFT assignment', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);

      await expect(
        service.findOne(courseId, assignmentId, {
          id: studentId,
          role: UserRole.STUDENT,
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should return PUBLISHED assignment with mySubmission: null for student who has not submitted', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
      });
      prisma.submission.findUnique.mockResolvedValue(null);

      const result = await service.findOne(courseId, assignmentId, {
        id: studentId,
        role: UserRole.STUDENT,
      });

      expect(result.mySubmission).toBeNull();
    });
  });

  describe('update', () => {
    it('should throw ConflictException (409) when assignment is CLOSED', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.CLOSED,
      });

      await expect(
        service.update(teacherId, courseId, assignmentId, {
          title: 'Tiêu đề mới',
        }),
      ).rejects.toThrow(ConflictException);

      expect(prisma.assignment.update).not.toHaveBeenCalled();
    });

    it('should allow editing a PUBLISHED assignment (extend due date, enable late submission)', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
      });
      prisma.assignment.update.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
        dueAt: new Date('2026-10-25T23:59:59.000Z'),
        allowLateSubmission: true,
      });

      const result = await service.update(teacherId, courseId, assignmentId, {
        dueAt: '2026-10-25T23:59:59.000Z',
        allowLateSubmission: true,
      });

      expect(prisma.assignment.update).toHaveBeenCalledWith({
        where: { id: assignmentId },
        data: expect.objectContaining({
          dueAt: new Date('2026-10-25T23:59:59.000Z'),
          allowLateSubmission: true,
          allowTextSubmission: true,
          allowFileSubmission: true,
        }),
      });
      expect(result.allowLateSubmission).toBe(true);
    });

    it('BT-2: đổi hạn nộp → gỡ cờ trễ cho bài nằm trong hạn mới, không phạt hồi tố bài đã nộp đúng hạn', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
      });
      const newDueAt = new Date('2026-10-25T23:59:59.000Z');
      prisma.assignment.update.mockResolvedValue({ ...baseAssignment, dueAt: newDueAt });

      await service.update(teacherId, courseId, assignmentId, {
        dueAt: newDueAt.toISOString(),
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.submission.updateMany).toHaveBeenCalledTimes(1);
      expect(prisma.submission.updateMany).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { isLate: true } }),
      );
      expect(prisma.submission.updateMany).toHaveBeenCalledWith({
        where: { assignmentId, submittedAt: { lte: newDueAt }, isLate: true },
        data: { isLate: false },
      });
      // Không đổi thang điểm → không động vào GradeItem
      expect(prisma.gradeItem.update).not.toHaveBeenCalled();
    });

    it('BT-2: gửi lại dueAt không đổi → không tính lại cờ nộp trễ', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      prisma.assignment.update.mockResolvedValue(baseAssignment);

      await service.update(teacherId, courseId, assignmentId, {
        dueAt: baseAssignment.dueAt.toISOString(),
      });

      expect(prisma.submission.updateMany).not.toHaveBeenCalled();
    });

    it('BT-1: làm sạch HTML mô tả khi cập nhật', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      prisma.assignment.update.mockResolvedValue(baseAssignment);

      await service.update(teacherId, courseId, assignmentId, {
        description: '<img src="x" onerror="alert(1)"><p>Nội dung</p>',
      });

      expect(prisma.assignment.update).toHaveBeenCalledWith({
        where: { id: assignmentId },
        data: { description: '<img src="x" /><p>Nội dung</p>' },
      });
    });

    it('rejects lowering maxScore below an existing grade (409) and does not touch GradeItem', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      prisma.grade.findMany.mockResolvedValue([
        { id: 1n, gradeItemId, studentId, score: new Prisma.Decimal(88), feedback: null },
      ]);
      // Đã có điểm mà không chọn quy đổi / giữ nguyên → 409 (CS-02)
      await expect(
        service.update(teacherId, courseId, assignmentId, { maxScore: 50 }),
      ).rejects.toThrow(ConflictException);
      // Giữ nguyên điểm nhưng thang mới thấp hơn điểm đã chấm → 409
      await expect(
        service.update(teacherId, courseId, assignmentId, { maxScore: 50, rescale: false }),
      ).rejects.toThrow(/cao hơn thang điểm mới/);
      expect(prisma.gradeItem.update).not.toHaveBeenCalled();
    });

    it('should update both assignment and GradeItem.maxScore in transaction when maxScore changes', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      prisma.assignment.update.mockResolvedValue({
        ...baseAssignment,
        title: 'Bài tập cập nhật',
        maxScore: new Prisma.Decimal(20),
      });
      prisma.gradeItem.update.mockResolvedValue({
        id: gradeItemId,
        assignmentId,
        maxScore: new Prisma.Decimal(20),
      });

      const result = await service.update(teacherId, courseId, assignmentId, {
        title: 'Bài tập cập nhật',
        maxScore: 20,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.assignment.update).toHaveBeenCalledWith({
        where: { id: assignmentId },
        data: {
          title: 'Bài tập cập nhật',
          maxScore: new Prisma.Decimal(20),
        },
      });
      expect(prisma.gradeItem.update).toHaveBeenCalledWith({
        where: { assignmentId },
        data: { maxScore: new Prisma.Decimal(20) },
      });
      expect(result.maxScore).toBe('20.00');
    });

    it('should throw BadRequestException when updated dueAt <= openAt', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);

      await expect(
        service.update(teacherId, courseId, assignmentId, {
          dueAt: '2026-10-14T00:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('publish', () => {
    it('uses a supplied transaction and defers publication notifications', async () => {
      const notifications={notifyCourseStudents:vi.fn()};
      const tx={course:{findUnique:vi.fn().mockResolvedValue({status:'ACTIVE'})},assignment:{findUnique:vi.fn().mockResolvedValue(baseAssignment),update:vi.fn().mockResolvedValue({...baseAssignment,status:'PUBLISHED'})}};
      const withNotifications=new AssignmentService(prisma as unknown as PrismaService,notifications as unknown as NotificationService);
      await withNotifications.publish(courseId,assignmentId,tx as unknown as Prisma.TransactionClient);
      expect(tx.assignment.update).toHaveBeenCalledWith(expect.objectContaining({data:{status:'PUBLISHED',publishedAt:expect.any(Date)}}));
      expect(prisma.assignment.update).not.toHaveBeenCalled();expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    });
    it('should publish DRAFT assignment when dueAt > openAt', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      const publishedAt = new Date();
      prisma.assignment.update.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
        publishedAt,
      });

      const result = await service.publish(courseId, assignmentId);

      expect(prisma.assignment.update).toHaveBeenCalledWith({
        where: { id: assignmentId },
        data: {
          status: ActivityStatus.PUBLISHED,
          publishedAt: expect.any(Date),
        },
      });
      expect(result.status).toBe(ActivityStatus.PUBLISHED);
    });

    it('FR-EDU-102: xuất bản xong → báo ASSIGNMENT_NEW cho học viên của khóa học', async () => {
      const notifications = { notifyCourseStudents: vi.fn().mockResolvedValue(3) };
      const withNotifications = new AssignmentService(
        prisma as unknown as PrismaService,
        notifications as unknown as NotificationService,
      );
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      prisma.assignment.update.mockResolvedValue({ ...baseAssignment, status: ActivityStatus.PUBLISHED });

      await withNotifications.publish(courseId, assignmentId);

      expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(
        courseId,
        expect.objectContaining({
          type: 'ASSIGNMENT_NEW',
          title: `Bài tập mới: ${baseAssignment.title}`,
          targetType: 'ASSIGNMENT',
          targetId: assignmentId,
        }),
        prisma, // NC-A3: outbox cùng giao dịch công bố
      );
    });

    it('gia hạn bài đã đăng → cập nhật nội dung thông báo đã gửi và tạo thông báo MỚI "đổi lịch" (CS-31)', async () => {
      const notifications = { updateContent: vi.fn().mockResolvedValue(3), notifyCourseStudents: vi.fn(), notifyScheduleChanged: vi.fn().mockResolvedValue(3) };
      const withNotifications = new AssignmentService(
        prisma as unknown as PrismaService,
        notifications as unknown as NotificationService,
      );
      const newDue = new Date('2026-12-15T16:59:00.000Z');
      prisma.assignment.findUnique.mockResolvedValue({ ...baseAssignment, status: ActivityStatus.PUBLISHED });
      prisma.assignment.update.mockResolvedValue({ ...baseAssignment, status: ActivityStatus.PUBLISHED, dueAt: newDue });
      await withNotifications.update(teacherId, courseId, assignmentId, { dueAt: newDue.toISOString() });

      expect(notifications.updateContent).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ message: expect.stringContaining('Hạn nộp: 23:59, Thứ Ba 15/12/2026') }),
      );
      expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
      expect(notifications.notifyScheduleChanged).toHaveBeenCalledWith(
        expect.objectContaining({ targetType: 'ASSIGNMENT', targetId: assignmentId, changeKey: expect.stringContaining(newDue.toISOString()) }),
        prisma, // NC-A3: outbox cùng giao dịch cập nhật
      );
    });

    it('should throw BadRequestException (400) when publishing assignment with dueAt <= openAt', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        openAt: new Date('2026-10-20T10:00:00.000Z'),
        dueAt: new Date('2026-10-20T10:00:00.000Z'),
      });

      await expect(service.publish(courseId, assignmentId)).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.assignment.update).not.toHaveBeenCalled();
    });

    it('should throw ConflictException (409) when publishing non-DRAFT assignment', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
      });

      await expect(service.publish(courseId, assignmentId)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('close', () => {
    it('should close PUBLISHED assignment', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
      });
      prisma.assignment.update.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.CLOSED,
      });

      const result = await service.close(courseId, assignmentId);

      expect(prisma.assignment.update).toHaveBeenCalledWith({
        where: { id: assignmentId },
        data: { status: ActivityStatus.CLOSED },
      });
      expect(result.status).toBe(ActivityStatus.CLOSED);
    });

    it('should throw ConflictException (409) when closing DRAFT assignment', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);

      await expect(service.close(courseId, assignmentId)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.assignment.update).not.toHaveBeenCalled();
    });
  });

  describe('CS-02 / CS-03 / CS-04 / CS-05 / CS-10', () => {
    const extra = () => prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

    it('CS-02: rescale=true quy đổi điểm theo tỉ lệ, ghi lịch sử "Đổi thang điểm" trong cùng giao dịch', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      prisma.grade.findMany.mockResolvedValue([
        { id: 1n, gradeItemId, studentId, score: new Prisma.Decimal(8), feedback: null },
      ]);
      prisma.assignment.update.mockResolvedValue({ ...baseAssignment, maxScore: new Prisma.Decimal(100) });
      await service.update(teacherId, courseId, assignmentId, { maxScore: 100, rescale: true });
      expect(prisma.grade.update).toHaveBeenCalledWith({ where: { id: 1n }, data: { score: new Prisma.Decimal(80) } });
      expect(prisma.gradeHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ oldScore: new Prisma.Decimal(8), newScore: new Prisma.Decimal(80), reason: expect.stringMatching(/Đổi thang điểm/) }),
        }),
      );
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('CS-04: hạn chót nhận bài trễ phải ≥ hạn nộp; tắt nộp trễ thì bỏ hạn chót', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...baseAssignment, allowLateSubmission: true, cutoffAt: null });
      await expect(
        service.update(teacherId, courseId, assignmentId, { cutoffAt: '2026-10-19T00:00:00.000Z' }),
      ).rejects.toThrow('Hạn chót nhận bài trễ phải sau hoặc bằng hạn nộp');
      await expect(
        service.create(teacherId, courseId, {
          moduleId: '50', title: 'x', maxScore: 10, allowLateSubmission: true,
          openAt: '2026-10-15T08:00:00.000Z', dueAt: '2026-10-20T23:59:59.000Z', cutoffAt: '2026-10-20T00:00:00.000Z',
        }),
      ).rejects.toThrow('Hạn chót nhận bài trễ phải sau hoặc bằng hạn nộp');
    });

    it('CS-10: không xuất bản bài tập đã quá hạn nộp', async () => {
      vi.setSystemTime(new Date('2026-10-25T00:00:00.000Z'));
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      await expect(service.publish(courseId, assignmentId)).rejects.toThrow(/đã qua/);
      expect(prisma.assignment.update).not.toHaveBeenCalled();
    });

    it('CS-03: mở lại bài đã đóng; chỉ bài CLOSED mới mở lại được', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...baseAssignment, status: ActivityStatus.CLOSED });
      prisma.assignment.update.mockResolvedValue({ ...baseAssignment, status: ActivityStatus.PUBLISHED });
      const res = await service.reopen(teacherId, courseId, assignmentId);
      expect(res.status).toBe(ActivityStatus.PUBLISHED);
      prisma.assignment.findUnique.mockResolvedValue({ ...baseAssignment, status: ActivityStatus.PUBLISHED });
      await expect(service.reopen(teacherId, courseId, assignmentId)).rejects.toThrow(ConflictException);
    });

    it('NC-A5: xóa bài (kể cả đã có bài nộp) = chuyển vào thùng rác, không xóa cứng, giữ bài nộp / điểm', async () => {
      prisma.assignment.findUnique.mockResolvedValue(baseAssignment);
      Object.assign(extra().submission, { count: vi.fn().mockResolvedValue(2) });
      Object.assign(extra().assignment, {
        delete: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      });
      const res = await service.remove(teacherId, courseId, assignmentId);
      expect(res).toMatchObject({ deleted: true, trashed: true });
      expect(extra().assignment.delete).not.toHaveBeenCalled();
      expect(extra().assignment.updateMany).toHaveBeenCalledWith({
        where: { id: assignmentId, deletedAt: null },
        data: { deletedAt: expect.any(Date), deletedBy: teacherId },
      });
      expect(prisma.assignment.findUnique).toHaveBeenCalledWith({ where: { id: assignmentId, deletedAt: null } });

      // Sổ điểm đệm theo phiên bản: xóa (sau commit) → làm mới đệm sổ điểm của khóa
      const cache = { bumpVersion: vi.fn().mockResolvedValue(1) };
      const withCache = new AssignmentService(prisma as unknown as PrismaService, undefined, undefined, cache as never);
      await withCache.remove(teacherId, courseId, assignmentId);
      expect(cache.bumpVersion).toHaveBeenCalledWith(`gradebook:${courseId}`);

      // Bài đã ở thùng rác / vừa bị xóa song song → 404
      extra().assignment.updateMany.mockResolvedValue({ count: 0 });
      await expect(service.remove(teacherId, courseId, assignmentId)).rejects.toThrow(NotFoundException);
      prisma.assignment.findUnique.mockResolvedValue(null);
      await expect(service.findOne(courseId, assignmentId, { id: teacherId, role: UserRole.TEACHER })).rejects.toThrow(
        NotFoundException,
      );
    });

    it('CS-05: công bố điểm một lần; bài không bật công bố thủ công → 409', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...baseAssignment, manualGradeRelease: false });
      await expect(service.releaseGrades(teacherId, courseId, assignmentId)).rejects.toThrow(/không bật/);

      prisma.assignment.findUnique.mockResolvedValue({ ...baseAssignment, manualGradeRelease: true, gradesReleasedAt: null });
      Object.assign(extra().assignment, { updateMany: vi.fn().mockResolvedValue({ count: 1 }) });
      prisma.grade.count.mockResolvedValue(3);
      const res = await service.releaseGrades(teacherId, courseId, assignmentId);
      expect(res.releasedCount).toBe(3);
      expect(res.gradesReleasedAt).toBeInstanceOf(Date);
      expect(extra().assignment.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: assignmentId, gradesReleasedAt: null } }),
      );
    });

    it('CS-10: học viên không thấy mô tả trước giờ mở', async () => {
      prisma.assignment.findUnique.mockResolvedValue({
        ...baseAssignment,
        status: ActivityStatus.PUBLISHED,
        gradeItem: { id: gradeItemId },
      });
      prisma.submission.findUnique.mockResolvedValue(null);
      const res = await service.findOne(courseId, assignmentId, { id: studentId, role: UserRole.STUDENT });
      expect(res.description).toBeNull();
      expect((res as { descriptionHidden?: boolean }).descriptionHidden).toBe(true);
    });
  });
});
