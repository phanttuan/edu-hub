import { LISTED_ACTIVITY } from '../learning-content/learning-content.constants.js';
import { nextModuleItemOrder } from '../learning-content/utils/module-order.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { bumpGradebook } from '../gradebook/gradebook-cache.js';
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { NotificationService } from '../notification/notification.service.js';
import { NotificationMessages } from '../notification/notification-messages.js';
import {
  NotificationTarget,
  NotificationEventSeed,
  buildNotificationEventKey,
  formatVnDateTime,
} from '../notification/notification.constants.js';
import { PrismaService } from '../../database/prisma.service.js';
import { assertCourseWritable } from '../../common/utils/course-writable.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import {
  ActivityStatus,
  ActorType,
  EnrollmentStatus,
  GradeCategory,
  NotificationType,
  SubmissionStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { sanitizeRichHtml } from '../learning-content/utils/html-sanitizer.js';
import { isAssignmentGradeHidden, postGradeNotification } from '../gradebook/grade-visibility.js';
import { CreateAssignmentDto } from './dto/create-assignment.dto.js';
import { UpdateAssignmentDto } from './dto/update-assignment.dto.js';
import type { UpsertAssignmentOverrideDto } from './dto/assignment-override.dto.js';
import { effectiveDeadline } from './assignment-deadline.js';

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

/** Ngày từ DTO: undefined = không đổi, null / '' = xóa, chuỗi = ngày mới */
function parseOptionalDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return new Date(value);
}

const sameTime = (a: Date | null | undefined, b: Date | null | undefined) =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

const CUTOFF_BEFORE_DUE_MESSAGE =
  'Hạn chót nhận bài trễ phải sau hoặc bằng hạn nộp';

@Injectable()
export class AssignmentService {
  private readonly logger = new Logger(AssignmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Tùy chọn để unit test (new AssignmentService(prisma)) không phải truyền thêm
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly audit?: AuditLogService,
    // Sổ điểm đệm theo phiên bản (NC-A4) — đổi bài tập / hạn / điểm thì làm mới sau khi giao dịch xong
    @Optional() private readonly cache?: CacheService,
  ) {}

