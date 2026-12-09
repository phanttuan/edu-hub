import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { Archiver } from 'archiver';
import { SubmissionService, safeArchiveName } from './submission.service.js';
import type { PrismaService } from '../../database/prisma.service.js';
import type { CloudinaryService } from '../resource/cloudinary.service.js';
import type { ResourceUploadService } from '../resource/resource-upload.service.js';
import type { NotificationService } from '../notification/notification.service.js';
import {
  ActivityStatus,
  CourseStatus,
  SubmissionStatus,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';

const courseId = 1n;
const assignmentId = 100n;
const studentId = 20n;
const now = new Date('2026-10-15T10:00:00.000Z');

const student = { id: studentId, fullName: 'Trần Thị Mai', email: 's1@x.vn', avatarUrl: null };

const openAssignment = {
  id: assignmentId,
  courseId,
  title: 'Bài tập 1',
  maxScore: new Prisma.Decimal(10),
  status: ActivityStatus.PUBLISHED,
  openAt: new Date('2026-10-10T00:00:00.000Z'),
  dueAt: new Date('2026-10-20T23:59:00.000Z'),
  allowLateSubmission: false,
  allowTextSubmission: true,
  allowFileSubmission: true,
  course: { status: CourseStatus.ACTIVE },
};

const pastDueAssignment = { ...openAssignment, dueAt: new Date('2026-10-14T00:00:00.000Z') };

function submissionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 900n,
    assignmentId,
    studentId,
    status: SubmissionStatus.SUBMITTED,
    content: '<p>Bài làm</p>',
    isLate: false,
    submittedAt: now,
    updatedAt: now,
    resource: null,
    student,
    ...overrides,
  };
}

const tmpFile = (overrides: Partial<Express.Multer.File> = {}): Express.Multer.File =>
  ({
    originalname: 'bai-lam.pdf',
    mimetype: 'application/pdf',
    size: 1024,
    path: '',
    ...overrides,
  }) as Express.Multer.File;

