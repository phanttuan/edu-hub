import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { rm } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import archiver from 'archiver';
import { PrismaService } from '../../database/prisma.service.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';
import { NotificationService } from '../notification/notification.service.js';
import {
  NotificationEventSeed,
  NotificationTarget,
  buildNotificationEventKey,
} from '../notification/notification.constants.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import {
  isAssignmentGradeHidden,
  postGradeNotification,
  retractGradeNotification,
} from '../gradebook/grade-visibility.js';
import { effectiveDeadline } from '../assignment/assignment-deadline.js';
import {
  BLOCKED_EXTENSIONS,
  ResourceUploadService,
  decodeOriginalName,
} from '../resource/resource-upload.service.js';
import {
  htmlToPlainText,
  sanitizeRichHtml,
} from '../learning-content/utils/html-sanitizer.js';
import {
  ActivityStatus,
  ActorType,
  CourseStatus,
  EnrollmentStatus,
  GradeCategory,
  GradingMethod,
  NotificationType,
  ResourceParent,
  SubmissionStatus,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { UpsertSubmissionDto } from './dto/upsert-submission.dto.js';
import type { GradeSubmissionDto } from './dto/grade-submission.dto.js';

/** Lý do học viên chưa thể nộp / sửa bài vào lúc này */
export type SubmissionBlockReason =
  | 'DRAFT'
  | 'CLOSED'
  | 'NOT_OPEN'
  | 'PAST_DUE'
  | 'PAST_CUTOFF'
  | 'COURSE_ARCHIVED'
  | 'COURSE_CLOSED'
  | 'GRADED'
  | 'GRADE_RECORDED';

export interface SubmissionWindow {
  /** Đã qua hạn nộp (hạn hiệu lực của học viên) */
  isPastDue: boolean;
  /** Học viên có thể nộp / sửa / loại bỏ bài vào lúc này */
  canSubmit: boolean;
  /** Nộp lúc này sẽ bị đánh dấu "Nộp trễ" */
  wouldBeLate: boolean;
  reason: SubmissionBlockReason | null;
  /** Hạn nộp hiệu lực (gồm hạn riêng của học viên — CS-15) */
  dueAt: Date;
  /** Hạn chót nhận bài trễ hiệu lực (CS-04); null = nhận tới khi giáo viên đóng bài */
  cutoffAt: Date | null;
  /** Học viên có hạn riêng do giáo viên đặt */
  hasPersonalDeadline: boolean;
}

const BLOCK_MESSAGES: Record<SubmissionBlockReason, string> = {
  DRAFT: 'Bài tập chưa được xuất bản',
  CLOSED: 'Giáo viên đã đóng bài tập, không nhận bài nộp nữa',
  NOT_OPEN: 'Bài tập chưa đến thời gian mở nộp bài',
  PAST_DUE: 'Đã quá hạn nộp bài và bài tập này không cho phép nộp trễ',
  PAST_CUTOFF: 'Đã qua hạn chót nhận bài nộp trễ',
  COURSE_ARCHIVED: 'Khóa học đã lưu trữ (chỉ đọc), không thể nộp bài',
  COURSE_CLOSED: 'Khóa học đã kết thúc, không thể nộp bài',
  GRADED: 'Bài nộp đã được chấm điểm, không thể thay đổi',
  // CS-10: giáo viên nhập điểm trong sổ điểm khi học viên chưa nộp (nộp giấy, miễn nộp…)
  GRADE_RECORDED: 'Giáo viên đã ghi điểm cho bài tập này nên không nhận bài nộp trực tuyến nữa',
};

/** Thời gian giữ khóa chống nộp đôi — đủ cho tải tệp lớn lên kho lưu trữ */
const SUBMIT_LOCK_TTL_MS = 120_000;
const SUBMISSION_CHANGED_MESSAGE =
  'Bài nộp vừa được học viên thay đổi sau khi bạn mở. Hãy tải lại trang để xem bản mới trước khi chấm.';

type DeadlineOverride ={ dueAt: Date | null; cutoffAt: Date | null } | null | undefined;

type AssignmentForSubmission = Prisma.AssignmentGetPayload<{
  include: { course: { select: { status: true } } };
}>;

type SubmissionWithRelations = Prisma.SubmissionGetPayload<{
  include: {
    resource: true;
    student: { select: { id: true; fullName: true; email: true; avatarUrl: true } };
  };
}>;

const studentSelect = { id: true, fullName: true, email: true, avatarUrl: true } as const;

/**
 * Học viên xem / nộp / sửa / loại bỏ bài nộp; giáo viên xem danh sách bài nộp.
 * Quy ước lưu tệp (đồng bộ ResourceUploadService):
 *  - 1 bài nộp tối đa 1 tệp (nhiều tệp → nén .zip), tệp mới thay thế tệp cũ
 *  - public_id: `classroom-hub/submissions/<courseId>/<assignmentId>/<studentId>/<thời gian>-<ngẫu nhiên>-<tên>`
 *  - delivery `authenticated`: chỉ tải qua signed URL có hạn (ResourceService kiểm tra quyền)
 */
@Injectable()
export class SubmissionService {
  private readonly logger = new Logger(SubmissionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly uploads: ResourceUploadService,
    // Tùy chọn để unit test không phải truyền thêm
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly locks?: RedisLockService,
    @Optional() private readonly audit?: AuditLogService,
  ) {}

  /** Quy tắc tệp nộp — trả về cho frontend hiển thị và kiểm tra sớm trước khi tải lên */
  getFileRules() {
    return {
      maxFileBytes: this.uploads.maxFileBytes,
      blockedExtensions: [...BLOCKED_EXTENSIONS],
    };
  }

  /**
   * Cửa sổ nộp bài của một bài tập tại thời điểm `now` (chưa xét bài nộp đã chấm).
   * `override`: hạn riêng của học viên (CS-15); hạn chót nộp trễ `cutoffAt` (CS-04).
   */
  static computeWindow(
    assignment: Pick<AssignmentForSubmission, 'status' | 'openAt' | 'dueAt' | 'allowLateSubmission'> & {
      cutoffAt?: Date | null;
      course?: { status: CourseStatus } | null;
    },
    now = new Date(),
    override?: DeadlineOverride,
  ): SubmissionWindow {
    const deadline = effectiveDeadline(assignment, override);
    const isPastDue = now > deadline.dueAt;
    let reason: SubmissionBlockReason | null = null;
    if (assignment.status === ActivityStatus.DRAFT) reason = 'DRAFT';
    else if (assignment.course?.status === CourseStatus.ARCHIVED) reason = 'COURSE_ARCHIVED';
    else if (assignment.course?.status === CourseStatus.CLOSED) reason = 'COURSE_CLOSED';
    else if (assignment.status === ActivityStatus.CLOSED) reason = 'CLOSED';
    else if (now < assignment.openAt) reason = 'NOT_OPEN';
    else if (isPastDue && !assignment.allowLateSubmission) reason = 'PAST_DUE';
    else if (deadline.cutoffAt && now > deadline.cutoffAt) reason = 'PAST_CUTOFF';

    return {
      isPastDue,
      canSubmit: reason === null,
      wouldBeLate: reason === null && isPastDue,
      reason,
      dueAt: deadline.dueAt,
      cutoffAt: deadline.cutoffAt,
      hasPersonalDeadline: deadline.hasOverride,
    };
  }

  /** Hạn riêng (nếu có) của một học viên cho bài tập */
  private findOverride(db: Prisma.TransactionClient | PrismaService, assignmentId: bigint, studentId: bigint) {
    return db.assignmentOverride.findUnique({
      where: { uk_assignment_overrides_assignment_student: { assignmentId, studentId } },
      select: { dueAt: true, cutoffAt: true },
    });
  }

  /** Học viên đã có điểm cho bài tập này trong sổ điểm (chấm bài nộp hoặc nhập thẳng, vd. nộp giấy) */
  private async hasGrade(db: Prisma.TransactionClient | PrismaService, assignmentId: bigint, studentId: bigint) {
    const gradeItem = await db.gradeItem.findUnique({ where: { assignmentId }, select: { id: true } });
    if (!gradeItem) return false;
    return (await db.grade.count({ where: { gradeItemId: gradeItem.id, studentId } })) > 0;
  }

  private async loadAssignment(courseId: bigint, assignmentId: bigint) {
    const assignment = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { course: { select: { status: true } } },
    });
    if (!assignment || assignment.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }
    return assignment;
  }

  private async findMySubmission(assignmentId: bigint, studentId: bigint) {
    return this.prisma.submission.findUnique({
      where: { uk_submissions_assignment_student: { assignmentId, studentId } },
      include: { resource: true, student: { select: studentSelect } },
    });
  }

  /** Điểm + nhận xét đã chấm (nếu có) của từng học viên cho bài tập — lấy từ Grade qua GradeItem */
  private async loadGrades(assignmentId: bigint, studentIds: bigint[]) {
    const grades = new Map<bigint, GradeSummary>();
    if (!studentIds.length) return grades;
    const gradeItem = await this.prisma.gradeItem.findUnique({
      where: { assignmentId },
      select: { id: true },
    });
    if (!gradeItem) return grades;
    const rows = await this.prisma.grade.findMany({
      where: { gradeItemId: gradeItem.id, studentId: { in: studentIds } },
      select: { studentId: true, score: true, feedback: true, gradedAt: true },
    });
    for (const g of rows) {
      grades.set(g.studentId, {
        score: g.score.toFixed(2),
        feedback: g.feedback,
        gradedAt: g.gradedAt,
      });
    }
    return grades;
  }

  private formatSubmission(s: SubmissionWithRelations, grade: GradeSummary | null = null) {
    return {
      id: s.id.toString(),
      assignmentId: s.assignmentId.toString(),
      studentId: s.studentId.toString(),
      student: {
        id: s.student.id.toString(),
        fullName: s.student.fullName,
        email: s.student.email,
        avatarUrl: s.student.avatarUrl,
      },
      status: s.status,
      content: s.content,
      isLate: s.isLate,
      submittedAt: s.submittedAt,
      // CS-10: thời điểm nộp lần đầu được giữ khi học viên sửa bài
      firstSubmittedAt: s.firstSubmittedAt ?? s.submittedAt,
      updatedAt: s.updatedAt,
      score: grade?.score ?? null,
      feedback: grade?.feedback ?? null,
      gradedAt: grade?.gradedAt ?? null,
      file: s.resource
        ? {
            id: s.resource.id.toString(),
            fileName: s.resource.fileName,
            fileSizeBytes: s.resource.fileSizeBytes.toString(),
            mimeType: s.resource.mimeType,
            createdAt: s.resource.createdAt,
          }
        : null,
    };
  }

  // ===========================================================================
  // HỌC VIÊN
  // ===========================================================================

  /** Bài nộp của chính học viên + cửa sổ nộp + quy tắc tệp (trang chi tiết bài tập) */
  async getMySubmission(courseId: bigint, assignmentId: bigint, studentId: bigint) {
    const assignment = await this.loadAssignment(courseId, assignmentId);
    if (assignment.status === ActivityStatus.DRAFT) {
      throw new ForbiddenException('Học viên không có quyền xem bài tập đang ở trạng thái nháp');
    }
    const submission = await this.findMySubmission(assignmentId, studentId);
    const override = await this.findOverride(this.prisma, assignmentId, studentId);
    const window = SubmissionService.computeWindow(assignment, new Date(), override);
    // Luôn nạp điểm: giáo viên có thể nhập điểm trong sổ điểm dù học viên chưa nộp bài (nộp giấy, làm bù...)
    const grades = await this.loadGrades(assignmentId, [studentId]);
    const storedGrade = grades.get(studentId) ?? null;
    // Đã có điểm (chấm bài nộp hoặc nhập thẳng trong sổ điểm) → không nộp / sửa bài nữa, tránh điểm lệch bài làm
    if (submission?.status === SubmissionStatus.GRADED || storedGrade) {
      window.canSubmit = false;
      window.wouldBeLate = false;
      // CS-10: chưa nộp mà giáo viên nhập điểm thẳng → không nói "bài nộp đã được chấm"
      window.reason = submission ? 'GRADED' : 'GRADE_RECORDED';
    }
    // CS-05: công bố điểm thủ công chưa công bố → học viên chưa thấy điểm / nhận xét
    const gradeHidden = isAssignmentGradeHidden(assignment) && storedGrade !== null;
    const grade = gradeHidden ? null : storedGrade;

    return {
      submission: submission ? this.formatSubmission(submission, grade) : null,
      /** Điểm ghi sổ của học viên cho bài tập — có thể tồn tại khi chưa có bài nộp */
      grade,
      /** Đã chấm nhưng giáo viên chưa công bố điểm */
      gradeHidden,
      window,
      rules: this.getFileRules(),
      serverTime: new Date(),
    };
  }

  /**
   * Nộp bài lần đầu hoặc chỉnh sửa bài nộp (upsert — không tạo bản ghi trùng).
   * Mỗi lần lưu, thời gian nộp được cập nhật thành thời điểm hiện tại và tính lại cờ nộp trễ.
   */
  async upsert(
    courseId: bigint,
    assignmentId: bigint,
    studentId: bigint,
    dto: UpsertSubmissionDto,
    file?: Express.Multer.File,
  ) {
    try {
      const store = () => this.storeSubmission(courseId, assignmentId, studentId, dto, file);
      // CS-10: bấm nộp hai lần (kèm tệp) → hai yêu cầu chạy song song tạo trùng Resource (lỗi 500).
      // Khóa theo (bài tập, học viên): yêu cầu thứ hai nhận 409 rõ ràng.
      if (!this.locks) return await store();
      return await this.locks.withLock(`submission:${assignmentId}:${studentId}`, SUBMIT_LOCK_TTL_MS, store, () => {
        throw new ConflictException('Bài nộp đang được lưu, vui lòng đợi lần nộp trước hoàn tất');
      });
    } finally {
      if (file?.path) await rm(file.path, { force: true }).catch(() => undefined);
    }
  }

  private async storeSubmission(
    courseId: bigint,
    assignmentId: bigint,
    studentId: bigint,
    dto: UpsertSubmissionDto,
    file?: Express.Multer.File,
  ) {
    const assignment = await this.loadAssignment(courseId, assignmentId);
    const now = new Date();
    const override = await this.findOverride(this.prisma, assignmentId, studentId);
    const window = SubmissionService.computeWindow(assignment, now, override);
    if (!window.canSubmit) {
      if (window.reason === 'DRAFT') throw new ForbiddenException(BLOCK_MESSAGES.DRAFT);
      throw new ConflictException(BLOCK_MESSAGES[window.reason!]);
    }

    const existing = await this.findMySubmission(assignmentId, studentId);
    // Chặn sớm (trước khi tải tệp lên Cloudinary): đã chấm bài nộp hoặc đã có điểm nhập thẳng trong sổ điểm
    if (existing?.status === SubmissionStatus.GRADED) throw new ConflictException(BLOCK_MESSAGES.GRADED);
    if (await this.hasGrade(this.prisma, assignmentId, studentId)) {
      throw new ConflictException(existing ? BLOCK_MESSAGES.GRADED : BLOCK_MESSAGES.GRADE_RECORDED);
    }

    // --- Bài làm văn bản: chặn ở backend khi giáo viên không cho phép ---
    const rawContent = dto.content ?? '';
    const hasTextInput = htmlToPlainText(rawContent).length > 0 || /<img\b/i.test(rawContent);
    if (hasTextInput && !assignment.allowTextSubmission) {
      throw new BadRequestException('Bài tập này không nhận bài làm văn bản');
    }
    const content = assignment.allowTextSubmission && hasTextInput ? sanitizeRichHtml(rawContent) : null;

    // --- Tệp đính kèm: chặn ở backend khi giáo viên không cho phép ---
    if (file && !assignment.allowFileSubmission) {
      throw new BadRequestException('Bài tập này không nhận tệp đính kèm');
    }
    const previousResource = existing?.resource ?? null;
    const keepsPreviousFile = Boolean(previousResource) && !file && !dto.removeFile;
    if (!content && !file && !keepsPreviousFile) {
      throw new BadRequestException(
        assignment.allowTextSubmission && assignment.allowFileSubmission
          ? 'Bài nộp cần có bài làm văn bản hoặc tệp đính kèm'
          : assignment.allowFileSubmission
            ? 'Vui lòng đính kèm tệp bài làm'
            : 'Vui lòng nhập bài làm văn bản',
      );
    }

    // --- Tải tệp mới lên Cloudinary (trước khi ghi DB để lỗi upload không để lại bản ghi hỏng) ---
    let uploaded: { storageKey: string; fileName: string; size: number; mimeType: string } | null = null;
    if (file) {
      const fileName = decodeOriginalName(file.originalname);
      this.uploads.validateFile(file, fileName);
      await this.uploads.assertSafeContent(file, fileName);
      const resourceType = CloudinaryService.resolveResourceType(file.mimetype);
      const result = await this.cloudinary.uploadFile(file.path, {
        publicId: this.uploads.buildPublicId(
          `classroom-hub/submissions/${courseId}/${assignmentId}/${studentId}`,
          fileName,
          resourceType === 'raw',
        ),
        resourceType,
        deliveryType: 'authenticated',
      });
      uploaded = {
        storageKey: result.storageKey,
        fileName,
        size: file.size,
        mimeType: file.mimetype || 'application/octet-stream',
      };
    }

    const dropPreviousFile = Boolean(previousResource) && (Boolean(file) || Boolean(dto.removeFile));

    let saved: SubmissionWithRelations;
    try {
      saved = await this.prisma.$transaction(async (tx) => {
        // Kiểm tra lại ngay trước khi ghi: giáo viên có thể vừa chấm trong lúc tệp đang tải lên Cloudinary.
        // Truy vấn tuần tự (một transaction = một kết nối, không chạy song song).
        const current = await tx.submission.findUnique({
          where: { uk_submissions_assignment_student: { assignmentId, studentId } },
          select: { status: true },
        });
        if (current?.status === SubmissionStatus.GRADED) throw new ConflictException(BLOCK_MESSAGES.GRADED);
        if (await this.hasGrade(tx, assignmentId, studentId)) {
          throw new ConflictException(current ? BLOCK_MESSAGES.GRADED : BLOCK_MESSAGES.GRADE_RECORDED);
        }

        const submission = await tx.submission.upsert({
          where: { uk_submissions_assignment_student: { assignmentId, studentId } },
          create: {
            assignmentId,
            studentId,
            content,
            isLate: window.wouldBeLate,
            submittedAt: now,
            // CS-10: thời điểm nộp lần đầu — không đổi khi sửa bài (update không đụng tới)
            firstSubmittedAt: now,
            status: SubmissionStatus.SUBMITTED,
          },
          update: {
            content,
            isLate: window.wouldBeLate,
            submittedAt: now,
            status: SubmissionStatus.SUBMITTED,
          },
          select: { id: true },
        });

        if (dropPreviousFile) {
          await tx.resource.delete({ where: { id: previousResource!.id } });
        }
        if (uploaded) {
          await tx.resource.create({
            data: {
              parentType: ResourceParent.SUBMISSION,
              submissionId: submission.id,
              uploadedBy: studentId,
              fileName: uploaded.fileName,
              storageKey: uploaded.storageKey,
              fileSizeBytes: BigInt(uploaded.size),
              mimeType: uploaded.mimeType,
            },
          });
        }

        return tx.submission.findUniqueOrThrow({
          where: { id: submission.id },
          include: { resource: true, student: { select: studentSelect } },
        });
      });
    } catch (error) {
      // Ghi DB lỗi → tệp vừa tải lên thành mồ côi, dọn ngay
      if (uploaded) await this.cloudinary.destroy(uploaded.storageKey);
      // CS-10: hai lần nộp song song (không có Redis để khóa) → trùng khóa duy nhất: báo 409 thay vì 500
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Bài nộp vừa được cập nhật ở nơi khác, vui lòng tải lại trang');
      }
      throw error;
    }

    if (dropPreviousFile) await this.cloudinary.destroy(previousResource!.storageKey);
    await this.notifyTeacherOfSubmission(courseId, assignment, saved, existing !== null);
    return this.formatSubmission(saved);
  }

  /**
   * CS-32: báo giáo viên phụ trách có bài nộp mới / bài nộp vừa sửa. Gộp theo bài tập trong từng giờ
   * (một thông báo / bài tập / giờ) để chấm 40 bài không thành 40 thông báo. Không bao giờ làm hỏng việc nộp bài.
   */
  private async notifyTeacherOfSubmission(
    courseId: bigint,
    assignment: { id: bigint; title: string },
    saved: SubmissionWithRelations,
    resubmitted: boolean,
  ) {
    if (!this.notifications) return;
    try {
      const bucket = saved.submittedAt.toISOString().slice(0, 13); // "2026-11-27T09" — cửa sổ một giờ (UTC)
      await this.notifications.notifyCourseOwner(courseId, {
        eventKey: buildNotificationEventKey(NotificationEventSeed.submissionReceived(assignment.id, bucket)),
        type: NotificationType.SUBMISSION_NEW,
        title: `Bài nộp mới: ${assignment.title}`,
        message:
          `${saved.student.fullName} vừa ${resubmitted ? 'cập nhật bài nộp' : 'nộp bài'}${saved.isLate ? ' (nộp trễ)' : ''}. ` +
          'Các bài nộp khác của bài tập này trong cùng giờ được gộp vào thông báo này.',
        targetType: NotificationTarget.ASSIGNMENT,
        targetId: assignment.id,
      });
    } catch (err) {
      this.logger.error(`Không gửi được thông báo bài nộp mới cho giáo viên: ${(err as Error).message}`);
    }
  }

  /** Loại bỏ bài nộp — trở về trạng thái chưa nộp (xóa cả tệp trên Cloudinary) */
  async remove(courseId: bigint, assignmentId: bigint, studentId: bigint) {
    const assignment = await this.loadAssignment(courseId, assignmentId);
    const existing = await this.findMySubmission(assignmentId, studentId);
    if (!existing) throw new NotFoundException('Bạn chưa nộp bài cho bài tập này');
    // Đồng bộ với nộp bài / trang của học viên: đã có điểm thì không loại bỏ bài nộp được
    if (existing.status === SubmissionStatus.GRADED || (await this.hasGrade(this.prisma, assignmentId, studentId))) {
      throw new ConflictException(BLOCK_MESSAGES.GRADED);
    }
    const override = await this.findOverride(this.prisma, assignmentId, studentId);
    const window = SubmissionService.computeWindow(assignment, new Date(), override);
    if (!window.canSubmit) {
      if (window.reason === 'DRAFT') throw new ForbiddenException(BLOCK_MESSAGES.DRAFT);
      throw new ConflictException(BLOCK_MESSAGES[window.reason!]);
    }

    // Xóa submission → cascade xóa bản ghi resource. Xóa có điều kiện (chưa GRADED): giáo viên chấm xong
    // ngay giữa lúc kiểm tra ở trên và lệnh xóa thì KHÔNG xóa nữa (tránh còn điểm mà mất bài nộp).
    const deleted = await this.prisma.submission.deleteMany({
      where: { id: existing.id, status: { not: SubmissionStatus.GRADED } },
    });
    if (deleted.count === 0) throw new ConflictException(BLOCK_MESSAGES.GRADED);
    if (existing.resource) await this.cloudinary.destroy(existing.resource.storageKey);
    return { message: 'Đã loại bỏ bài nộp' };
  }

  // ===========================================================================
  // GIÁO VIÊN
  // ===========================================================================

  /** Danh sách bài nộp theo từng học viên đang tham gia khóa học (giống bảng chấm bài của Moodle) */
  async listForTeacher(courseId: bigint, assignmentId: bigint) {
    const assignment = await this.loadAssignment(courseId, assignmentId);

    const [enrollments, submissions, overrides] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { courseId, status: EnrollmentStatus.ACTIVE },
        select: { student: { select: studentSelect } },
        orderBy: { student: { fullName: 'asc' } },
      }),
      this.prisma.submission.findMany({
        where: { assignmentId },
        include: { resource: true, student: { select: studentSelect } },
      }),
      this.prisma.assignmentOverride.findMany({
        where: { assignmentId },
        select: { studentId: true, dueAt: true, cutoffAt: true },
      }),
    ]);
    const overrideBy = new Map(overrides.map((o) => [o.studentId, o]));
    // Điểm của mọi học viên trong lớp (kể cả chưa nộp nhưng đã được nhập điểm trong sổ điểm)
    const grades = await this.loadGrades(
      assignmentId,
      enrollments.map((e) => e.student.id),
    );

    const byStudent = new Map(submissions.map((s) => [s.studentId, s]));
    const rows = enrollments.map(({ student }) => {
      const s = byStudent.get(student.id);
      return {
        student: {
          id: student.id.toString(),
          fullName: student.fullName,
          email: student.email,
          avatarUrl: student.avatarUrl,
        },
        submission: s ? this.formatSubmission(s, grades.get(student.id) ?? null) : null,
        grade: grades.get(student.id) ?? null,
        // CS-15: hạn riêng của học viên (null = theo hạn chung)
        override: overrideBy.has(student.id)
          ? {
              dueAt: overrideBy.get(student.id)!.dueAt,
              cutoffAt: overrideBy.get(student.id)!.cutoffAt,
            }
          : null,
        /** Cửa sổ nộp của riêng học viên này (theo hạn hiệu lực) — dùng hiển thị "Chưa nộp (quá hạn)" */
        isPastDue: SubmissionService.computeWindow(assignment, new Date(), overrideBy.get(student.id)).isPastDue,
      };
    });

    const submitted = rows.filter((r) => r.submission);
    return {
      summary: {
        enrolled: rows.length,
        submitted: submitted.length,
        notSubmitted: rows.length - submitted.length,
        late: submitted.filter((r) => r.submission!.isLate).length,
        // Đếm theo điểm ghi sổ (gồm cả học viên chưa nộp nhưng được nhập điểm trong sổ điểm)
        graded: rows.filter((r) => r.grade).length,
      },
      window: SubmissionService.computeWindow(assignment),
      rows,
    };
  }

  /** Chi tiết một bài nộp (giáo viên phụ trách / admin) */
  async getOneForTeacher(courseId: bigint, assignmentId: bigint, submissionId: bigint) {
    await this.loadAssignment(courseId, assignmentId);
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { resource: true, student: { select: studentSelect } },
    });
    if (!submission || submission.assignmentId !== assignmentId) {
      throw new NotFoundException('Bài nộp không tồn tại');
    }
    const grades = await this.loadGrades(assignmentId, [submission.studentId]);
    return this.formatSubmission(submission, grades.get(submission.studentId) ?? null);
  }

  /**
   * Chấm điểm / chấm lại một bài nộp (idempotent — upsert Grade theo gradeItem + học viên).
   * Trong một transaction: Grade (score, feedback, gradedBy, gradedAt) + GradeHistory + Submission.status = GRADED.
   */
  async grade(
    courseId: bigint,
    assignmentId: bigint,
    submissionId: bigint,
    teacherId: bigint,
    dto: GradeSubmissionDto,
  ) {
    const assignment = await this.loadAssignment(courseId, assignmentId);
    if (assignment.course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(BLOCK_MESSAGES.COURSE_ARCHIVED.replace('nộp bài', 'chấm điểm'));
    }
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: { id: true, assignmentId: true, studentId: true, submittedAt: true },
    });
    if (!submission || submission.assignmentId !== assignmentId) {
      throw new NotFoundException('Bài nộp không tồn tại');
    }
    // CS-09: giáo viên chấm đúng phiên bản bài nộp đã mở — học viên sửa bài giữa chừng thì báo tải lại
    const expectedSubmittedAt = dto.expectedSubmittedAt ? new Date(dto.expectedSubmittedAt) : null;
    const assertSameVersion = (submittedAt: Date) => {
      if (expectedSubmittedAt && submittedAt.getTime() !== expectedSubmittedAt.getTime()) {
        throw new ConflictException(SUBMISSION_CHANGED_MESSAGE);
      }
    };
    assertSameVersion(submission.submittedAt);
    // Học viên đã bị gỡ khỏi khóa: không chấm (danh sách bài nộp cũng chỉ hiện học viên đang tham gia;
    // khôi phục học viên trước nếu cần chấm)
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { uk_enrollments_course_student: { courseId, studentId: submission.studentId } },
      select: { status: true },
    });
    if (enrollment?.status !== EnrollmentStatus.ACTIVE) {
      throw new ConflictException('Học viên không còn tham gia khóa học; hãy khôi phục học viên trước khi chấm.');
    }

    const maxScore = Number(assignment.maxScore);
    if (!Number.isFinite(dto.score) || dto.score < 0 || dto.score > maxScore) {
      throw new BadRequestException(`Điểm phải nằm trong khoảng 0 – ${maxScore}`);
    }
    const score = new Prisma.Decimal(dto.score.toFixed(2));
    // feedback không gửi → giữ nhận xét cũ; gửi chuỗi rỗng → xóa nhận xét
    const feedbackProvided = dto.feedback !== undefined;
    const sanitized = sanitizeRichHtml(dto.feedback);
    const feedbackIsEmpty = htmlToPlainText(sanitized).length === 0 && !/<img\b/i.test(sanitized);
    const nextFeedback = feedbackIsEmpty ? null : sanitized;

    const runGrade = () => this.prisma.$transaction(async (tx) => {
      // CS-09: kiểm tra lại phiên bản ngay trong giao dịch (học viên có thể vừa nộp lại trong lúc giáo viên chấm)
      const current = await tx.submission.findUnique({ where: { id: submission.id }, select: { submittedAt: true } });
      if (!current) throw new NotFoundException('Bài nộp không tồn tại');
      assertSameVersion(current.submittedAt);
      // GradeItem được tạo cùng bài tập; tạo bù nếu dữ liệu cũ thiếu
      const gradeItem =
        (await tx.gradeItem.findUnique({ where: { assignmentId }, select: { id: true } })) ??
        (await tx.gradeItem.create({
          data: { courseId, category: GradeCategory.ASSIGNMENT, assignmentId, maxScore: assignment.maxScore },
          select: { id: true },
        }));

      const existing = await tx.grade.findUnique({
        where: { uk_grades_grade_item_student: { gradeItemId: gradeItem.id, studentId: submission.studentId } },
        select: { id: true, score: true, feedback: true },
      });

      const cleanFeedback = feedbackProvided ? nextFeedback : (existing?.feedback ?? null);
      // Lưu lại y nguyên (bấm Lưu 2 lần, mở ra lưu lại) → không báo lại cho học viên
      const unchanged =
        existing !== null &&
        Number(existing.score.toFixed(2)) === Number(score.toFixed(2)) &&
        (existing.feedback ?? null) === cleanFeedback;
      const saved = await tx.grade.upsert({
        where: { uk_grades_grade_item_student: { gradeItemId: gradeItem.id, studentId: submission.studentId } },
        create: {
          gradeItemId: gradeItem.id,
          studentId: submission.studentId,
          score,
          feedback: cleanFeedback,
          gradingMethod: GradingMethod.MANUAL,
          gradedBy: teacherId,
          gradedAt: new Date(),
        },
        // Lưu lại y nguyên → giữ nguyên bản ghi điểm (không đổi thời điểm chấm)
        update: unchanged
          ? {}
          : {
              score,
              feedback: cleanFeedback,
              gradingMethod: GradingMethod.MANUAL,
              gradedBy: teacherId,
              gradedAt: new Date(),
            },
        select: { id: true },
      });

      // Lịch sử điểm: ghi mỗi lần điểm / nhận xét THẬT SỰ thay đổi (giống sổ điểm) — bấm Lưu lại y nguyên
      // không sinh dòng lịch sử "cũ = mới"
      const history = unchanged
        ? null
        : await tx.gradeHistory.create({
            data: {
              gradeId: saved.id,
              gradeItemId: gradeItem.id,
              studentId: submission.studentId,
              oldScore: existing?.score ?? null,
              newScore: score,
              oldFeedback: existing?.feedback ?? null,
              newFeedback: cleanFeedback,
              actorType: ActorType.USER,
              actorId: teacherId,
              reason: existing ? 'Chấm lại bài nộp' : 'Chấm bài nộp',
            },
          });

      await tx.submission.update({
        where: { id: submission.id },
        data: { status: SubmissionStatus.GRADED },
      });
      return { historyId: history?.id ?? null, isUpdate: existing !== null, feedback: cleanFeedback, unchanged };
    });

    // CS-10: hai yêu cầu chấm lần đầu đồng thời → yêu cầu sau trùng khóa duy nhất (Grade / GradeItem).
    // Thử lại một lần: lúc đó bản ghi đã tồn tại nên đi nhánh cập nhật, không còn lỗi 500.
    const posted = await runGrade().catch((err: unknown) => {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return runGrade();
      throw err;
    });

    // Điểm thay đổi thật sự → một thông báo cho học viên (thu hồi thông báo điểm cũ — CS-05).
    // Bài tập công bố điểm thủ công mà chưa công bố → chưa báo; thông báo gửi khi giáo viên bấm "Công bố điểm".
    if (!posted.unchanged && posted.historyId !== null && !isAssignmentGradeHidden(assignment)) {
      await postGradeNotification(this.notifications, {
        courseId,
        studentId: submission.studentId,
        gradeHistoryId: posted.historyId,
        activity: { kind: 'ASSIGNMENT', id: assignmentId, title: assignment.title },
        score,
        maxScore: assignment.maxScore,
        isUpdate: posted.isUpdate,
        feedback: posted.feedback,
      });
    }

    return this.getOneForTeacher(courseId, assignmentId, submissionId);
  }

  /** Bỏ chấm: xóa điểm (kèm lịch sử) và cho phép học viên nộp lại khi còn hạn */
  async ungrade(courseId: bigint, assignmentId: bigint, submissionId: bigint, actorId: bigint | null = null) {
    const assignment = await this.loadAssignment(courseId, assignmentId);
    // Khóa đã lưu trữ là chỉ đọc — đồng bộ với chấm điểm / sửa / xóa điểm trong sổ điểm
    if (assignment.course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(BLOCK_MESSAGES.COURSE_ARCHIVED.replace('nộp bài', 'bỏ chấm điểm'));
    }
    const submission = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      select: { id: true, assignmentId: true, studentId: true, status: true },
    });
    if (!submission || submission.assignmentId !== assignmentId) {
      throw new NotFoundException('Bài nộp không tồn tại');
    }
    // Có điểm trong sổ (kể cả khi trạng thái bài nộp chưa kịp chuyển GRADED do chấm đúng lúc học viên nộp) → cho bỏ chấm
    if (
      submission.status !== SubmissionStatus.GRADED &&
      !(await this.hasGrade(this.prisma, assignmentId, submission.studentId))
    ) {
      throw new ConflictException('Bài nộp chưa được chấm điểm');
    }

    await this.prisma.$transaction(async (tx) => {
      const gradeItem = await tx.gradeItem.findUnique({ where: { assignmentId }, select: { id: true } });
      if (gradeItem) {
        const removed = await tx.grade.findUnique({
          where: { uk_grades_grade_item_student: { gradeItemId: gradeItem.id, studentId: submission.studentId } },
          select: { id: true, score: true },
        });
        // CS-47: xóa điểm phải để lại dấu vết trong nhật ký hệ thống
        if (removed) {
          await this.audit?.recordIn(tx, {
            actorId,
            action: AuditAction.GRADE_DELETED,
            entityType: 'GRADE',
            entityId: removed.id,
            before: {
              assignmentId: assignmentId.toString(),
              studentId: submission.studentId.toString(),
              score: removed.score.toFixed(2),
            },
            after: { reason: 'Bỏ chấm bài nộp' },
          });
        }
        const existing = await tx.grade.findUnique({
          where: { uk_grades_grade_item_student: { gradeItemId: gradeItem.id, studentId: submission.studentId } },
          select: { id: true, score: true, feedback: true },
        });
        if (existing) {
          // Ghi lại việc bỏ chấm trước khi xóa điểm — lịch sử được giữ (gradeId → null), không mất dấu vết
          await tx.gradeHistory.create({
            data: {
              gradeId: existing.id,
              gradeItemId: gradeItem.id,
              studentId: submission.studentId,
              oldScore: existing.score,
              newScore: null,
              oldFeedback: existing.feedback,
              newFeedback: null,
              actorType: ActorType.USER,
              actorId,
              reason: 'Bỏ chấm bài nộp',
            },
          });
          await tx.grade.delete({ where: { id: existing.id } });
        }
      }
      await tx.submission.update({ where: { id: submission.id }, data: { status: SubmissionStatus.SUBMITTED } });
    });

    // Điểm đã bị gỡ → thu hồi các thông báo "Đã có điểm" cũ để học viên không đọc điểm không còn hiệu lực
    await retractGradeNotification(this.notifications, submission.studentId, { kind: 'ASSIGNMENT', id: assignmentId });

    return this.getOneForTeacher(courseId, assignmentId, submissionId);
  }

  /**
   * Gói toàn bộ bài nộp của bài tập thành .zip (stream — không giữ cả gói trong RAM).
   * Chỉ lấy bài của học viên đang tham gia khóa học (khớp bảng bài nộp / số "Đã nộp").
   * Mỗi học viên một thư mục `<Họ tên> (<email>)/`: tệp đính kèm (nếu có) và `bai-lam.html`
   * (bài làm văn bản, nếu có). Tệp không tải được từ Cloudinary (ví dụ dữ liệu mẫu)
   * được liệt kê trong README.txt thay vì làm hỏng cả gói.
   */
  async buildSubmissionsArchive(courseId: bigint, assignmentId: bigint) {
    const assignment = await this.loadAssignment(courseId, assignmentId);
    const submissions = await this.prisma.submission.findMany({
      where: {
        assignmentId,
        student: { enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } } },
      },
      include: { resource: true, student: { select: studentSelect } },
      orderBy: { student: { fullName: 'asc' } },
    });

    const archive = archiver('zip', { zlib: { level: 6 } });
    const missing: string[] = [];
    const safe = safeArchiveName;
    const hasText = (content: string | null) =>
      !!content && (htmlToPlainText(content).length > 0 || /<img\b/i.test(content));

    let withFile = 0;
    let withText = 0;
    const fill = async () => {
      for (const s of submissions) {
        const folder = `${safe(s.student.fullName)} (${safe(s.student.email)})${s.isLate ? ' [NOP TRE]' : ''}`;

        // Bài làm văn bản → bai-lam.html (content đã được làm sạch khi nộp; làm sạch lại cho chắc)
        if (hasText(s.content)) {
          withText += 1;
          archive.append(buildTextSubmissionHtml(assignment.title, s.student.fullName, s.content!), {
            name: `${folder}/bai-lam.html`,
            date: s.submittedAt,
          });
        }

        const r = s.resource;
        if (!r) continue;
        withFile += 1;
        const entry = `${folder}/${safe(r.fileName)}`;
        try {
          const signed = this.cloudinary.generateSignedUrl(r.storageKey, {
            isDownload: true,
            expiresInSeconds: 600,
            format: extname(r.fileName).slice(1),
          });
          // Một tệp treo không được giữ cả gói zip (và response) vô thời hạn
          const res = await fetch(signed.url, { signal: AbortSignal.timeout(ZIP_FETCH_TIMEOUT_MS) });
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
          archive.append(Readable.fromWeb(res.body as never), { name: entry, date: s.submittedAt });
        } catch (error) {
          missing.push(`${entry} — ${(error as Error).message}`);
        }
      }
      const lines = [
        `Bài tập: ${assignment.title}`,
        `Số bài nộp (học viên đang tham gia khóa học): ${submissions.length}`,
        `  - Có tệp đính kèm: ${withFile}`,
        `  - Có bài làm văn bản (bai-lam.html trong thư mục của học viên): ${withText}`,
        `Tải lúc: ${new Date().toISOString()}`,
        '',
        missing.length ? `Không tải được ${missing.length} tệp:` : 'Đã tải đủ toàn bộ tệp.',
        ...missing.map((m) => `  - ${m}`),
      ];
      archive.append(lines.join('\n'), { name: 'README.txt' });
      await archive.finalize();
    };

    // Không chờ: controller pipe archive ra response trong lúc các tệp được nạp dần
    void fill().catch((error) => archive.destroy(error as Error));

    const fileName = `${safe(assignment.title).replace(/\s+/g, '-').slice(0, 80) || 'bai-nop'}-bai-nop.zip`;
    return { archive, fileName, total: submissions.length };
  }
}

