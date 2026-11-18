import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { NotificationService } from '../notification/notification.service.js';
import { NotificationMessages } from '../notification/notification-messages.js';
import { PrismaService } from '../../database/prisma.service.js';
import { assertCourseWritable } from '../../common/utils/course-writable.js';
import {
  ActivityStatus,
  EnrollmentStatus,
  GradeCategory,
  SubmissionStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { sanitizeRichHtml } from '../learning-content/utils/html-sanitizer.js';
import { CreateAssignmentDto } from './dto/create-assignment.dto.js';
import { UpdateAssignmentDto } from './dto/update-assignment.dto.js';

export interface AssignmentViewer {
  id: bigint;
  role: UserRole;
}

function formatScore(
  val: Prisma.Decimal | number | string | null | undefined,
): string | null {
  if (val === null || val === undefined) return null;
  if (
    typeof val === 'object' &&
    'toFixed' in val &&
    typeof val.toFixed === 'function'
  ) {
    return val.toFixed(2);
  }
  const num = Number(val);
  return Number.isNaN(num) ? String(val) : num.toFixed(2);
}

@Injectable()
export class AssignmentService {
  constructor(
    private readonly prisma: PrismaService,
    // Tùy chọn để unit test (new AssignmentService(prisma)) không phải truyền thêm
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  /**
   * Tạo bài tập mới ở trạng thái DRAFT kèm GradeItem (category: ASSIGNMENT) trong cùng transaction
   */
  async create(
    teacherId: bigint,
    courseId: bigint,
    dto: CreateAssignmentDto,
    transaction?: Prisma.TransactionClient,
  ) {
    const db = transaction ?? this.prisma;
    await assertCourseWritable(db, courseId, { creating: true });
    const openAt = new Date(dto.openAt);
    const dueAt = new Date(dto.dueAt);

    if (
      Number.isNaN(openAt.getTime()) ||
      Number.isNaN(dueAt.getTime()) ||
      dueAt <= openAt
    ) {
      throw new BadRequestException(
        'Hạn nộp (dueAt) phải lớn hơn thời gian mở bài tập (openAt)',
      );
    }

    const moduleId = BigInt(dto.moduleId);
    const module = await db.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true },
    });

    if (!module || module.courseId !== courseId) {
      throw new BadRequestException(
        'Topic (moduleId) không tồn tại hoặc không thuộc khóa học này',
      );
    }

    const submissionOptions = resolveSubmissionOptions(dto);
    const orderIndex = await this.nextOrderIndex(moduleId, db);

    const createDraft = async (tx: Prisma.TransactionClient) => {
      const assignment = await tx.assignment.create({
        data: {
          courseId,
          moduleId,
          createdBy: teacherId,
          title: dto.title.trim(),
          // Mô tả là HTML từ trình soạn thảo → làm sạch trước khi lưu (chống stored XSS), giống bài học / nhận xét
          description: normalizeDescription(dto.description),
          maxScore: new Prisma.Decimal(dto.maxScore),
          openAt,
          dueAt,
          status: ActivityStatus.DRAFT,
          orderIndex,
          ...submissionOptions,
        },
      });

      const gradeItem = await tx.gradeItem.create({
        data: {
          courseId,
          category: GradeCategory.ASSIGNMENT,
          assignmentId: assignment.id,
          maxScore: new Prisma.Decimal(dto.maxScore),
        },
      });

      return this.formatAssignment(assignment, { gradeItemId: gradeItem.id });
    };
    return transaction ? createDraft(transaction) : this.prisma.$transaction(createDraft);
  }

  /**
   * Lấy danh sách bài tập trong khóa học
   * - Giáo viên / Admin: xem tất cả, hỗ trợ lọc theo ?status= và ?moduleId=
   * - Sinh viên: chỉ thấy bài tập PUBLISHED hoặc CLOSED, kèm mySubmission
   */
  async findAll(
    courseId: bigint,
    viewer: AssignmentViewer,
    statusFilter?: string,
    moduleIdFilter?: string,
  ) {
    let parsedModuleId: bigint | undefined;
    if (moduleIdFilter !== undefined) {
      const trimmed = moduleIdFilter.trim();
      if (!/^[1-9]\d*$/.test(trimmed)) {
        throw new BadRequestException('Mã chủ đề (moduleId) không hợp lệ');
      }
      parsedModuleId = BigInt(trimmed);
    }

    if (viewer.role === UserRole.STUDENT) {
      const where: Prisma.AssignmentWhereInput = {
        courseId,
        status: {
          in: [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED],
        },
      };
      if (parsedModuleId !== undefined) {
        where.moduleId = parsedModuleId;
      }

      const assignments = await this.prisma.assignment.findMany({
        where,
        orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
      });

      // Một truy vấn cho toàn bộ bài nộp của sinh viên trong khóa học (tránh N+1)
      const submissions = await this.prisma.submission.findMany({
        where: {
          studentId: viewer.id,
          assignmentId: { in: assignments.map((a) => a.id) },
        },
      });
      const byAssignment = new Map(submissions.map((s) => [s.assignmentId, s]));

      return assignments.map((assignment) =>
        this.formatAssignment(assignment, {
          mySubmission: toMySubmission(byAssignment.get(assignment.id)),
        }),
      );
    }

    const where: Prisma.AssignmentWhereInput = { courseId };

    if (parsedModuleId !== undefined) {
      where.moduleId = parsedModuleId;
    }

    if (statusFilter) {
      const upperStatus = statusFilter.trim().toUpperCase();
      if (
        !Object.values(ActivityStatus).includes(upperStatus as ActivityStatus)
      ) {
        throw new BadRequestException('Trạng thái bài tập không hợp lệ');
      }
      where.status = upperStatus as ActivityStatus;
    }

    const assignments = await this.prisma.assignment.findMany({
      where,
      orderBy: [{ orderIndex: 'asc' }, { createdAt: 'asc' }],
      include: {
        submissions: {
          // Chỉ đếm sinh viên đang tham gia khóa học — khớp với bảng bài nộp (listForTeacher)
          where: {
            student: {
              enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } },
            },
          },
          select: { isLate: true },
        },
      },
    });

    // Giáo viên thấy nhanh số bài đã nộp / nộp trễ ngay trên trang khóa học
    return assignments.map(({ submissions, ...assignment }) =>
      this.formatAssignment(assignment, {
        submissionStats: {
          submitted: submissions?.length ?? 0,
          late: submissions?.filter((s) => s.isLate).length ?? 0,
        },
      }),
    );
  }

  /**
   * Lấy chi tiết một bài tập trong khóa học
   */
  async findOne(
    courseId: bigint,
    assignmentId: bigint,
    viewer: AssignmentViewer,
  ) {
    const found = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { gradeItem: { select: { id: true } } },
    });

    if (!found || found.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }
    // Đầu điểm trong sổ điểm → giao diện mở được lịch sử điểm ngay tại trang bài tập
    const { gradeItem, ...assignment } = found;
    const gradeItemId = gradeItem?.id;

    if (viewer.role === UserRole.STUDENT) {
      if (assignment.status === ActivityStatus.DRAFT) {
        throw new ForbiddenException(
          'Sinh viên không có quyền xem bài tập đang ở trạng thái nháp',
        );
      }

      const submission = await this.prisma.submission.findUnique({
        where: {
          uk_submissions_assignment_student: {
            assignmentId: assignment.id,
            studentId: viewer.id,
          },
        },
      });

      return this.formatAssignment(assignment, {
        gradeItemId,
        mySubmission: toMySubmission(submission ?? undefined),
      });
    }

    return this.formatAssignment(assignment, { gradeItemId });
  }

  /**
   * Cập nhật bài tập (chỉ cho phép khi đang ở trạng thái DRAFT).
   * Nếu đổi maxScore thì đồng bộ GradeItem.maxScore trong cùng transaction.
   */
  async update(
    _teacherId: bigint,
    courseId: bigint,
    assignmentId: bigint,
    dto: UpdateAssignmentDto,
  ) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
    });

    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    // Giống Moodle: bài tập đã xuất bản vẫn sửa được (gia hạn, bật nộp trễ, đổi hình thức nộp...);
    // chỉ bài tập đã đóng mới bị khóa.
    if (existing.status === ActivityStatus.CLOSED) {
      throw new ConflictException(
        'Bài tập đã đóng, không thể chỉnh sửa',
      );
    }

    if (dto.openAt !== undefined || dto.dueAt !== undefined) {
      const nextOpenAt =
        dto.openAt !== undefined ? new Date(dto.openAt) : existing.openAt;
      const nextDueAt =
        dto.dueAt !== undefined ? new Date(dto.dueAt) : existing.dueAt;

      if (
        Number.isNaN(nextOpenAt.getTime()) ||
        Number.isNaN(nextDueAt.getTime()) ||
        nextDueAt <= nextOpenAt
      ) {
        throw new BadRequestException(
          'Hạn nộp (dueAt) phải lớn hơn thời gian mở bài tập (openAt)',
        );
      }
    }

    const dataToUpdate: Prisma.AssignmentUpdateInput = {};
    if (dto.moduleId !== undefined) {
      const newModuleId = BigInt(dto.moduleId);
      const mod = await this.prisma.module.findUnique({
        where: { id: newModuleId },
        select: { courseId: true },
      });
      if (!mod || mod.courseId !== courseId) {
        throw new BadRequestException(
          'Topic (moduleId) không tồn tại hoặc không thuộc khóa học này',
        );
      }
      dataToUpdate.module = { connect: { id: newModuleId } };
      // Chuyển topic → xếp cuối topic mới
      if (newModuleId !== existing.moduleId) {
        dataToUpdate.orderIndex = await this.nextOrderIndex(newModuleId);
      }
    }
    if (dto.title !== undefined) {
      dataToUpdate.title = dto.title.trim();
    }
    if (dto.description !== undefined) {
      dataToUpdate.description = normalizeDescription(dto.description);
    }
    if (dto.openAt !== undefined) {
      dataToUpdate.openAt = new Date(dto.openAt);
    }
    if (dto.dueAt !== undefined) {
      dataToUpdate.dueAt = new Date(dto.dueAt);
    }
    if (dto.maxScore !== undefined) {
      dataToUpdate.maxScore = new Prisma.Decimal(dto.maxScore);
    }
    if (
      dto.allowLateSubmission !== undefined ||
      dto.allowTextSubmission !== undefined ||
      dto.allowFileSubmission !== undefined
    ) {
      // Gộp với giá trị hiện có để vẫn bảo đảm còn ít nhất một hình thức nộp bài
      Object.assign(
        dataToUpdate,
        resolveSubmissionOptions({
          allowLateSubmission: dto.allowLateSubmission ?? existing.allowLateSubmission,
          allowTextSubmission: dto.allowTextSubmission ?? existing.allowTextSubmission,
          allowFileSubmission: dto.allowFileSubmission ?? existing.allowFileSubmission,
        }),
      );
    }

    // Đổi hạn nộp: gia hạn → bài nộp trong hạn mới hết bị tính trễ; rút hạn → KHÔNG phạt hồi tố
    // (bài đã nộp đúng hạn theo hạn lúc nộp vẫn là đúng hạn; chỉ bài nộp sau thời điểm này mới theo hạn mới)
    const newDueAt = dto.dueAt !== undefined ? new Date(dto.dueAt) : null;
    const dueAtChanged =
      newDueAt !== null && newDueAt.getTime() !== existing.dueAt.getTime();

    let newMaxScore: Prisma.Decimal | null = null;
    if (dto.maxScore !== undefined) {
      newMaxScore = new Prisma.Decimal(dto.maxScore);
      // Không cho hạ thang điểm thấp hơn điểm đã chấm → tránh điểm vượt thang (vd. 88/10) làm sai điểm tổng kết
      const highest = await this.prisma.grade.aggregate({
        where: { gradeItem: { assignmentId } },
        _max: { score: true },
      });
      if (highest._max.score && highest._max.score.greaterThan(newMaxScore)) {
        throw new ConflictException(
          `Đã có điểm ${highest._max.score.toFixed(2)} cao hơn thang điểm mới ${newMaxScore.toFixed(2)}. ` +
            'Hãy sửa các điểm này trước khi hạ thang điểm.',
        );
      }
    }

    if (newMaxScore !== null || dueAtChanged) {
      const maxScoreToSync = newMaxScore;
      const updated = await this.prisma.$transaction(async (tx) => {
        const updatedAssignment = await tx.assignment.update({
          where: { id: assignmentId },
          data: dataToUpdate,
        });

        if (maxScoreToSync !== null) {
          await tx.gradeItem.update({
            where: { assignmentId },
            data: { maxScore: maxScoreToSync },
          });
        }

        if (dueAtChanged && newDueAt) {
          // Chỉ gỡ cờ trễ (có lợi cho sinh viên); cờ "đúng hạn" đã chốt lúc nộp thì giữ nguyên
          await tx.submission.updateMany({
            where: { assignmentId, submittedAt: { lte: newDueAt }, isLate: true },
            data: { isLate: false },
          });
        }

        return updatedAssignment;
      });

      await this.refreshPublishedNotification(updated);
      return this.formatAssignment(updated);
    }

    const updated = await this.prisma.assignment.update({
      where: { id: assignmentId },
      data: dataToUpdate,
    });

    await this.refreshPublishedNotification(updated);
    return this.formatAssignment(updated);
  }

  /** Bài đã đăng mà đổi tên / hạn nộp / mô tả → thông báo đã gửi hiển thị thông tin mới (không gửi thêm) */
  private async refreshPublishedNotification(a: {
    id: bigint;
    title: string;
    dueAt: Date;
    description: string | null;
    status: ActivityStatus;
  }) {
    if (!this.notifications || a.status === ActivityStatus.DRAFT) return;
    const m = NotificationMessages.assignmentPublished(a);
    await this.notifications.updateContent(m.eventKey, { title: m.title, message: m.message });
  }

  /**
   * Xuất bản bài tập (DRAFT -> PUBLISHED)
   */
  async publish(courseId: bigint, assignmentId: bigint, transaction?: Prisma.TransactionClient) {
    const db = transaction ?? this.prisma;
    await assertCourseWritable(db, courseId);
    const existing = await db.assignment.findUnique({
      where: { id: assignmentId },
    });

    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    if (existing.status !== ActivityStatus.DRAFT) {
      throw new ConflictException(
        'Chỉ có thể xuất bản bài tập đang ở trạng thái nháp (DRAFT)',
      );
    }

    if (existing.dueAt <= existing.openAt) {
      throw new BadRequestException(
        'Hạn nộp (dueAt) phải lớn hơn thời gian mở bài tập (openAt)',
      );
    }

    const updated = await db.assignment.update({
      where: { id: assignmentId },
      data: {
        status: ActivityStatus.PUBLISHED,
        publishedAt: new Date(),
      },
    });

    // FR-EDU-102: báo cho sinh viên của khóa học (chỉ lần xuất bản đầu tiên — khóa sự kiện theo id bài tập)
    if (!transaction) await this.notifications?.notifyCourseStudents(
      courseId,
      NotificationMessages.assignmentPublished(updated),
    );

    return this.formatAssignment(updated);
  }

  /**
   * Đóng bài tập (PUBLISHED -> CLOSED)
   */
  async close(courseId: bigint, assignmentId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
    });

    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    if (existing.status !== ActivityStatus.PUBLISHED) {
      throw new ConflictException(
        'Chỉ có thể đóng bài tập đang ở trạng thái đã xuất bản (PUBLISHED)',
      );
    }

    const updated = await this.prisma.assignment.update({
      where: { id: assignmentId },
      data: {
        status: ActivityStatus.CLOSED,
      },
    });

    return this.formatAssignment(updated);
  }

  /** Vị trí kế tiếp trong topic — sau toàn bộ bài học và bài tập hiện có (cùng dãy với Lesson.orderIndex) */
  private async nextOrderIndex(moduleId: bigint, db: Prisma.TransactionClient = this.prisma): Promise<number> {
    const [lesson, assignment] = await Promise.all([
      db.lesson.aggregate({ where: { moduleId }, _max: { orderIndex: true } }),
      db.assignment.aggregate({ where: { moduleId }, _max: { orderIndex: true } }),
    ]);
    return Math.max(lesson._max.orderIndex ?? 0, assignment._max.orderIndex ?? 0) + 1;
  }

  private formatAssignment(
    assignment: {
      id: bigint;
      courseId: bigint;
      moduleId: bigint;
      createdBy: bigint;
      title: string;
      description: string | null;
      maxScore: Prisma.Decimal | number | string;
      openAt: Date;
      dueAt: Date;
      status: ActivityStatus;
      publishedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
      allowLateSubmission?: boolean;
      allowTextSubmission?: boolean;
      allowFileSubmission?: boolean;
      orderIndex?: number;
    },
    extra?: {
      gradeItemId?: bigint;
      mySubmission?: MySubmissionSummary | null;
      submissionStats?: { submitted: number; late: number };
    },
  ) {
    return {
      id: assignment.id.toString(),
      courseId: assignment.courseId.toString(),
      moduleId: assignment.moduleId.toString(),
      createdBy: assignment.createdBy.toString(),
      title: assignment.title,
      description: assignment.description,
      maxScore: formatScore(assignment.maxScore)!,
      openAt: assignment.openAt,
      dueAt: assignment.dueAt,
      status: assignment.status,
      publishedAt: assignment.publishedAt,
      allowLateSubmission: assignment.allowLateSubmission ?? false,
      allowTextSubmission: assignment.allowTextSubmission ?? true,
      allowFileSubmission: assignment.allowFileSubmission ?? true,
      orderIndex: assignment.orderIndex ?? 0,
      createdAt: assignment.createdAt,
      updatedAt: assignment.updatedAt,
      ...(extra?.gradeItemId !== undefined
        ? { gradeItemId: extra.gradeItemId.toString() }
        : {}),
      ...(extra && 'mySubmission' in extra
        ? { mySubmission: extra.mySubmission }
        : {}),
      ...(extra?.submissionStats
        ? { submissionStats: extra.submissionStats }
        : {}),
    };
  }
}