describe('SubmissionService', () => {
  let service: SubmissionService;
  let prisma: {
    assignment: { findUnique: ReturnType<typeof vi.fn> };
    submission: {
      findUnique: ReturnType<typeof vi.fn>;
      findUniqueOrThrow: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    resource: { create: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
    enrollment: { findMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
    gradeItem: { findUnique: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
    grade: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
      count: ReturnType<typeof vi.fn>;
    };
    gradeHistory: { create: ReturnType<typeof vi.fn> };
    assignmentOverride: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let cloudinary: {
    uploadFile: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
    generateSignedUrl: ReturnType<typeof vi.fn>;
  };
  let uploads: {
    maxFileBytes: number;
    validateFile: ReturnType<typeof vi.fn>;
    assertSafeContent: ReturnType<typeof vi.fn>;
    buildPublicId: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);

    prisma = {
      assignment: { findUnique: vi.fn().mockResolvedValue(openAssignment) },
      submission: {
        findUnique: vi.fn().mockResolvedValue(null),
        findUniqueOrThrow: vi.fn().mockResolvedValue(submissionRow()),
        findMany: vi.fn().mockResolvedValue([]),
        upsert: vi.fn().mockResolvedValue({ id: 900n }),
        update: vi.fn().mockResolvedValue(undefined),
        delete: vi.fn().mockResolvedValue(undefined),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      resource: { create: vi.fn(), delete: vi.fn() },
      enrollment: {
        findMany: vi.fn().mockResolvedValue([]),
        // Mặc định học viên đang tham gia khóa học
        findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }),
      },
      gradeItem: { findUnique: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ id: 5n }) },
      grade: {
        findMany: vi.fn().mockResolvedValue([]),
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ id: 77n }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        delete: vi.fn().mockResolvedValue({ id: 77n }),
        count: vi.fn().mockResolvedValue(0),
      },
      gradeHistory: { create: vi.fn().mockResolvedValue({ id: 501n }) },
      assignmentOverride: { findUnique: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) },
      $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma)),
    };
    cloudinary = {
      uploadFile: vi.fn().mockResolvedValue({ storageKey: 'raw:classroom-hub/submissions/1/100/20/x.pdf' }),
      destroy: vi.fn().mockResolvedValue(undefined),
      generateSignedUrl: vi.fn().mockReturnValue({ url: 'https://cdn.example/x.pdf' }),
    };
    uploads = {
      maxFileBytes: 20 * 1024 * 1024,
      validateFile: vi.fn(),
      assertSafeContent: vi.fn().mockResolvedValue(undefined),
      buildPublicId: vi.fn().mockReturnValue('classroom-hub/submissions/1/100/20/x.pdf'),
    };

    service = new SubmissionService(
      prisma as unknown as PrismaService,
      cloudinary as unknown as CloudinaryService,
      uploads as unknown as ResourceUploadService,
    );
  });

  describe('computeWindow', () => {
    it('mở nộp bài trong khoảng openAt..dueAt', () => {
      const w = SubmissionService.computeWindow(openAssignment, now);
      expect(w).toMatchObject({ isPastDue: false, canSubmit: true, wouldBeLate: false, reason: null });
    });

    it('quá hạn và không cho nộp trễ → PAST_DUE', () => {
      const w = SubmissionService.computeWindow(pastDueAssignment, now);
      expect(w.canSubmit).toBe(false);
      expect(w.reason).toBe('PAST_DUE');
    });

    it('quá hạn nhưng cho phép nộp trễ → vẫn nộp được và bị đánh dấu trễ', () => {
      const w = SubmissionService.computeWindow({ ...pastDueAssignment, allowLateSubmission: true }, now);
      expect(w).toMatchObject({ isPastDue: true, canSubmit: true, wouldBeLate: true, reason: null });
    });

    it('chưa đến thời gian mở / đã đóng / khóa học lưu trữ / bản nháp', () => {
      expect(SubmissionService.computeWindow({ ...openAssignment, openAt: new Date('2026-10-16T00:00:00.000Z') }, now).reason).toBe('NOT_OPEN');
      expect(SubmissionService.computeWindow({ ...openAssignment, status: ActivityStatus.CLOSED }, now).reason).toBe('CLOSED');
      expect(SubmissionService.computeWindow({ ...openAssignment, course: { status: CourseStatus.ARCHIVED } }, now).reason).toBe('COURSE_ARCHIVED');
      expect(SubmissionService.computeWindow({ ...openAssignment, status: ActivityStatus.DRAFT }, now).reason).toBe('DRAFT');
    });
  });

  describe('CS-04 / CS-15: hạn chót và hạn riêng', () => {
    it('quá hạn chót nộp trễ → PAST_CUTOFF', () => {
      const w = SubmissionService.computeWindow(
        { ...pastDueAssignment, allowLateSubmission: true, cutoffAt: new Date('2026-10-15T00:00:00.000Z') },
        now,
      );
      expect(w.reason).toBe('PAST_CUTOFF');
      expect(w.canSubmit).toBe(false);
    });

    it('hạn riêng của học viên thay hạn chung (không trễ, không bị chặn)', () => {
      const w = SubmissionService.computeWindow(pastDueAssignment, now, {
        dueAt: new Date('2026-10-18T00:00:00.000Z'),
        cutoffAt: null,
      });
      expect(w).toMatchObject({ canSubmit: true, wouldBeLate: false, hasPersonalDeadline: true });
      expect(w.dueAt).toEqual(new Date('2026-10-18T00:00:00.000Z'));
    });

    it('nộp bài dùng hạn riêng; lần đầu ghi firstSubmittedAt; báo giáo viên (gộp theo giờ)', async () => {
      prisma.assignment.findUnique.mockResolvedValue(pastDueAssignment);
      prisma.assignmentOverride.findUnique.mockResolvedValue({ dueAt: new Date('2026-10-18T00:00:00.000Z'), cutoffAt: null });
      const notifications = { notifyCourseOwner: vi.fn().mockResolvedValue(1) };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      await withNotifications.upsert(courseId, assignmentId, studentId, { content: '<p>Bài</p>' });
      const arg = prisma.submission.upsert.mock.calls[0][0];
      expect(arg.create).toMatchObject({ isLate: false, firstSubmittedAt: now });
      expect(arg.update.firstSubmittedAt).toBeUndefined();
      expect(notifications.notifyCourseOwner).toHaveBeenCalledWith(
        courseId,
        expect.objectContaining({ type: 'SUBMISSION_NEW', targetType: 'ASSIGNMENT', targetId: assignmentId }),
      );
    });

    it('thông báo giáo viên lỗi → vẫn nộp bài thành công', async () => {
      const notifications = { notifyCourseOwner: vi.fn().mockRejectedValue(new Error('down')) };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      await expect(withNotifications.upsert(courseId, assignmentId, studentId, { content: '<p>Bài</p>' })).resolves.toBeTruthy();
    });

    it('CS-10: giáo viên nhập điểm khi chưa nộp → lý do GRADE_RECORDED', async () => {
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
      prisma.grade.findMany.mockResolvedValue([{ studentId, score: new Prisma.Decimal(7), feedback: null, gradedAt: now }]);
      const res = await service.getMySubmission(courseId, assignmentId, studentId);
      expect(res.window.reason).toBe('GRADE_RECORDED');
    });

    it('CS-05: công bố điểm thủ công chưa công bố → học viên không thấy điểm / nhận xét', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, manualGradeRelease: true, gradesReleasedAt: null });
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: SubmissionStatus.GRADED }));
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
      prisma.grade.findMany.mockResolvedValue([{ studentId, score: new Prisma.Decimal(7), feedback: '<p>NX</p>', gradedAt: now }]);
      const res = await service.getMySubmission(courseId, assignmentId, studentId);
      expect(res.grade).toBeNull();
      expect(res.gradeHidden).toBe(true);
      expect(res.submission?.score).toBeNull();
      expect(res.submission?.feedback).toBeNull();
    });
  });

  describe('NC-A8: nộp tệp đã tải thẳng (uploadId) và NC-A2: làm mới đệm sổ điểm', () => {
    const consumed = {
      storageKey: 'raw:classroom-hub/submissions/direct/x.pdf',
      fileName: 'bai-lam.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 2048n,
      url: 'https://cdn.example/x.pdf',
    };
    const make = (fileUploads?: unknown, cache?: unknown) =>
      new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        undefined,
        undefined,
        undefined,
        cache as never,
        fileUploads as never,
      );

    it('xác nhận tệp trong cùng giao dịch, không tải lại lên Cloudinary', async () => {
      const fileUploads = { consume: vi.fn().mockResolvedValue(consumed) };
      await make(fileUploads).upsert(courseId, assignmentId, studentId, { uploadId: 'up-1' });

      expect(fileUploads.consume).toHaveBeenCalledWith('up-1', studentId, 'submission-file', prisma);
      expect(cloudinary.uploadFile).not.toHaveBeenCalled();
      expect(prisma.resource.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ storageKey: consumed.storageKey, fileName: 'bai-lam.pdf', fileSizeBytes: 2048n }),
      });
    });

    it('kiểm tra quyền / thời hạn như luồng cũ trước khi xác nhận tệp', async () => {
      const fileUploads = { consume: vi.fn() };
      prisma.assignment.findUnique.mockResolvedValue(pastDueAssignment);
      await expect(make(fileUploads).upsert(courseId, assignmentId, studentId, { uploadId: 'up-1' })).rejects.toBeInstanceOf(
        ConflictException,
      );
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, allowFileSubmission: false });
      await expect(make(fileUploads).upsert(courseId, assignmentId, studentId, { uploadId: 'up-1' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(fileUploads.consume).not.toHaveBeenCalled();
    });

    it('không nhận cùng lúc tệp multipart và uploadId; chặn đuôi tệp nguy hiểm sau khi xác nhận', async () => {
      const fileUploads = { consume: vi.fn().mockResolvedValue({ ...consumed, fileName: 'virus.exe' }) };
      await expect(
        make(fileUploads).upsert(courseId, assignmentId, studentId, { uploadId: 'up-1' }, tmpFile()),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(make(fileUploads).upsert(courseId, assignmentId, studentId, { uploadId: 'up-1' })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(prisma.resource.create).not.toHaveBeenCalled();
    });

    it('nộp bài và chấm bài làm mới phiên bản đệm sổ điểm của khóa học', async () => {
      const cache = { bumpVersion: vi.fn().mockResolvedValue(1) };
      const svc = make(undefined, cache);
      await svc.upsert(courseId, assignmentId, studentId, { content: '<p>Bài</p>' });
      expect(cache.bumpVersion).toHaveBeenCalledWith('gradebook:1');

      cache.bumpVersion.mockClear();
      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      await svc.grade(courseId, assignmentId, 900n, 7n, { score: 8 });
      expect(cache.bumpVersion).toHaveBeenCalledWith('gradebook:1');
    });

    it('NC-A5: bài tập trong thùng rác → 404 khi nộp bài', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, deletedAt: new Date() });
      await expect(service.upsert(courseId, assignmentId, studentId, { content: '<p>Bài</p>' })).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('getMySubmission', () => {
    it('trả về null khi chưa nộp kèm cửa sổ nộp và quy tắc tệp', async () => {
      const res = await service.getMySubmission(courseId, assignmentId, studentId);
      expect(res.submission).toBeNull();
      expect(res.window.canSubmit).toBe(true);
      expect(res.rules.maxFileBytes).toBe(20 * 1024 * 1024);
      expect(res.rules.blockedExtensions).toContain('.exe');
    });

    it('bài nộp đã chấm → không cho sửa (GRADED) và kèm điểm', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: SubmissionStatus.GRADED }));
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
      prisma.grade.findMany.mockResolvedValue([
        { studentId, score: { toFixed: () => '8.50' }, feedback: '<p>Khá tốt</p>', gradedAt: now },
      ]);

      const res = await service.getMySubmission(courseId, assignmentId, studentId);
      expect(res.window).toMatchObject({ canSubmit: false, reason: 'GRADED' });
      expect(res.submission).toMatchObject({ score: '8.50', feedback: '<p>Khá tốt</p>', gradedAt: now });
    });

    it('học viên không xem được bài tập nháp', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, status: ActivityStatus.DRAFT });
      await expect(service.getMySubmission(courseId, assignmentId, studentId)).rejects.toThrow(ForbiddenException);
    });

    it('bài tập không thuộc khóa học → 404', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, courseId: 2n });
      await expect(service.getMySubmission(courseId, assignmentId, studentId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('upsert', () => {
    it('nộp bài làm văn bản: làm sạch HTML, submittedAt = hiện tại, không trễ', async () => {
      await service.upsert(courseId, assignmentId, studentId, {
        content: '<p>Bài làm <script>alert(1)</script><b>đậm</b></p>',
      });

      expect(prisma.submission.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            content: '<p>Bài làm <b>đậm</b></p>',
            isLate: false,
            submittedAt: now,
            status: SubmissionStatus.SUBMITTED,
          }),
        }),
      );
      expect(cloudinary.uploadFile).not.toHaveBeenCalled();
    });

    it('nộp sau hạn khi bài tập cho phép → isLate = true', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...pastDueAssignment, allowLateSubmission: true });
      await service.upsert(courseId, assignmentId, studentId, { content: '<p>Trễ</p>' });
      expect(prisma.submission.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ create: expect.objectContaining({ isLate: true }) }),
      );
    });

    it('nộp sau hạn khi KHÔNG cho phép nộp trễ → 409', async () => {
      prisma.assignment.findUnique.mockResolvedValue(pastDueAssignment);
      await expect(
        service.upsert(courseId, assignmentId, studentId, { content: '<p>Trễ</p>' }),
      ).rejects.toThrow(ConflictException);
      expect(prisma.submission.upsert).not.toHaveBeenCalled();
    });

    it('giáo viên tắt bài làm văn bản → chặn nội dung text ở backend', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, allowTextSubmission: false });
      await expect(
        service.upsert(courseId, assignmentId, studentId, { content: '<p>Văn bản</p>' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('giáo viên tắt đính kèm tệp → chặn tệp ở backend (và dọn tệp tạm)', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, allowFileSubmission: false });
      await expect(
        service.upsert(courseId, assignmentId, studentId, {}, tmpFile()),
      ).rejects.toThrow(BadRequestException);
      expect(cloudinary.uploadFile).not.toHaveBeenCalled();
    });

    it('bài nộp trống (không text, không tệp) → 400', async () => {
      await expect(
        service.upsert(courseId, assignmentId, studentId, { content: '<p>   </p>' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('nộp tệp: kiểm tra tệp, tải lên thư mục bài nộp (authenticated) rồi ghi Resource SUBMISSION', async () => {
      await service.upsert(courseId, assignmentId, studentId, {}, tmpFile());

      expect(uploads.validateFile).toHaveBeenCalled();
      expect(uploads.assertSafeContent).toHaveBeenCalled();
      expect(uploads.buildPublicId).toHaveBeenCalledWith(
        'classroom-hub/submissions/1/100/20',
        'bai-lam.pdf',
        true,
      );
      expect(cloudinary.uploadFile).toHaveBeenCalledWith(
        '',
        expect.objectContaining({ resourceType: 'raw', deliveryType: 'authenticated' }),
      );
      expect(prisma.resource.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          parentType: 'SUBMISSION',
          submissionId: 900n,
          uploadedBy: studentId,
          fileName: 'bai-lam.pdf',
          fileSizeBytes: 1024n,
        }),
      });
    });

    it('sửa bài nộp với tệp mới → xóa tệp cũ (DB + Cloudinary) sau khi lưu thành công', async () => {
      const oldResource = { id: 7n, storageKey: 'raw:old' };
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ resource: oldResource }));

      await service.upsert(courseId, assignmentId, studentId, {}, tmpFile());

      expect(prisma.resource.delete).toHaveBeenCalledWith({ where: { id: 7n } });
      expect(cloudinary.destroy).toHaveBeenCalledWith('raw:old');
    });

    it('sửa bài nộp chỉ gỡ tệp (removeFile) nhưng còn text → vẫn hợp lệ', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ resource: { id: 7n, storageKey: 'raw:old' } }));
      await service.upsert(courseId, assignmentId, studentId, { content: '<p>Giữ text</p>', removeFile: true });
      expect(prisma.resource.delete).toHaveBeenCalledWith({ where: { id: 7n } });
      expect(cloudinary.destroy).toHaveBeenCalledWith('raw:old');
    });

    it('gỡ tệp mà không còn text → 400 (bài nộp trống)', async () => {
      prisma.submission.findUnique.mockResolvedValue(
        submissionRow({ content: null, resource: { id: 7n, storageKey: 'raw:old' } }),
      );
      await expect(
        service.upsert(courseId, assignmentId, studentId, { removeFile: true }),
      ).rejects.toThrow(BadRequestException);
    });

    it('ghi DB lỗi sau khi upload → dọn tệp vừa tải lên Cloudinary', async () => {
      prisma.$transaction.mockRejectedValue(new Error('db down'));
      await expect(service.upsert(courseId, assignmentId, studentId, {}, tmpFile())).rejects.toThrow('db down');
      expect(cloudinary.destroy).toHaveBeenCalledWith('raw:classroom-hub/submissions/1/100/20/x.pdf');
    });

    it('bài nộp đã chấm → không cho sửa (409)', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: SubmissionStatus.GRADED }));
      await expect(
        service.upsert(courseId, assignmentId, studentId, { content: '<p>Sửa</p>' }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('remove', () => {
    it('xóa bài nộp và tệp trên Cloudinary', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ resource: { id: 7n, storageKey: 'raw:old' } }));
      await service.remove(courseId, assignmentId, studentId);
      // Xóa có điều kiện "chưa chấm" để không xóa bài vừa được chấm ngay trước đó
      expect(prisma.submission.deleteMany).toHaveBeenCalledWith({
        where: { id: 900n, status: { not: SubmissionStatus.GRADED } },
      });
      expect(cloudinary.destroy).toHaveBeenCalledWith('raw:old');
    });

    it('giáo viên chấm xong ngay trước lệnh xóa → 409, không xóa tệp', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ resource: { id: 7n, storageKey: 'raw:old' } }));
      prisma.submission.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.remove(courseId, assignmentId, studentId)).rejects.toThrow(ConflictException);
      expect(cloudinary.destroy).not.toHaveBeenCalled();
    });

    it('chưa nộp → 404; đã chấm → 409; hết hạn (không nộp trễ) → 409', async () => {
      await expect(service.remove(courseId, assignmentId, studentId)).rejects.toThrow(NotFoundException);

      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: SubmissionStatus.GRADED }));
      await expect(service.remove(courseId, assignmentId, studentId)).rejects.toThrow(ConflictException);

      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      prisma.assignment.findUnique.mockResolvedValue(pastDueAssignment);
      await expect(service.remove(courseId, assignmentId, studentId)).rejects.toThrow(ConflictException);
      expect(prisma.submission.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('grade', () => {
    const gradeInput = { score: 8.5, feedback: '<p>Tốt <script>x</script><b>lắm</b></p>' };

    beforeEach(() => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
    });

    it('không chấm bài của học viên đã bị gỡ khỏi khóa học', async () => {
      prisma.enrollment.findUnique.mockResolvedValueOnce({ status: 'REMOVED' });
      await expect(service.grade(courseId, assignmentId, 900n, 10n, gradeInput)).rejects.toThrow(/khôi phục học viên/);
      expect(prisma.grade.upsert).not.toHaveBeenCalled();
    });

    it('chấm lần đầu: upsert Grade, ghi GradeHistory (oldScore null), đặt bài nộp GRADED — trong transaction', async () => {
      await service.grade(courseId, assignmentId, 900n, 10n, gradeInput);

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.grade.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { uk_grades_grade_item_student: { gradeItemId: 5n, studentId } },
          create: expect.objectContaining({ feedback: '<p>Tốt <b>lắm</b></p>', gradedBy: 10n }),
        }),
      );
      const upsertArg = prisma.grade.upsert.mock.calls[0][0];
      expect(upsertArg.create.score.toFixed(2)).toBe('8.50');
      expect(prisma.gradeHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ gradeId: 77n, oldScore: null, actorId: 10n, reason: 'Chấm bài nộp' }),
      });
      expect(prisma.submission.update).toHaveBeenCalledWith({
        where: { id: 900n },
        data: { status: SubmissionStatus.GRADED },
      });
    });

    it('chấm xong → báo GRADE_POSTED riêng cho học viên, khóa sự kiện theo bản ghi lịch sử', async () => {
      const notifications = { createMany: vi.fn().mockResolvedValue(1), retract: vi.fn().mockResolvedValue(0) };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      await withNotifications.grade(courseId, assignmentId, 900n, 10n, gradeInput);

      expect(notifications.createMany).toHaveBeenCalledTimes(1);
      const arg = notifications.createMany.mock.calls[0][0];
      expect(arg).toMatchObject({
        recipientIds: [studentId],
        courseId,
        type: 'GRADE_POSTED',
        title: 'Đã có điểm: Bài tập 1',
        targetType: 'ASSIGNMENT',
        targetId: assignmentId,
      });
      expect(arg.message).toContain('Điểm của bạn: 8.5/10');
      expect(arg.message).toContain('Nhận xét: Tốt lắm');
    });

    it('lưu lại y nguyên điểm + nhận xét → không báo lại cho học viên (BR-EDU-211)', async () => {
      const notifications = { createMany: vi.fn().mockResolvedValue(1), retract: vi.fn().mockResolvedValue(0) };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      prisma.grade.findUnique.mockResolvedValue({ id: 77n, score: new Prisma.Decimal(8.5), feedback: '<p>Tốt <b>lắm</b></p>' });
      await withNotifications.grade(courseId, assignmentId, 900n, 10n, gradeInput);
      expect(notifications.createMany).not.toHaveBeenCalled();

      // Đổi điểm → có báo "Điểm đã được cập nhật"
      await withNotifications.grade(courseId, assignmentId, 900n, 10n, { score: 9 });
      expect(notifications.createMany).toHaveBeenCalledWith(expect.objectContaining({ title: 'Điểm đã được cập nhật: Bài tập 1' }));
    });

    it('CS-09: học viên nộp lại sau khi giáo viên mở bài → 409, không lưu điểm', async () => {
      await expect(
        service.grade(courseId, assignmentId, 900n, 10n, { score: 9, expectedSubmittedAt: '2026-10-15T09:00:00.000Z' }),
      ).rejects.toThrow(/vừa được học viên thay đổi/);
      expect(prisma.grade.upsert).not.toHaveBeenCalled();
      // Đúng phiên bản → lưu bình thường
      await service.grade(courseId, assignmentId, 900n, 10n, { score: 9, expectedSubmittedAt: now.toISOString() });
      expect(prisma.grade.upsert).toHaveBeenCalled();
    });

    it('CS-05: bài công bố điểm thủ công chưa công bố → chấm không gửi thông báo', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, manualGradeRelease: true, gradesReleasedAt: null });
      const notifications = { createMany: vi.fn(), retract: vi.fn() };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      await withNotifications.grade(courseId, assignmentId, 900n, 10n, { score: 9 });
      expect(notifications.createMany).not.toHaveBeenCalled();
    });

    it('CS-05: sửa điểm → thu hồi thông báo điểm cũ trước khi gửi thông báo mới', async () => {
      const notifications = { createMany: vi.fn().mockResolvedValue(1), retract: vi.fn().mockResolvedValue(1) };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      prisma.grade.findUnique.mockResolvedValue({ id: 77n, score: new Prisma.Decimal(7), feedback: null });
      await withNotifications.grade(courseId, assignmentId, 900n, 10n, { score: 8 });
      expect(notifications.retract).toHaveBeenCalledWith(
        expect.objectContaining({ recipientId: studentId, type: 'GRADE_POSTED', targetId: assignmentId }),
      );
      expect(notifications.retract.mock.invocationCallOrder[0]).toBeLessThan(notifications.createMany.mock.invocationCallOrder[0]);
    });

    it('chấm lại: lịch sử lưu điểm cũ, lý do "Chấm lại"', async () => {
      prisma.grade.findUnique.mockResolvedValue({ id: 77n, score: { toFixed: () => '6.00' }, feedback: 'cũ' });
      await service.grade(courseId, assignmentId, 900n, 10n, { score: 9 });
      expect(prisma.gradeHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ oldFeedback: 'cũ', reason: 'Chấm lại bài nộp' }),
      });
    });

    it('điểm vượt thang điểm hoặc âm → 400', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, maxScore: new Prisma.Decimal(10) });
      await expect(service.grade(courseId, assignmentId, 900n, 10n, { score: 10.5 })).rejects.toThrow(BadRequestException);
      await expect(service.grade(courseId, assignmentId, 900n, 10n, { score: -1 })).rejects.toThrow(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('bài nộp không thuộc bài tập → 404; khóa học lưu trữ → 409', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ assignmentId: 999n }));
      await expect(service.grade(courseId, assignmentId, 900n, 10n, { score: 5 })).rejects.toThrow(NotFoundException);

      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, course: { status: CourseStatus.ARCHIVED } });
      await expect(service.grade(courseId, assignmentId, 900n, 10n, { score: 5 })).rejects.toThrow(ConflictException);
    });

    it('tạo bù GradeItem nếu dữ liệu cũ thiếu', async () => {
      prisma.gradeItem.findUnique.mockResolvedValue(null);
      await service.grade(courseId, assignmentId, 900n, 10n, { score: 7 });
      expect(prisma.gradeItem.create).toHaveBeenCalled();
    });
  });

  describe('ungrade', () => {
    it('xóa điểm (giữ lịch sử "Bỏ chấm") và trả bài nộp về SUBMITTED; chưa chấm → 409', async () => {
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: SubmissionStatus.GRADED }));
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
      prisma.grade.findUnique.mockResolvedValue({ id: 77n, score: new Prisma.Decimal(8), feedback: '<p>ok</p>' });
      await service.ungrade(courseId, assignmentId, 900n, 10n);
      expect(prisma.gradeHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ gradeId: 77n, gradeItemId: 5n, studentId, newScore: null, actorId: 10n, reason: 'Bỏ chấm bài nộp' }),
      });
      expect(prisma.grade.delete).toHaveBeenCalledWith({ where: { id: 77n } });
      expect(prisma.submission.update).toHaveBeenCalledWith({ where: { id: 900n }, data: { status: SubmissionStatus.SUBMITTED } });

      prisma.submission.findUnique.mockResolvedValue(submissionRow());
      await expect(service.ungrade(courseId, assignmentId, 900n)).rejects.toThrow(ConflictException);
    });

    it('bỏ chấm → thu hồi thông báo "Đã có điểm" của đúng học viên cho bài tập này', async () => {
      const notifications = { retract: vi.fn().mockResolvedValue(1) };
      const withNotifications = new SubmissionService(
        prisma as unknown as PrismaService,
        cloudinary as unknown as CloudinaryService,
        uploads as unknown as ResourceUploadService,
        notifications as unknown as NotificationService,
      );
      prisma.submission.findUnique.mockResolvedValue(submissionRow({ status: SubmissionStatus.GRADED }));
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
      prisma.grade.findUnique.mockResolvedValue({ id: 77n, score: new Prisma.Decimal(8), feedback: null });

      await withNotifications.ungrade(courseId, assignmentId, 900n, 10n);

      expect(notifications.retract).toHaveBeenCalledWith({
        recipientId: studentId,
        type: 'GRADE_POSTED',
        targetType: 'ASSIGNMENT',
        targetId: assignmentId,
      });
    });
  });

  describe('listForTeacher (NC-A2: phân trang, lọc ở máy chủ)', () => {
    const s2 = { id: 21n, fullName: 'Lê Hoàng Nam', email: 's2@x.vn', avatarUrl: null };
    const s3 = { id: 22n, fullName: 'Võ Thanh Hà', email: 's3@x.vn', avatarUrl: null };
    let counts: {
      enrollment: ReturnType<typeof vi.fn>;
      submission: ReturnType<typeof vi.fn>;
      grade: ReturnType<typeof vi.fn>;
    };

    beforeEach(() => {
      counts = {
        // lần 1: tổng theo bộ lọc; lần 2: sĩ số
        enrollment: vi.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(3),
        // đã nộp, nộp trễ, đã nộp chưa có điểm
        submission: vi.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(1).mockResolvedValueOnce(2),
        grade: vi.fn().mockResolvedValue(0),
      };
      Object.assign(prisma.enrollment, { count: counts.enrollment });
      Object.assign(prisma.submission, { count: counts.submission });
      prisma.grade.count = counts.grade;
      prisma.gradeItem.findUnique.mockResolvedValue({ id: 5n });
    });

    it('trả { items, meta } theo học viên đang tham gia, số liệu cả lớp đếm bằng count', async () => {
      prisma.enrollment.findMany.mockResolvedValue([{ student }, { student: s2 }, { student: s3 }]);
      prisma.submission.findMany.mockResolvedValue([
        submissionRow(),
        submissionRow({ id: 901n, studentId: 21n, student: s2, isLate: true }),
      ]);

      const res = await service.listForTeacher(courseId, assignmentId);

      expect(res.summary).toEqual({ enrolled: 3, submitted: 2, notSubmitted: 1, late: 1, graded: 0, ungraded: 2 });
      expect(res.meta).toEqual({ total: 3, page: 1, limit: 20, totalPages: 1 });
      expect(res.items.map((r) => [r.student.fullName, r.submission?.isLate ?? null])).toEqual([
        ['Trần Thị Mai', false],
        ['Lê Hoàng Nam', true],
        ['Võ Thanh Hà', null],
      ]);
      // Chỉ tải bài nộp của học viên trong trang
      expect(prisma.submission.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { assignmentId, studentId: { in: [studentId, 21n, 22n] } } }),
      );
    });

    it('lọc "chưa chấm" + tìm kiếm + trang ở máy chủ (skip / take, thứ tự ổn định)', async () => {
      await service.listForTeacher(courseId, assignmentId, { filter: 'ungraded', search: ' mai ', page: 2, limit: 10 });

      const args = prisma.enrollment.findMany.mock.calls[0][0];
      expect(args).toMatchObject({ skip: 10, take: 10, orderBy: [{ student: { fullName: 'asc' } }, { studentId: 'asc' }] });
      expect(args.where).toEqual({
        courseId,
        status: 'ACTIVE',
        student: {
          AND: [
            { AND: [{ submissions: { some: { assignmentId } } }, { receivedGrades: { none: { gradeItemId: 5n } } }] },
            {
              OR: [
                { fullName: { contains: 'mai', mode: 'insensitive' } },
                { email: { contains: 'mai', mode: 'insensitive' } },
              ],
            },
          ],
        },
      });
      // Trang trống → không tải bài nộp / hạn riêng
      expect(prisma.submission.findMany).not.toHaveBeenCalled();
    });

    it('NC-A5: bài tập trong thùng rác → 404', async () => {
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, deletedAt: new Date() });
      await expect(service.listForTeacher(courseId, assignmentId)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('buildSubmissionsArchive', () => {
    /** Gom tên các mục đã ghi vào zip rồi chờ gói hoàn tất */
    const collectEntries = (archive: Archiver) =>
      new Promise<string[]>((resolve, reject) => {
        const names: string[] = [];
        archive.on('entry', (e) => names.push(e.name));
        archive.on('end', () => resolve(names));
        archive.on('error', (err) => reject(err));
        // Phải tiêu thụ stream thì archiver mới phát 'end'
        archive.resume();
      });

    beforeEach(() => {
      vi.useRealTimers();
      prisma.assignment.findUnique.mockResolvedValue({ ...openAssignment, title: 'Bài tập 1' });
    });

    it('NB-1: chỉ lấy bài nộp của học viên đang tham gia khóa học', async () => {
      const { archive, total } = await service.buildSubmissionsArchive(courseId, assignmentId);
      await collectEntries(archive);

      expect(total).toBe(0);

      expect(prisma.submission.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            assignmentId,
            student: { enrollments: { some: { courseId, status: 'ACTIVE' } } },
          },
        }),
      );
    });

    it('NB-2: ghi bai-lam.html cho bài có văn bản, tệp đính kèm cho bài có tệp, README thống kê', async () => {
      const s2 = { id: 21n, fullName: 'Lê Hoàng Nam', email: 's2@x.vn', avatarUrl: null };
      prisma.submission.findMany.mockResolvedValue([
        submissionRow({ content: '<p>Bài làm văn bản</p>' }),
        submissionRow({
          id: 901n,
          studentId: 21n,
          student: s2,
          content: null,
          isLate: true,
          resource: { id: 7n, fileName: 'bai.pdf', storageKey: 'raw:x/bai.pdf' },
        }),
      ]);
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(new Response('PDF', { status: 200 }));

      const { archive, total } = await service.buildSubmissionsArchive(courseId, assignmentId);
      const names = await collectEntries(archive);
      fetchSpy.mockRestore();

      expect(total).toBe(2);
      expect(names).toEqual(
        expect.arrayContaining([
          'Trần Thị Mai (s1@x.vn)/bai-lam.html',
          'Lê Hoàng Nam (s2@x.vn) [NOP TRE]/bai.pdf',
          'README.txt',
        ]),
      );
      // Bài chỉ có tệp → không sinh bai-lam.html
      expect(names).not.toContain('Lê Hoàng Nam (s2@x.vn) [NOP TRE]/bai-lam.html');
    });
  });
});

describe('safeArchiveName (tên mục trong gói zip)', () => {
  it('không để tên ".." / "." trỏ ra ngoài thư mục khi giải nén', () => {
    expect(safeArchiveName('..')).toBe('_');
    expect(safeArchiveName('.')).toBe('_');
    // Không còn dấu phân cách đường dẫn → ".." chỉ là ký tự thường trong tên một mục
    expect(safeArchiveName('../../etc/passwd')).toBe('_-..-etc-passwd');
    expect(safeArchiveName(String.raw`a\b/c`)).toBe('a-b-c');
    expect(safeArchiveName('.htaccess')).toBe('_htaccess');
  });

  it('giữ nguyên tên bình thường, thay ký tự cấm', () => {
    expect(safeArchiveName('Bài làm: phần 1?.docx')).toBe('Bài làm- phần 1-.docx');
    expect(safeArchiveName('   ')).toBe('_');
  });
});