  /** Bài tập là một cột của sổ điểm → làm mới bộ đệm sổ điểm sau mỗi thay đổi đã commit (không ném lỗi) */
  private bumpGradebook(courseId: bigint) {
    return bumpGradebook(this.cache, courseId);
  }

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
        'Hạn nộp phải sau thời gian mở bài tập',
      );
    }

    const moduleId = BigInt(dto.moduleId);
    const module = await db.module.findUnique({
      where: { id: moduleId, ...ACTIVE },
      select: { courseId: true },
    });

    if (!module || module.courseId !== courseId) {
      throw new BadRequestException(
        'Chủ đề không tồn tại hoặc không thuộc khóa học này',
      );
    }

    const submissionOptions = resolveSubmissionOptions(dto);
    // CS-04: hạn chót chỉ có nghĩa khi cho nộp trễ
    const cutoffAt = submissionOptions.allowLateSubmission ? (parseOptionalDate(dto.cutoffAt) ?? null) : null;
    if (cutoffAt && (Number.isNaN(cutoffAt.getTime()) || cutoffAt < dueAt)) {
      throw new BadRequestException(CUTOFF_BEFORE_DUE_MESSAGE);
    }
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
          cutoffAt,
          manualGradeRelease: dto.manualGradeRelease ?? false,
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
    if (transaction) return createDraft(transaction);
    const created = await this.prisma.$transaction(createDraft);
    await this.bumpGradebook(courseId);
    return created;
  }

  /**
   * Lấy danh sách bài tập trong khóa học
   * - Giáo viên / Admin: xem tất cả, hỗ trợ lọc theo ?status= và ?moduleId=
   * - Học viên: chỉ thấy bài tập PUBLISHED hoặc CLOSED, kèm mySubmission và hạn nộp riêng (nếu có)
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
        throw new BadRequestException('Mã chủ đề không hợp lệ');
      }
      parsedModuleId = BigInt(trimmed);
    }

    if (viewer.role === UserRole.STUDENT) {
      const where: Prisma.AssignmentWhereInput = {
        courseId,
        ...LISTED_ACTIVITY,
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
      const ids = assignments.map((a) => a.id);

      // Một truy vấn cho toàn bộ bài nộp / hạn riêng của học viên trong khóa học (tránh N+1)
      const [submissions, overrides] = await Promise.all([
        this.prisma.submission.findMany({
          where: { studentId: viewer.id, assignmentId: { in: ids } },
        }),
        this.prisma.assignmentOverride.findMany({
          where: { studentId: viewer.id, assignmentId: { in: ids } },
        }),
      ]);
      const byAssignment = new Map(submissions.map((s) => [s.assignmentId, s]));
      const overrideBy = new Map(overrides.map((o) => [o.assignmentId, o]));

      return assignments.map((assignment) =>
        this.formatForStudent(assignment, {
          mySubmission: toMySubmission(byAssignment.get(assignment.id)),
          override: overrideBy.get(assignment.id) ?? null,
        }),
      );
    }

    const where: Prisma.AssignmentWhereInput = { courseId, ...ACTIVE };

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
    });

    // Giáo viên thấy nhanh số bài đã nộp / nộp trễ ngay trên trang khóa học. NC-A2: đếm bằng groupBy
    // (theo bài tập × cờ trễ) thay vì tải mọi bài nộp về rồi đếm.
    // Chỉ đếm học viên đang tham gia khóa học — khớp với bảng bài nộp (listForTeacher)
    const counts = assignments.length
      ? await this.prisma.submission.groupBy({
          by: ['assignmentId', 'isLate'],
          where: {
            assignmentId: { in: assignments.map((a) => a.id) },
            student: { enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } } },
          },
          _count: { _all: true },
        })
      : [];
    const stats = new Map<bigint, { submitted: number; late: number }>();
    for (const row of counts) {
      const s = stats.get(row.assignmentId) ?? { submitted: 0, late: 0 };
      s.submitted += row._count._all;
      if (row.isLate) s.late += row._count._all;
      stats.set(row.assignmentId, s);
    }
    return assignments.map((assignment) =>
      this.formatAssignment(assignment, {
        submissionStats: stats.get(assignment.id) ?? { submitted: 0, late: 0 },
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
      where: { id: assignmentId, ...ACTIVE },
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
          'Học viên không có quyền xem bài tập đang ở trạng thái nháp',
        );
      }

      const [submission, override] = await Promise.all([
        this.prisma.submission.findUnique({
          where: {
            uk_submissions_assignment_student: {
              assignmentId: assignment.id,
              studentId: viewer.id,
            },
          },
        }),
        this.prisma.assignmentOverride.findUnique({
          where: {
            uk_assignment_overrides_assignment_student: {
              assignmentId: assignment.id,
              studentId: viewer.id,
            },
          },
        }),
      ]);

      return this.formatForStudent(assignment, {
        gradeItemId,
        mySubmission: toMySubmission(submission ?? undefined),
        override,
      });
    }

    return this.formatAssignment(assignment, { gradeItemId });
  }

  /**
   * Cập nhật bài tập (nháp hoặc đã xuất bản; bài đã đóng phải mở lại trước).
   * Mọi thay đổi (bài tập, GradeItem, quy đổi điểm, cờ nộp trễ) nằm trong MỘT transaction (CS-02).
   */
  async update(
    teacherId: bigint,
    courseId: bigint,
    assignmentId: bigint,
    dto: UpdateAssignmentDto,
  ) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({
      where: { id: assignmentId, ...ACTIVE },
    });

    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    // Giống Moodle: bài tập đã xuất bản vẫn sửa được (gia hạn, bật nộp trễ, đổi hình thức nộp...);
    // bài tập đã đóng phải "Mở lại" trước (CS-03).
    if (existing.status === ActivityStatus.CLOSED) {
      throw new ConflictException(
        'Bài tập đã đóng, hãy mở lại bài tập trước khi chỉnh sửa',
      );
    }

    const nextOpenAt = dto.openAt !== undefined ? new Date(dto.openAt) : existing.openAt;
    const nextDueAt = dto.dueAt !== undefined ? new Date(dto.dueAt) : existing.dueAt;
    if (dto.openAt !== undefined || dto.dueAt !== undefined) {
      if (
        Number.isNaN(nextOpenAt.getTime()) ||
        Number.isNaN(nextDueAt.getTime()) ||
        nextDueAt <= nextOpenAt
      ) {
        throw new BadRequestException(
          'Hạn nộp phải sau thời gian mở bài tập',
        );
      }
    }

    const dataToUpdate: Prisma.AssignmentUpdateInput = {};
    if (dto.moduleId !== undefined) {
      const newModuleId = BigInt(dto.moduleId);
      const mod = await this.prisma.module.findUnique({
        where: { id: newModuleId, ...ACTIVE },
        select: { courseId: true },
      });
      if (!mod || mod.courseId !== courseId) {
        throw new BadRequestException(
          'Chủ đề không tồn tại hoặc không thuộc khóa học này',
        );
      }
      dataToUpdate.module = { connect: { id: newModuleId } };
      // Chuyển chủ đề → xếp cuối chủ đề mới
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
      dataToUpdate.openAt = nextOpenAt;
    }
    if (dto.dueAt !== undefined) {
      dataToUpdate.dueAt = nextDueAt;
    }
    if (dto.maxScore !== undefined) {
      dataToUpdate.maxScore = new Prisma.Decimal(dto.maxScore);
    }
    let nextAllowLate = existing.allowLateSubmission;
    if (
      dto.allowLateSubmission !== undefined ||
      dto.allowTextSubmission !== undefined ||
      dto.allowFileSubmission !== undefined
    ) {
      // Gộp với giá trị hiện có để vẫn bảo đảm còn ít nhất một hình thức nộp bài
      const options = resolveSubmissionOptions({
        allowLateSubmission: dto.allowLateSubmission ?? existing.allowLateSubmission,
        allowTextSubmission: dto.allowTextSubmission ?? existing.allowTextSubmission,
        allowFileSubmission: dto.allowFileSubmission ?? existing.allowFileSubmission,
      });
      nextAllowLate = options.allowLateSubmission;
      Object.assign(dataToUpdate, options);
    }

    // CS-04: hạn chót nhận bài trễ — tắt nộp trễ thì bỏ hạn chót; phải ≥ hạn nộp
    const requestedCutoff = parseOptionalDate(dto.cutoffAt);
    let nextCutoffAt = requestedCutoff !== undefined ? requestedCutoff : existing.cutoffAt;
    if (!nextAllowLate) nextCutoffAt = null;
    if (nextCutoffAt && (Number.isNaN(nextCutoffAt.getTime()) || nextCutoffAt < nextDueAt)) {
      throw new BadRequestException(
        requestedCutoff === undefined
          ? `${CUTOFF_BEFORE_DUE_MESSAGE}. Hạn chót hiện tại (${formatVnDateTime(nextCutoffAt)}) sớm hơn hạn nộp mới — hãy dời hạn chót.`
          : CUTOFF_BEFORE_DUE_MESSAGE,
      );
    }
    if (!sameTime(nextCutoffAt, existing.cutoffAt)) dataToUpdate.cutoffAt = nextCutoffAt;

    const newDueAt = dto.dueAt !== undefined ? nextDueAt : null;
    const dueAtChanged = newDueAt !== null && newDueAt.getTime() !== existing.dueAt.getTime();
    const newMaxScore = dto.maxScore !== undefined ? new Prisma.Decimal(dto.maxScore) : null;
    const maxScoreChanged = newMaxScore !== null && !newMaxScore.equals(existing.maxScore);

    // CS-05: đổi chế độ công bố điểm
    let releaseOnSwitchOff = false;
    if (dto.manualGradeRelease !== undefined && dto.manualGradeRelease !== existing.manualGradeRelease) {
      if (dto.manualGradeRelease) {
        // Điểm đã hiện cho học viên thì không "giấu lại" được — tránh học viên thấy điểm rồi mất điểm
        const graded = await this.prisma.grade.count({ where: { gradeItem: { assignmentId } } });
        if (graded > 0) {
          throw new ConflictException(
            `Bài tập đã có ${graded} điểm hiển thị cho học viên, không thể chuyển sang công bố điểm thủ công`,
          );
        }
        dataToUpdate.manualGradeRelease = true;
        dataToUpdate.gradesReleasedAt = null;
      } else {
        // Tắt công bố thủ công khi chưa công bố = công bố ngay toàn bộ điểm đã chấm
        dataToUpdate.manualGradeRelease = false;
        if (!existing.gradesReleasedAt) {
          dataToUpdate.gradesReleasedAt = new Date();
          releaseOnSwitchOff = true;
        }
      }
    }

    const rescaled: Array<{ studentId: bigint; historyId: bigint; score: Prisma.Decimal; feedback: string | null }> = [];
    const updated = await this.prisma.$transaction(async (tx) => {
      if (maxScoreChanged && newMaxScore) {
        const grades = await tx.grade.findMany({
          where: { gradeItem: { assignmentId } },
          select: { id: true, gradeItemId: true, studentId: true, score: true, feedback: true },
        });
        if (grades.length > 0) {
          // CS-02: đã có điểm → giáo viên phải chọn rõ quy đổi hay giữ nguyên
          if (dto.rescale === undefined) {
            throw new ConflictException(
              `Bài tập đã có ${grades.length} điểm theo thang ${formatScore(existing.maxScore)}. ` +
                'Hãy chọn quy đổi điểm đã chấm sang thang mới hoặc giữ nguyên điểm.',
            );
          }
          if (dto.rescale) {
            const ratio = newMaxScore.div(existing.maxScore);
            for (const g of grades) {
              const score = g.score.mul(ratio).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              if (score.equals(g.score)) continue;
              await tx.grade.update({ where: { id: g.id }, data: { score } });
              const history = await tx.gradeHistory.create({
                data: {
                  gradeId: g.id,
                  gradeItemId: g.gradeItemId,
                  studentId: g.studentId,
                  oldScore: g.score,
                  newScore: score,
                  oldFeedback: g.feedback,
                  newFeedback: g.feedback,
                  actorType: ActorType.USER,
                  actorId: teacherId,
                  reason: `Đổi thang điểm ${formatScore(existing.maxScore)} → ${formatScore(newMaxScore)}`,
                },
                select: { id: true },
              });
              rescaled.push({ studentId: g.studentId, historyId: history.id, score, feedback: g.feedback });
            }
            await this.audit?.recordIn(tx, {
              actorId: teacherId,
              action: AuditAction.GRADE_RESCALED,
              entityType: 'Assignment',
              entityId: assignmentId,
              before: { maxScore: formatScore(existing.maxScore) },
              after: { maxScore: formatScore(newMaxScore), rescaledGrades: rescaled.length },
            });
          } else {
            // Giữ nguyên điểm: không cho hạ thang thấp hơn điểm đã chấm (vd. 88/10) làm sai điểm tổng kết
            const highest = grades.reduce((max, g) => (g.score.greaterThan(max) ? g.score : max), grades[0].score);
            if (highest.greaterThan(newMaxScore)) {
              throw new ConflictException(
                `Đã có điểm ${highest.toFixed(2)} cao hơn thang điểm mới ${newMaxScore.toFixed(2)}. ` +
                  'Hãy quy đổi điểm hoặc sửa các điểm này trước khi hạ thang điểm.',
              );
            }
          }
        }
      }

      const updatedAssignment = await tx.assignment.update({
        where: { id: assignmentId },
        data: dataToUpdate,
      });

      if (maxScoreChanged && newMaxScore) {
        await tx.gradeItem.update({
          where: { assignmentId },
          data: { maxScore: newMaxScore },
        });
      }

      if (dueAtChanged && newDueAt) {
        // Gia hạn → gỡ cờ trễ cho bài nằm trong hạn mới (có lợi cho học viên); rút hạn → KHÔNG phạt hồi tố.
        // Học viên có hạn riêng (CS-15) không theo hạn chung.
        const personal = await tx.assignmentOverride.findMany({
          where: { assignmentId, dueAt: { not: null } },
          select: { studentId: true },
        });
        await tx.submission.updateMany({
          where: {
            assignmentId,
            submittedAt: { lte: newDueAt },
            isLate: true,
            ...(personal.length > 0 && { studentId: { notIn: personal.map((p) => p.studentId) } }),
          },
          data: { isLate: false },
        });
      }

      // CS-31: lịch của bài đã đăng thay đổi → thông báo MỚI cho học viên (không chỉ sửa chữ thông báo cũ đã đọc).
      // NC-A3: ghi vào outbox trong CÙNG giao dịch — cập nhật thành công thì thông báo chắc chắn được phát.
      const scheduleChanged =
        !sameTime(updatedAssignment.openAt, existing.openAt) ||
        !sameTime(updatedAssignment.dueAt, existing.dueAt) ||
        !sameTime(updatedAssignment.cutoffAt, existing.cutoffAt);
      if (scheduleChanged && updatedAssignment.status === ActivityStatus.PUBLISHED) {
        await this.notifySchedule(updatedAssignment, tx);
      }

      return updatedAssignment;
    });

    await this.refreshPublishedNotification(updated);

    // Điểm quy đổi / điểm vừa được công bố do tắt công bố thủ công → báo học viên (một thông báo mỗi người)
    if (!isAssignmentGradeHidden(updated)) {
      for (const r of rescaled) {
        await postGradeNotification(this.notifications, {
          courseId,
          studentId: r.studentId,
          gradeHistoryId: r.historyId,
          activity: { kind: 'ASSIGNMENT', id: assignmentId, title: updated.title },
          score: r.score,
          maxScore: updated.maxScore,
          isUpdate: true,
          feedback: r.feedback,
        });
      }
    }
    if (releaseOnSwitchOff) {
      await this.notifyReleasedGrades(courseId, updated, new Set(rescaled.map((r) => r.studentId)));
    }

    await this.bumpGradebook(courseId);
    return this.formatAssignment(updated);
  }

  /**
   * CS-31: thông báo "lịch đã thay đổi". Có `tx` (NC-A3) → xếp vào outbox cùng giao dịch, lỗi làm giao dịch rollback;
   * không có `tx` → gửi ngay và không bao giờ làm hỏng thao tác cập nhật.
   */
  private async notifySchedule(
    a: {
      id: bigint;
      courseId: bigint;
      title: string;
      openAt: Date;
      dueAt: Date;
      cutoffAt: Date | null;
    },
    tx?: Prisma.TransactionClient,
  ) {
    if (!this.notifications) return;
    const input = {
        courseId: a.courseId,
        targetType: NotificationTarget.ASSIGNMENT,
        targetId: a.id,
        changeKey: [a.openAt.toISOString(), a.dueAt.toISOString(), a.cutoffAt?.toISOString() ?? 'none'].join('|'),
        title: `Bài tập đã đổi lịch: ${a.title}`,
        message: [
          `Hạn nộp mới: ${formatVnDateTime(a.dueAt)}`,
          a.cutoffAt ? `Nhận bài trễ tới: ${formatVnDateTime(a.cutoffAt)}` : null,
          a.openAt > new Date() ? `Mở nộp bài: ${formatVnDateTime(a.openAt)}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
    };
    if (tx) {
      await this.notifications.notifyScheduleChanged(input, tx);
      return;
    }
    try {
      await this.notifications.notifyScheduleChanged(input);
    } catch (err) {
      this.logger.error(`Không gửi được thông báo đổi lịch bài tập ${a.id}: ${(err as Error).message}`);
    }
  }

  /** Bài đã đăng mà đổi tên / hạn nộp / mô tả → thông báo "bài tập mới" đã gửi hiển thị thông tin mới */
  private async refreshPublishedNotification(a: {
    id: bigint;
    title: string;
    dueAt: Date;
    description: string | null;
    status: ActivityStatus;
  }) {
    if (!this.notifications || a.status === ActivityStatus.DRAFT) return;
    try {
      const m = NotificationMessages.assignmentPublished(a);
      await this.notifications.updateContent(m.eventKey, { title: m.title, message: m.message });
    } catch (err) {
      this.logger.error(`Không cập nhật được thông báo bài tập ${a.id}: ${(err as Error).message}`);
    }
  }

  /**
   * Xuất bản bài tập (DRAFT -> PUBLISHED)
   */
  async publish(courseId: bigint, assignmentId: bigint, transaction?: Prisma.TransactionClient) {
    if (transaction) return this.publishIn(transaction, courseId, assignmentId, false);
    const published = await this.prisma.$transaction((tx) => this.publishIn(tx, courseId, assignmentId, true));
    await this.bumpGradebook(courseId);
    return published;
  }

  private async publishIn(db: Prisma.TransactionClient, courseId: bigint, assignmentId: bigint, notify: boolean) {
    await assertCourseWritable(db, courseId);
    const existing = await db.assignment.findUnique({
      where: { id: assignmentId, ...ACTIVE },
    });

    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    if (existing.status !== ActivityStatus.DRAFT) {
      throw new ConflictException('Chỉ xuất bản được bài tập đang ở bản nháp');
    }

    if (existing.dueAt <= existing.openAt) {
      throw new BadRequestException(
        'Hạn nộp phải sau thời gian mở bài tập',
      );
    }

    // CS-10: giống đề kiểm tra — không xuất bản bài tập đã quá hạn nộp (học viên nhận thông báo rồi không nộp được)
    if (existing.dueAt <= new Date()) {
      throw new BadRequestException(
        `Hạn nộp (${formatVnDateTime(existing.dueAt)}) đã qua. Hãy dời hạn nộp trước khi xuất bản bài tập.`,
      );
    }

    const updated = await db.assignment.update({
      where: { id: assignmentId },
      data: {
        status: ActivityStatus.PUBLISHED,
        publishedAt: new Date(),
      },
    });

    // FR-EDU-102: báo cho học viên của khóa học (chỉ lần xuất bản đầu tiên — khóa sự kiện theo id bài tập).
    // Gọi từ giao dịch của người khác (kế hoạch giảng dạy) → nơi đó tự lo thông báo.
    if (notify) {
      await this.notifications?.notifyCourseStudents(courseId, NotificationMessages.assignmentPublished(updated), db);
    }

    return this.formatAssignment(updated);
  }

  /**
   * Đóng bài tập (PUBLISHED -> CLOSED)
   */
  async close(courseId: bigint, assignmentId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({
      where: { id: assignmentId, ...ACTIVE },
    });

    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    if (existing.status !== ActivityStatus.PUBLISHED) {
      throw new ConflictException('Chỉ đóng được bài tập đã xuất bản');
    }

    const updated = await this.prisma.assignment.update({
      where: { id: assignmentId },
      data: {
        status: ActivityStatus.CLOSED,
      },
    });

    await this.bumpGradebook(courseId);
    return this.formatAssignment(updated);
  }

  /**
   * CS-03: mở lại bài tập đã đóng (CLOSED -> PUBLISHED). Không gửi lại thông báo "bài tập mới";
   * nếu hạn nộp đã qua, giáo viên gia hạn (chung hoặc riêng từng học viên) sau khi mở lại.
   */
  async reopen(teacherId: bigint, courseId: bigint, assignmentId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({ where: { id: assignmentId, ...ACTIVE } });
    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }
    if (existing.status !== ActivityStatus.CLOSED) {
      throw new ConflictException('Chỉ có thể mở lại bài tập đã đóng');
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.assignment.update({
        where: { id: assignmentId },
        data: { status: ActivityStatus.PUBLISHED, hiddenFromCourse: false },
      });
      await this.audit?.recordIn(tx, {
        actorId: teacherId,
        action: AuditAction.ASSIGNMENT_REOPENED,
        entityType: 'Assignment',
        entityId: assignmentId,
        before: { status: existing.status },
        after: { status: row.status },
      });
      return row;
    });
    await this.bumpGradebook(courseId);
    return this.formatAssignment(updated);
  }

  /**
   * CS-03 / NC-A5: xóa bài tập = chuyển vào thùng rác của khóa học. Bài nộp, cột điểm, điểm và lịch sử điểm
   * được GIỮ NGUYÊN (sổ điểm / lịch tự ẩn mục đã xóa); khôi phục trong TRASH_RETENTION_DAYS ngày thì mọi thứ
   * hiện lại như cũ. Xóa vĩnh viễn (thùng rác) vẫn bị chặn khi còn dữ liệu học tập.
   */
  async remove(teacherId: bigint, courseId: bigint, assignmentId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({ where: { id: assignmentId, ...ACTIVE } });
    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }

    await this.prisma.$transaction(async (tx) => {
      // Điều kiện ACTIVE: hai lần bấm xóa đồng thời chỉ một lần có hiệu lực
      const moved = await tx.assignment.updateMany({
        where: { id: assignmentId, ...ACTIVE },
        data: { deletedAt: new Date(), deletedBy: teacherId },
      });
      if (moved.count === 0) throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
      await this.audit?.recordIn(tx, {
        actorId: teacherId,
        action: AuditAction.ASSIGNMENT_DELETED,
        entityType: 'Assignment',
        entityId: assignmentId,
        before: {
          title: existing.title,
          status: existing.status,
          moduleId: existing.moduleId.toString(),
          dueAt: existing.dueAt.toISOString(),
        },
        after: { trashed: true },
      });
    });

    // Thu hồi các thông báo trỏ tới bài tập đã xóa (bài tập mới, đổi lịch…) — liên kết sẽ dẫn tới trang 404
    try {
      await this.notifications?.retract({ targetType: NotificationTarget.ASSIGNMENT, targetId: assignmentId });
    } catch (err) {
      this.logger.error(`Không thu hồi được thông báo của bài tập ${assignmentId}: ${(err as Error).message}`);
    }
    await this.bumpGradebook(courseId);
    return { id: assignmentId.toString(), deleted: true, trashed: true };
  }

  /**
   * CS-05: công bố điểm (bài tập bật công bố thủ công). Một lần công bố → mỗi học viên có điểm nhận MỘT thông báo.
   * Sau khi công bố, điểm chấm / sửa sau đó hiện ngay (kèm thu hồi thông báo điểm cũ).
   */
  async releaseGrades(teacherId: bigint, courseId: bigint, assignmentId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    const existing = await this.prisma.assignment.findUnique({ where: { id: assignmentId, ...ACTIVE } });
    if (!existing || existing.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }
    if (!existing.manualGradeRelease) {
      throw new ConflictException('Bài tập không bật công bố điểm thủ công — điểm đã hiện cho học viên ngay khi chấm');
    }
    if (existing.gradesReleasedAt) {
      throw new ConflictException(`Điểm đã được công bố lúc ${formatVnDateTime(existing.gradesReleasedAt)}`);
    }
    const releasedAt = new Date();
    const released = await this.prisma.$transaction(async (tx) => {
      // Điều kiện gradesReleasedAt = null: hai lần bấm đồng thời chỉ một lần có hiệu lực
      const { count } = await tx.assignment.updateMany({
        where: { id: assignmentId, gradesReleasedAt: null },
        data: { gradesReleasedAt: releasedAt },
      });
      if (count === 0) throw new ConflictException('Điểm vừa được công bố');
      const graded = await tx.grade.count({ where: { gradeItem: { assignmentId } } });
      await this.audit?.recordIn(tx, {
        actorId: teacherId,
        action: AuditAction.GRADES_RELEASED,
        entityType: 'Assignment',
        entityId: assignmentId,
        after: { gradesReleasedAt: releasedAt.toISOString(), gradedStudents: graded },
      });
      return graded;
    });
    const updated = { ...existing, gradesReleasedAt: releasedAt };
    const notified = await this.notifyReleasedGrades(courseId, updated);
    await this.bumpGradebook(courseId);
    return { ...this.formatAssignment(updated), releasedCount: released, notifiedCount: notified };
  }

  /** Gửi một thông báo điểm cho mỗi học viên đang học có điểm (bỏ qua những người đã được báo trong `skip`) */
  private async notifyReleasedGrades(
    courseId: bigint,
    assignment: { id: bigint; title: string; maxScore: Prisma.Decimal },
    skip: Set<bigint> = new Set(),
  ): Promise<number> {
    if (!this.notifications) return 0;
    try {
      const grades = await this.prisma.grade.findMany({
        where: {
          gradeItem: { assignmentId: assignment.id },
          student: { enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } } },
        },
        select: {
          studentId: true,
          score: true,
          feedback: true,
          histories: { orderBy: { id: 'desc' }, take: 1, select: { id: true } },
        },
      });
      let sent = 0;
      for (const g of grades) {
        const historyId = g.histories[0]?.id;
        if (skip.has(g.studentId) || historyId === undefined) continue;
        sent += await postGradeNotification(this.notifications, {
          courseId,
          studentId: g.studentId,
          gradeHistoryId: historyId,
          activity: { kind: 'ASSIGNMENT', id: assignment.id, title: assignment.title },
          score: g.score,
          maxScore: assignment.maxScore,
          isUpdate: false,
          feedback: g.feedback,
        });
      }
      return sent;
    } catch (err) {
      this.logger.error(`Không gửi được thông báo công bố điểm bài tập ${assignment.id}: ${(err as Error).message}`);
      return 0;
    }
  }

  // ===========================================================================
  // HẠN RIÊNG THEO HỌC VIÊN (CS-15)
  // ===========================================================================

  private async loadOwnedAssignment(courseId: bigint, assignmentId: bigint) {
    const assignment = await this.prisma.assignment.findUnique({ where: { id: assignmentId, ...ACTIVE } });
    if (!assignment || assignment.courseId !== courseId) {
      throw new NotFoundException('Bài tập không tồn tại trong khóa học này');
    }
    return assignment;
  }

  private formatOverride(o: {
    studentId: bigint;
    dueAt: Date | null;
    cutoffAt: Date | null;
    updatedAt: Date;
    student?: { fullName: string; email: string } | null;
  }) {
    return {
      studentId: o.studentId.toString(),
      studentName: o.student?.fullName ?? null,
      studentEmail: o.student?.email ?? null,
      dueAt: o.dueAt,
      cutoffAt: o.cutoffAt,
      updatedAt: o.updatedAt,
    };
  }

  async listOverrides(courseId: bigint, assignmentId: bigint) {
    await this.loadOwnedAssignment(courseId, assignmentId);
    const rows = await this.prisma.assignmentOverride.findMany({
      where: { assignmentId },
      include: { student: { select: { fullName: true, email: true } } },
      orderBy: { student: { fullName: 'asc' } },
    });
    return rows.map((o) => this.formatOverride(o));
  }

  async upsertOverride(
    teacherId: bigint,
    courseId: bigint,
    assignmentId: bigint,
    studentId: bigint,
    dto: UpsertAssignmentOverrideDto,
  ) {
    await assertCourseWritable(this.prisma, courseId);
    const assignment = await this.loadOwnedAssignment(courseId, assignmentId);
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { uk_enrollments_course_student: { courseId, studentId } },
      select: { status: true },
    });
    if (enrollment?.status !== EnrollmentStatus.ACTIVE) {
      throw new NotFoundException('Học viên không thuộc khóa học này');
    }

    const dueAt = parseOptionalDate(dto.dueAt) ?? null;
    const cutoffAt = parseOptionalDate(dto.cutoffAt) ?? null;
    if (!dueAt && !cutoffAt) {
      throw new BadRequestException('Cần nhập hạn nộp riêng hoặc hạn chót nộp trễ riêng');
    }
    if (dueAt && dueAt <= assignment.openAt) {
      throw new BadRequestException('Hạn nộp riêng phải sau thời gian mở bài tập');
    }
    if (cutoffAt && !assignment.allowLateSubmission) {
      throw new BadRequestException('Bài tập không cho nộp trễ nên không đặt được hạn chót nộp trễ riêng');
    }
    if (cutoffAt && cutoffAt < (dueAt ?? assignment.dueAt)) {
      throw new BadRequestException('Hạn chót nộp trễ riêng phải sau hoặc bằng hạn nộp của học viên');
    }

    const key = { uk_assignment_overrides_assignment_student: { assignmentId, studentId } };
    const saved = await this.prisma.$transaction(async (tx) => {
      const before = await tx.assignmentOverride.findUnique({ where: key });
      const row = await tx.assignmentOverride.upsert({
        where: key,
        create: { assignmentId, studentId, dueAt, cutoffAt, createdBy: teacherId },
        update: { dueAt, cutoffAt },
        include: { student: { select: { fullName: true, email: true } } },
      });
      // Gia hạn riêng → bài đã nộp trong hạn mới không còn bị tính trễ (không phạt hồi tố khi rút hạn)
      const effective = effectiveDeadline(assignment, row);
      await tx.submission.updateMany({
        where: { assignmentId, studentId, isLate: true, submittedAt: { lte: effective.dueAt } },
        data: { isLate: false },
      });
      await this.audit?.recordIn(tx, {
        actorId: teacherId,
        action: AuditAction.OVERRIDE_CHANGED,
        entityType: 'Assignment',
        entityId: assignmentId,
        before: before
          ? { studentId: studentId.toString(), dueAt: before.dueAt?.toISOString() ?? null, cutoffAt: before.cutoffAt?.toISOString() ?? null }
          : null,
        after: { studentId: studentId.toString(), dueAt: dueAt?.toISOString() ?? null, cutoffAt: cutoffAt?.toISOString() ?? null },
      });
      // Báo riêng cho học viên được gia hạn (chỉ khi bài đã đăng) — outbox cùng giao dịch (NC-A3)
      if (assignment.status === ActivityStatus.PUBLISHED && this.notifications) {
        await this.notifications.createMany(
          {
            recipientIds: [studentId],
            courseId,
            eventKey: buildNotificationEventKey(
              NotificationEventSeed.scheduleChanged(
                NotificationTarget.ASSIGNMENT,
                assignmentId,
                `override:${studentId}:${effective.dueAt.toISOString()}|${effective.cutoffAt?.toISOString() ?? 'none'}`,
              ),
            ),
            type: NotificationType.ACTIVITY_UPDATED,
            title: `Bạn được gia hạn bài tập: ${assignment.title}`,
            message: [
              `Hạn nộp của bạn: ${formatVnDateTime(effective.dueAt)}`,
              effective.cutoffAt ? `Nhận bài trễ tới: ${formatVnDateTime(effective.cutoffAt)}` : null,
            ]
              .filter(Boolean)
              .join(' · '),
            targetType: NotificationTarget.ASSIGNMENT,
            targetId: assignmentId,
          },
          tx,
        );
      }
      return row;
    });
    await this.bumpGradebook(courseId);

    return this.formatOverride(saved);
  }

  async deleteOverride(teacherId: bigint, courseId: bigint, assignmentId: bigint, studentId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    await this.loadOwnedAssignment(courseId, assignmentId);
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.assignmentOverride.findUnique({
        where: { uk_assignment_overrides_assignment_student: { assignmentId, studentId } },
      });
      if (!before) throw new NotFoundException('Học viên chưa có hạn riêng cho bài tập này');
      await tx.assignmentOverride.delete({ where: { id: before.id } });
      await this.audit?.recordIn(tx, {
        actorId: teacherId,
        action: AuditAction.OVERRIDE_CHANGED,
        entityType: 'Assignment',
        entityId: assignmentId,
        before: {
          studentId: studentId.toString(),
          dueAt: before.dueAt?.toISOString() ?? null,
          cutoffAt: before.cutoffAt?.toISOString() ?? null,
        },
        after: null,
      });
    });
    await this.bumpGradebook(courseId);
    return { studentId: studentId.toString(), deleted: true };
  }

  /** Vị trí kế tiếp trong chủ đề — sau mọi bài học, bài tập và đề kiểm tra còn hoạt động (chung một dãy, CS-25) */
  private nextOrderIndex(moduleId: bigint, db: Prisma.TransactionClient = this.prisma): Promise<number> {
    return nextModuleItemOrder(db, moduleId);
  }

  /**
   * Bài tập trả cho học viên: hạn nộp / hạn chót là hạn hiệu lực của chính học viên (gồm hạn riêng),
   * mô tả ẩn tới giờ mở (CS-10).
   */
  private formatForStudent(
    assignment: AssignmentRow,
    extra: {
      gradeItemId?: bigint;
      mySubmission: MySubmissionSummary | null;
      override: { dueAt: Date | null; cutoffAt: Date | null } | null;
    },
  ) {
    const deadline = effectiveDeadline(assignment, extra.override);
    const notOpenYet = assignment.openAt > new Date();
    return {
      ...this.formatAssignment(
        {
          ...assignment,
          dueAt: deadline.dueAt,
          cutoffAt: deadline.cutoffAt,
          description: notOpenYet ? null : assignment.description,
        },
        { gradeItemId: extra.gradeItemId, mySubmission: extra.mySubmission },
      ),
      /** Mô tả bị ẩn vì chưa tới giờ mở */
      descriptionHidden: notOpenYet && Boolean(assignment.description),
      /** Hạn nộp hiển thị là hạn riêng giáo viên đặt cho học viên này */
      hasPersonalDeadline: deadline.hasOverride,
    };
  }

  private formatAssignment(
    assignment: AssignmentRow,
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
      cutoffAt: assignment.cutoffAt ?? null,
      manualGradeRelease: assignment.manualGradeRelease ?? false,
      gradesReleasedAt: assignment.gradesReleasedAt ?? null,
      status: assignment.status,
      hiddenFromCourse: assignment.hiddenFromCourse ?? false,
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

interface AssignmentRow {
  hiddenFromCourse?: boolean;
  id: bigint;
  courseId: bigint;
  moduleId: bigint;
  createdBy: bigint;
  title: string;
  description: string | null;
  maxScore: Prisma.Decimal | number | string;
  openAt: Date;
  dueAt: Date;
  cutoffAt?: Date | null;
  manualGradeRelease?: boolean;
  gradesReleasedAt?: Date | null;
  status: ActivityStatus;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  allowLateSubmission?: boolean;
  allowTextSubmission?: boolean;
  allowFileSubmission?: boolean;
  orderIndex?: number;
}


export interface MySubmissionSummary {
  id: string;
  status: SubmissionStatus;
  isLate: boolean;
  submittedAt: Date;
  firstSubmittedAt: Date | null;
}

/** Tóm tắt bài nộp của học viên gắn kèm bài tập (chi tiết lấy ở SubmissionService) */
function toMySubmission(
  submission?: {
    id: bigint;
    status: SubmissionStatus;
    isLate: boolean;
    submittedAt: Date;
    firstSubmittedAt?: Date | null;
  } | null,
): MySubmissionSummary | null {
  if (!submission) return null;
  return {
    id: submission.id.toString(),
    status: submission.status,
    isLate: submission.isLate,
    submittedAt: submission.submittedAt,
    firstSubmittedAt: submission.firstSubmittedAt ?? submission.submittedAt,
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
 * Phải còn ít nhất một hình thức nộp, nếu không học viên không thể nộp bài.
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
      'Cần bật ít nhất một hình thức nộp bài: văn bản hoặc tệp đính kèm',
    );
  }
  return options;
}