export interface MySubmissionSummary {
  id: string;
  status: SubmissionStatus;
  isLate: boolean;
  submittedAt: Date;
}

/** Tóm tắt bài nộp của sinh viên gắn kèm bài tập (chi tiết lấy ở SubmissionService) */
function toMySubmission(
  submission?: { id: bigint; status: SubmissionStatus; isLate: boolean; submittedAt: Date } | null,
): MySubmissionSummary | null {
  if (!submission) return null;
  return {
    id: submission.id.toString(),
    status: submission.status,
    isLate: submission.isLate,
    submittedAt: submission.submittedAt,
  };
}

/** Làm sạch HTML mô tả bài tập; mô tả rỗng (sau khi làm sạch) → null */
function normalizeDescription(description: string | null | undefined): string | null {
  if (description === null || description === undefined) return null;
  const sanitized = sanitizeRichHtml(description).trim();
  return sanitized.length > 0 ? sanitized : null;
}

/**
 * Tùy chọn nộp bài: mặc định cho phép bài làm văn bản + tệp đính kèm, không cho nộp trễ.
 * Phải còn ít nhất một hình thức nộp, nếu không sinh viên không thể nộp bài.
 */
function resolveSubmissionOptions(dto: {
  allowLateSubmission?: boolean;
  allowTextSubmission?: boolean;
  allowFileSubmission?: boolean;
}) {
  const options = {
    allowLateSubmission: dto.allowLateSubmission ?? false,
    allowTextSubmission: dto.allowTextSubmission ?? true,
    allowFileSubmission: dto.allowFileSubmission ?? true,
  };
  if (!options.allowTextSubmission && !options.allowFileSubmission) {
    throw new BadRequestException(
      'Phải cho phép ít nhất một hình thức nộp bài (bài làm văn bản hoặc tệp đính kèm)',
    );
  }
  return options;
}