export interface GradeSummary {
  score: string;
  feedback: string | null;
  gradedAt: Date;
}

/** Thoát ký tự đặc biệt khi chèn chuỗi thuần vào HTML (tiêu đề / họ tên) */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Bọc bài làm văn bản (HTML đã làm sạch) thành một trang HTML tối thiểu để mở ngoại tuyến */
function buildTextSubmissionHtml(assignmentTitle: string, studentName: string, content: string): string {
  const title = `${escapeHtml(studentName)} — ${escapeHtml(assignmentTitle)}`;
  return [
    '<!DOCTYPE html>',
    '<html lang="vi">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${title}</title>`,
    '<style>body{font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:800px;margin:32px auto;padding:0 16px;line-height:1.7;color:#1e293b}img{max-width:100%}</style>',
    '</head>',
    '<body>',
    `<h1 style="font-size:18px">${title}</h1>`,
    sanitizeRichHtml(content),
    '</body>',
    '</html>',
  ].join('\n');
}

/** Thời gian tối đa tải một tệp bài nộp từ Cloudinary khi đóng gói zip */
const ZIP_FETCH_TIMEOUT_MS = 60_000;

/**
 * Tên thư mục / tệp an toàn trong gói zip: bỏ ký tự đường dẫn / ký tự Windows cấm, và không để tên
 * chỉ gồm dấu chấm (".", "..") — khi giải nén, mục "thư-mục/.." trỏ ra ngoài thư mục đích (zip-slip).
 */
export function safeArchiveName(s: string): string {
  const noControl = [...s].filter((ch) => ch.charCodeAt(0) >= 0x20).join('');
  const cleaned = noControl.replace(/[\\/:*?"<>|]+/g, '-').trim().replace(/^\.+/, '_');
  return cleaned || '_';
}
