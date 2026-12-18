import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  CourseStatus,
  GradeCategory,
  GradingMethod,
  UserRole,
} from '../../generated/prisma/enums.js';
import { GradebookService } from './gradebook.service.js';

describe('GradebookService', () => {
  let service: GradebookService;
  let prisma: any;

  const ownerViewer = { id: 10n, role: UserRole.TEACHER };
  const otherTeacherViewer = { id: 99n, role: UserRole.TEACHER };
  const studentViewer = { id: 50n, role: UserRole.STUDENT };
  const adminViewer = { id: 1n, role: UserRole.ADMIN };

  beforeEach(() => {
    prisma = {
      course: {
        findUnique: vi.fn(),
      },
      gradeConfig: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
      enrollment: {
        findMany: vi.fn(),
      },
      gradeItem: {
        findMany: vi.fn(),
      },
      grade: {
        findMany: vi.fn(),
      },
      assignmentOverride: { findMany: vi.fn().mockResolvedValue([]) },
      quizOverride: { findMany: vi.fn().mockResolvedValue([]) },
      submission: { findMany: vi.fn().mockResolvedValue([]) },
      gradeHistory: { findMany: vi.fn().mockResolvedValue([]) },
    };
    service = new GradebookService(prisma);
  });

  describe('IDOR & Authorization (strictly course-owning TEACHER -> else 404)', () => {
    it('throws 404 when course does not exist', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(service.getGradebook(1n, ownerViewer)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws 404 when another TEACHER accesses the course (IDOR -> 404)', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      await expect(
        service.getGradebook(1n, otherTeacherViewer),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws 404 when STUDENT or ADMIN accesses teacher gradebook endpoints', async () => {
      const course = {
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      };
      prisma.course.findUnique.mockResolvedValue(course);
      await expect(service.getGradebook(1n, studentViewer)).rejects.toThrow(
        NotFoundException,
      );
      await expect(service.assertTeacherOwnerOr404(1n, adminViewer)).rejects.toThrow(NotFoundException);
    });

    it('admin chỉ được xem: thao tác đọc (allowAdminView) qua được, thao tác ghi vẫn 404', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 999n,
        name: 'Lập trình Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      await expect(
        service.assertTeacherOwnerOr404(1n, adminViewer, { allowAdminView: true }),
      ).resolves.toMatchObject({ id: 1n });
      await expect(
        service.updateGradeConfig(1n, adminViewer, { assignmentWeight: 50, quizWeight: 50 } as never),
      ).rejects.toThrow(NotFoundException);
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(
        service.assertTeacherOwnerOr404(1n, adminViewer, { allowAdminView: true }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('getGradeConfig & updateGradeConfig', () => {
    it('returns default 50.00 / 50.00 when GradeConfig row does not exist yet', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      prisma.gradeConfig.findUnique.mockResolvedValue(null);

      const res = await service.getGradeConfig(1n, ownerViewer);
      expect(res).toEqual({
        courseId: '1',
        assignmentWeight: '50.00',
        quizWeight: '50.00',
        missingAsZero: false,
        aggregation: 'MEAN_OF_PERCENT',
        isDefault: true,
        updatedAt: null,
      });
    });

    it('rejects updateGradeConfig when weights do not sum to 100', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });

      await expect(
        service.updateGradeConfig(1n, ownerViewer, {
          assignmentWeight: 40,
          quizWeight: 50,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.gradeConfig.upsert).not.toHaveBeenCalled();
    });

    it('rejects updateGradeConfig with 409 Conflict when course is ARCHIVED', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ARCHIVED,
      });

      await expect(
        service.updateGradeConfig(1n, ownerViewer, {
          assignmentWeight: 40,
          quizWeight: 60,
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('upserts GradeConfig using Prisma.Decimal when valid', async () => {
      const now = new Date('2026-10-26T08:00:00Z');
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      prisma.gradeConfig.upsert.mockResolvedValue({
        id: 5n,
        courseId: 1n,
        assignmentWeight: new Prisma.Decimal('35.50'),
        quizWeight: new Prisma.Decimal('64.50'),
        updatedAt: now,
      });

      const res = await service.updateGradeConfig(1n, ownerViewer, {
        assignmentWeight: 35.5,
        quizWeight: 64.5,
      });

      expect(prisma.gradeConfig.upsert).toHaveBeenCalledOnce();
      expect(res).toEqual({
        courseId: '1',
        assignmentWeight: '35.50',
        quizWeight: '64.50',
        isDefault: false,
        updatedAt: now,
      });
    });
  });

  describe('getGradebook matrix', () => {
    it('excludes DRAFT GradeItems and computes student matrix accurately', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      prisma.gradeConfig.findUnique.mockResolvedValue({
        id: 1n,
        courseId: 1n,
        assignmentWeight: new Prisma.Decimal('40.00'),
        quizWeight: new Prisma.Decimal('60.00'),
        updatedAt: new Date('2026-10-25T00:00:00Z'),
      });
      prisma.enrollment.findMany.mockResolvedValue([
        {
          joinedAt: new Date('2026-10-01T00:00:00Z'),
          student: {
            id: 101n,
            fullName: 'Sam Student',
            email: 'student@moodle.a',
            avatarUrl: null,
          },
        },
      ]);
      prisma.gradeItem.findMany.mockResolvedValue([
        {
          id: 10n,
          courseId: 1n,
          category: GradeCategory.ASSIGNMENT,
          assignmentId: 5n,
          quizId: null,
          maxScore: new Prisma.Decimal('10.00'),
          createdAt: new Date('2026-10-10T00:00:00Z'),
          assignment: {
            id: 5n,
            title: 'Assignment Published',
            status: ActivityStatus.PUBLISHED,
            dueAt: new Date('2026-10-20T00:00:00Z'),
          },
          quiz: null,
        },
        {
          id: 11n,
          courseId: 1n,
          category: GradeCategory.QUIZ,
          assignmentId: null,
          quizId: 6n,
          maxScore: new Prisma.Decimal('0.00'),
          createdAt: new Date('2026-10-11T00:00:00Z'),
          assignment: null,
          quiz: {
            id: 6n,
            title: 'Draft Quiz',
            status: ActivityStatus.DRAFT,
            dueAt: new Date('2026-10-21T00:00:00Z'),
          },
        },
      ]);
      prisma.grade.findMany.mockResolvedValue([
        {
          gradeItemId: 10n,
          studentId: 101n,
          score: new Prisma.Decimal('8.50'),
          gradingMethod: GradingMethod.MANUAL,
          gradedAt: new Date('2026-10-15T00:00:00Z'),
        },
      ]);

      const matrix = await service.getGradebook(1n, ownerViewer);

      // Draft quiz item (id 11) must be excluded
      expect(matrix.items).toHaveLength(1);
      expect(matrix.items[0].id).toBe('10');
      expect(matrix.rows[0].assignmentAvg).toBe('8.50');
      expect(matrix.rows[0].quizAvg).toBeNull();
      expect(matrix.rows[0].finalScore).toBe('8.50');
      expect(matrix.rows[0].weightNormalized).toBe(true);
    });

    it('CS-05: học viên không thấy điểm bài tập chưa công bố, kể cả trong điểm tổng kết; lịch sử chỉ có điểm (CS-06)', async () => {
      prisma.enrollment.findUnique = vi.fn().mockResolvedValue({
        status: 'ACTIVE',
        course: { id: 1n, name: 'Web', courseCode: 'WEB301', status: CourseStatus.ACTIVE, owner: { fullName: 'GV' } },
      });
      prisma.gradeConfig.findUnique.mockResolvedValue(null);
      prisma.enrollment.findMany.mockResolvedValue([
        { joinedAt: new Date('2026-10-01T00:00:00Z'), student: { id: 50n, fullName: 'HV', email: 'hv@x.vn', avatarUrl: null } },
      ]);
      const item = (id: bigint, sourceId: bigint, hidden: boolean) => ({
        id,
        courseId: 1n,
        category: GradeCategory.ASSIGNMENT,
        maxScore: new Prisma.Decimal('10.00'),
        assignment: {
          id: sourceId,
          title: `BT ${sourceId}`,
          status: ActivityStatus.PUBLISHED,
          dueAt: new Date('2026-10-20T00:00:00Z'),
          orderIndex: Number(sourceId),
          manualGradeRelease: hidden,
          gradesReleasedAt: null,
          module: { orderIndex: 1 },
        },
        quiz: null,
      });
      prisma.gradeItem.findMany.mockResolvedValue([item(10n, 5n, false), item(11n, 6n, true)]);
      prisma.grade.findMany.mockImplementation(async (args: { where: { studentId?: unknown } }) => {
        const rows = [
          { id: 1n, gradeItemId: 10n, studentId: 50n, score: new Prisma.Decimal('6.00'), feedback: null, gradingMethod: GradingMethod.MANUAL, gradedAt: new Date(), gradedBy: 10n, grader: { fullName: 'GV' } },
          { id: 2n, gradeItemId: 11n, studentId: 50n, score: new Prisma.Decimal('10.00'), feedback: '<p>bí mật</p>', gradingMethod: GradingMethod.MANUAL, gradedAt: new Date(), gradedBy: 10n, grader: { fullName: 'GV' } },
        ];
        const ids = (args.where as { gradeItemId?: { in: bigint[] } }).gradeItemId?.in;
        return ids ? rows.filter((r) => ids.includes(r.gradeItemId)) : rows;
      });
      prisma.gradeHistory.findMany.mockResolvedValue([
        { id: 7n, gradeItemId: 10n, oldScore: new Prisma.Decimal('5.00'), newScore: new Prisma.Decimal('6.00'), changedAt: new Date() },
      ]);

      const res = await service.getMyCourseGrades(1n, studentViewer);
      const hidden = res.items.find((i) => i.id === '11')!;
      expect(hidden.gradeHidden).toBe(true);
      expect(hidden.grade).toBeNull();
      expect(res.summary.finalScore).toBe('6.00');
      const visible = res.items.find((i) => i.id === '10')!;
      expect(visible.history[0]).toEqual({ id: '7', oldScore: '5.00', newScore: '6.00', changedAt: expect.any(Date) });
    });
  });

  describe('xóa điểm sửa tay của đề kiểm tra → báo điểm tự chấm được khôi phục', () => {
    function setupDelete(restored: boolean) {
      const db = {
        course: { findUnique: vi.fn().mockResolvedValue({ id: 1n, ownerId: 10n, status: CourseStatus.ACTIVE }) },
        gradeItem: {
          findUnique: vi.fn().mockResolvedValue({
            id: 7n,
            courseId: 1n,
            maxScore: new Prisma.Decimal(10),
            assignment: null,
            quiz: { id: 100n, title: 'Đề giữa kỳ', status: ActivityStatus.PUBLISHED, dueAt: new Date(), deletedAt: null },
          }),
        },
        enrollment: {
          findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE', student: { id: 50n, fullName: 'An', role: UserRole.STUDENT } }),
        },
        grade: {
          findUnique: vi.fn().mockResolvedValue({ id: 3n, score: new Prisma.Decimal(9), feedback: null }),
          delete: vi.fn(),
        },
        gradeHistory: { create: vi.fn() },
        $transaction: vi.fn(),
      };
      db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
      const quizGradeSync = {
        syncStudentGrade: vi.fn(async (_quizId: bigint, studentId: bigint, _tx: unknown, options: any) => {
          if (restored) {
            options.changes.posted.push({
              studentId,
              gradeHistoryId: 901n,
              score: new Prisma.Decimal(7),
              maxScore: new Prisma.Decimal(10),
              isUpdate: false,
            });
          }
          return restored ? 4n : null;
        }),
        notifyGradeChanges: vi.fn(),
      };
      const notifications = { retract: vi.fn(), createMany: vi.fn() };
      const svc = new GradebookService(db as any, quizGradeSync as any, notifications as any);
      vi.spyOn(svc, 'getGradeHistory').mockResolvedValue({} as never);
      return { svc, quizGradeSync, notifications };
    }

    it('thu hồi thông báo điểm sửa tay rồi báo điểm tự chấm', async () => {
      const { svc, quizGradeSync, notifications } = setupDelete(true);
      await svc.deleteGrade(1n, ownerViewer, 7n, 50n);

      expect(notifications.retract).toHaveBeenCalledWith(expect.objectContaining({ recipientId: 50n, targetId: 100n }));
      expect(quizGradeSync.notifyGradeChanges).toHaveBeenCalledWith(
        { id: 100n, title: 'Đề giữa kỳ', status: ActivityStatus.PUBLISHED, dueAt: expect.any(Date), deletedAt: null, courseId: 1n },
        { posted: [expect.objectContaining({ studentId: 50n, gradeHistoryId: 901n })], removed: [] },
      );
    });

    it('học viên chưa có lượt làm nào → chỉ thu hồi, không báo điểm', async () => {
      const { svc, quizGradeSync, notifications } = setupDelete(false);
      await svc.deleteGrade(1n, ownerViewer, 7n, 50n);

      expect(notifications.retract).toHaveBeenCalled();
      expect(quizGradeSync.notifyGradeChanges).not.toHaveBeenCalled();
    });
  });
});
