import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { NotificationService } from '../notification/notification.service.js';
import { NotificationMessages } from '../notification/notification-messages.js';
import {
  ActivityStatus,
  ActorType,
  CourseStatus,
  EnrollmentStatus,
  GradeCategory,
  GradingMethod,
  NotificationType,
  SubmissionStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  calculateGradebookMatrix,
  formatDecimal,
  validateWeightsSumTo100,
  type CalculatedMatrix,
  type CalculatorGradeItem,
} from './gradebook-calculator.js';
import {
  buildGradebookCsv,
  buildGradebookXlsx,
  type GradebookExportFile,
  type GradebookExportFormat,
} from './gradebook-export.js';
import {
  htmlToPlainText,
  sanitizeRichHtml,
} from '../learning-content/utils/html-sanitizer.js';
import type { UpdateGradeConfigDto } from './dto/update-grade-config.dto.js';
import type { UpdateGradeDto } from './dto/update-grade.dto.js';
import { QuizGradeSyncService } from '../quiz-attempt/quiz-grade-sync.service.js';

export interface GradebookViewer {
  id: bigint;
  role: UserRole;
}

const DEFAULT_WEIGHT = new Prisma.Decimal('50.00');
const ZERO = new Prisma.Decimal(0);
const TEN = new Prisma.Decimal(10);
const DEFAULT_OVERRIDE_REASON = 'Giáo viên sửa điểm trong sổ điểm';
/** Trung bình lớp chỉ hiện cho sinh viên khi có ít nhất ngần này sinh viên có điểm (tránh suy ra điểm người khác) */
export const MIN_GRADED_FOR_CLASS_AVERAGE = 5;

/** Chỉ đầu điểm gắn với hoạt động đã công bố / đã đóng mới xuất hiện trong sổ điểm */
const ACTIVE_STATUSES = new Set<ActivityStatus>([
  ActivityStatus.PUBLISHED,
  ActivityStatus.CLOSED,
]);

/** Nhận xét gõ dạng văn bản thuần → bọc thành đoạn HTML để hiển thị đồng nhất với chấm bài nộp */
function normalizeFeedback(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const html = /<[a-z][\s\S]*>/i.test(trimmed)
    ? trimmed
    : trimmed
        .split(/\n{2,}/)
        .map((p) => `<p>${p.replace(/\n/g, '<br />')}</p>`)
        .join('');
  const sanitized = sanitizeRichHtml(html);
  const isEmpty = htmlToPlainText(sanitized).length === 0 && !/<img\b/i.test(sanitized);
  return isEmpty ? null : sanitized;
}

@Injectable()
export class GradebookService {
  constructor(
    private readonly prisma: PrismaService,
    // Tùy chọn để unit test cũ (new GradebookService(prisma)) vẫn chạy; dùng khi xóa điểm ghi đè đề kiểm tra
    @Optional() private readonly quizGradeSync?: QuizGradeSyncService,
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  /**
   * Xác thực quyền truy cập: TEACHER sở hữu khóa học.
   * `allowAdminView`: thao tác chỉ đọc (xem sổ điểm, xuất file, lịch sử) — quản trị viên được xem mọi khóa học
   * nhưng không bao giờ được sửa điểm / trọng số.
   * Tất cả trường hợp khác (TEACHER khác IDOR, STUDENT, hoặc khóa học không tồn tại) đều trả về 404 Not Found.
   */
  async assertTeacherOwnerOr404(
    courseId: bigint,
    viewer: GradebookViewer,
    { allowAdminView = false }: { allowAdminView?: boolean } = {},
  ) {
    const adminViewing = allowAdminView && viewer.role === UserRole.ADMIN;
    if (viewer.role !== UserRole.TEACHER && !adminViewing) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        ownerId: true,
        name: true,
        courseCode: true,
        status: true,
      },
    });

    if (!course || (!adminViewing && course.ownerId !== viewer.id)) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    return course;
  }

  /**
   * Sinh viên: phải có Enrollment ACTIVE trong khóa học. Mọi trường hợp khác (IDOR, đã bị gỡ, không phải sinh viên)
   * đều trả về 404 để không lộ sự tồn tại của khóa học.
   */
  private async assertActiveStudentOr404(courseId: bigint, viewer: GradebookViewer) {
    if (viewer.role !== UserRole.STUDENT) {
      throw new NotFoundException('Khóa học không tồn tại');
    }
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { uk_enrollments_course_student: { courseId, studentId: viewer.id } },
      select: {
        status: true,
        course: {
          select: {
            id: true,
            name: true,
            courseCode: true,
            status: true,
            owner: { select: { fullName: true } },
          },
        },
      },
    });
    if (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE) {
      throw new NotFoundException('Khóa học không tồn tại');
    }
    return enrollment.course;
  }

  /** Lấy cấu hình trọng số điểm của khóa học (mặc định 50.00 / 50.00 nếu chưa tạo) */
  async getGradeConfig(courseId: bigint, viewer: GradebookViewer) {
    await this.assertTeacherOwnerOr404(courseId, viewer, { allowAdminView: true });

    const config = await this.prisma.gradeConfig.findUnique({
      where: { courseId },
    });

    if (!config) {
      return {
        courseId: courseId.toString(),
        assignmentWeight: formatDecimal(DEFAULT_WEIGHT),
        quizWeight: formatDecimal(DEFAULT_WEIGHT),
        isDefault: true,
        updatedAt: null,
      };
    }

    return {
      courseId: courseId.toString(),
      assignmentWeight: formatDecimal(config.assignmentWeight),
      quizWeight: formatDecimal(config.quizWeight),
      isDefault: false,
      updatedAt: config.updatedAt,
    };
  }

  /** Cập nhật cấu hình trọng số điểm (validate tổng = 100% bằng Decimal) */
  async updateGradeConfig(
    courseId: bigint,
    viewer: GradebookViewer,
    dto: UpdateGradeConfigDto,
  ) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer);

    if (course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(
        'Khóa học đã lưu trữ (chỉ đọc), không thể thay đổi cấu hình trọng số điểm',
      );
    }

    if (!validateWeightsSumTo100(dto.assignmentWeight, dto.quizWeight)) {
      throw new BadRequestException(
        'Tổng trọng số bài tập và đề kiểm tra phải bằng đúng 100%',
      );
    }

    const assignmentWeight = new Prisma.Decimal(dto.assignmentWeight).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const quizWeight = new Prisma.Decimal(dto.quizWeight).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP,
    );

    const saved = await this.prisma.gradeConfig.upsert({
      where: { courseId },
      create: {
        courseId,
        assignmentWeight,
        quizWeight,
      },
      update: {
        assignmentWeight,
        quizWeight,
      },
    });

    return {
      courseId: courseId.toString(),
      assignmentWeight: formatDecimal(saved.assignmentWeight),
      quizWeight: formatDecimal(saved.quizWeight),
      isDefault: false,
      updatedAt: saved.updatedAt,
    };
  }

  /**
   * Tính ma trận sổ điểm của khóa học: sinh viên ACTIVE × đầu điểm hợp lệ (PUBLISHED/CLOSED, maxScore > 0).
   * Dùng chung cho giáo viên xem, xuất tệp và sinh viên xem điểm của mình.
   */
  private async computeMatrix(courseId: bigint) {
    const [config, enrollments, rawGradeItems] = await Promise.all([
      this.prisma.gradeConfig.findUnique({ where: { courseId } }),
      this.prisma.enrollment.findMany({
        where: { courseId, status: EnrollmentStatus.ACTIVE },
        select: {
          joinedAt: true,
          student: {
            select: {
              id: true,
              fullName: true,
              email: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { student: { fullName: 'asc' } },
      }),
      this.prisma.gradeItem.findMany({
        where: { courseId },
        include: {
          assignment: {
            select: { id: true, title: true, status: true, dueAt: true },
          },
          quiz: {
            select: { id: true, title: true, status: true, dueAt: true },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const assignmentWeight = config?.assignmentWeight ?? DEFAULT_WEIGHT;
    const quizWeight = config?.quizWeight ?? DEFAULT_WEIGHT;

    const validItems: CalculatorGradeItem[] = [];
    for (const gi of rawGradeItems) {
      if (!gi.maxScore.greaterThan(ZERO)) continue;
      if (gi.assignment && ACTIVE_STATUSES.has(gi.assignment.status)) {
        validItems.push({
          id: gi.id.toString(),
          category: gi.category,
          sourceId: gi.assignment.id.toString(),
          title: gi.assignment.title,
          maxScore: gi.maxScore,
          status: gi.assignment.status,
          dueAt: gi.assignment.dueAt,
        });
      } else if (gi.quiz && ACTIVE_STATUSES.has(gi.quiz.status)) {
        validItems.push({
          id: gi.id.toString(),
          category: gi.category,
          sourceId: gi.quiz.id.toString(),
          title: gi.quiz.title,
          maxScore: gi.maxScore,
          status: gi.quiz.status,
          dueAt: gi.quiz.dueAt,
        });
      }
    }

    const validItemIds = validItems.map((i) => BigInt(i.id));
    const studentIds = enrollments.map((e) => e.student.id);

    const rawGrades =
      validItemIds.length > 0 && studentIds.length > 0
        ? await this.prisma.grade.findMany({
            where: {
              gradeItemId: { in: validItemIds },
              studentId: { in: studentIds },
            },
            select: {
              gradeItemId: true,
              studentId: true,
              score: true,
              gradingMethod: true,
              gradedAt: true,
            },
          })
        : [];

    const matrix = calculateGradebookMatrix({
      assignmentWeight,
      quizWeight,
      items: validItems,
      students: enrollments.map((e) => ({
        id: e.student.id.toString(),
        fullName: e.student.fullName,
        email: e.student.email,
        avatarUrl: e.student.avatarUrl,
        joinedAt: e.joinedAt,
      })),
      grades: rawGrades.map((g) => ({
        gradeItemId: g.gradeItemId.toString(),
        studentId: g.studentId.toString(),
        score: g.score,
        gradingMethod: g.gradingMethod,
        gradedAt: g.gradedAt,
      })),
    });

    return {
      matrix,
      config: {
        assignmentWeight: formatDecimal(assignmentWeight),
        quizWeight: formatDecimal(quizWeight),
        isDefault: !config,
        updatedAt: config?.updatedAt ?? null,
      },
    };
  }

  /**
   * API Matrix Sổ điểm: Danh sách sinh viên ACTIVE × Đầu điểm (Assignment + Quiz đã PUBLISHED/CLOSED),
   * kèm điểm trung bình từng nhóm, điểm tổng kết chuẩn hóa trọng số và trung bình chung của khóa học.
   */
  async getGradebook(courseId: bigint, viewer: GradebookViewer) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer, { allowAdminView: true });
    const { matrix, config } = await this.computeMatrix(courseId);

    return {
      course: {
        id: course.id.toString(),
        name: course.name,
        courseCode: course.courseCode,
        status: course.status,
      },
      config,
      ...matrix,
    };
  }

  // ===========================================================================
  // XUẤT SỔ ĐIỂM (CSV / EXCEL) — giáo viên chủ khóa học
  // ===========================================================================

  async exportGradebook(
    courseId: bigint,
    viewer: GradebookViewer,
    format: GradebookExportFormat,
  ): Promise<GradebookExportFile> {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer, { allowAdminView: true });
    const { matrix, config } = await this.computeMatrix(courseId);
    const input = {
      course: { name: course.name, courseCode: course.courseCode },
      config,
      matrix,
      exportedAt: new Date(),
    };
    return format === 'xlsx' ? buildGradebookXlsx(input) : buildGradebookCsv(input);
  }

  // ===========================================================================
  // SỬA ĐIỂM THỦ CÔNG — giáo viên chủ khóa học
  // ===========================================================================

  /** Đầu điểm phải thuộc khóa học, hoạt động đã công bố / đóng và có thang điểm > 0 */
  private async loadEditableGradeItem(courseId: bigint, gradeItemId: bigint) {
    const item = await this.prisma.gradeItem.findUnique({
      where: { id: gradeItemId },
      include: {
        assignment: { select: { id: true, title: true, status: true } },
        quiz: { select: { id: true, title: true, status: true } },
      },
    });
    if (!item || item.courseId !== courseId) {
      throw new NotFoundException('Đầu điểm không tồn tại trong khóa học này');
    }
    const status = item.assignment?.status ?? item.quiz?.status ?? null;
    if (!status || !ACTIVE_STATUSES.has(status)) {
      throw new ConflictException('Hoạt động chưa được công bố, chưa thể nhập điểm');
    }
    if (!item.maxScore.greaterThan(ZERO)) {
      throw new ConflictException('Đầu điểm chưa có thang điểm, chưa thể nhập điểm');
    }
    return item;
  }

  private async assertStudentEnrolledOr404(courseId: bigint, studentId: bigint) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { uk_enrollments_course_student: { courseId, studentId } },
      select: { status: true, student: { select: { id: true, fullName: true, role: true } } },
    });
    if (
      !enrollment ||
      enrollment.status !== EnrollmentStatus.ACTIVE ||
      enrollment.student.role !== UserRole.STUDENT
    ) {
      throw new NotFoundException('Sinh viên không thuộc khóa học này');
    }
    return enrollment.student;
  }

  private formatCell(grade: {
    score: Prisma.Decimal;
    feedback: string | null;
    gradingMethod: GradingMethod;
    gradedAt: Date;
    gradedBy: bigint | null;
    grader?: { fullName: string } | null;
  }, maxScore: Prisma.Decimal, category: GradeCategory) {
    return {
      score: formatDecimal(grade.score),
      scoreOn10: formatDecimal(grade.score.div(maxScore).mul(TEN)),
      feedback: grade.feedback,
      gradingMethod: grade.gradingMethod,
      // Đề kiểm tra chấm tự động nhưng giáo viên đã sửa tay → ghi đè, không bị chấm lại khi có lượt mới
      overridden: category === GradeCategory.QUIZ && grade.gradingMethod === GradingMethod.MANUAL,
      gradedAt: grade.gradedAt,
      gradedBy: grade.grader?.fullName ?? null,
    };
  }

  /**
   * Sửa / nhập điểm thủ công một ô (đầu điểm × sinh viên): upsert Grade + ghi GradeHistory trong cùng transaction.
   * Với bài tập: bài nộp (nếu có) chuyển sang GRADED. Với đề kiểm tra: điểm trở thành ghi đè thủ công.
   */
  async updateGrade(
    courseId: bigint,
    viewer: GradebookViewer,
    gradeItemId: bigint,
    studentId: bigint,
    dto: UpdateGradeDto,
  ) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer);
    if (course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException('Khóa học đã lưu trữ (chỉ đọc), không thể sửa điểm');
    }
    const item = await this.loadEditableGradeItem(courseId, gradeItemId);
    await this.assertStudentEnrolledOr404(courseId, studentId);

    const maxScore = Number(item.maxScore);
    if (!Number.isFinite(dto.score) || dto.score < 0 || dto.score > maxScore) {
      throw new BadRequestException(`Điểm phải nằm trong khoảng 0 – ${formatDecimal(item.maxScore)}`);
    }
    const score = new Prisma.Decimal(dto.score.toFixed(2));
    const feedbackProvided = dto.feedback !== undefined;
    const nextFeedback = feedbackProvided ? normalizeFeedback(dto.feedback) : null;
    const reason = dto.reason?.trim() || DEFAULT_OVERRIDE_REASON;

    // Hai người cùng nhập điểm lần đầu cho một ô → người sau gặp trùng khóa: báo 409 rõ ràng thay vì lỗi 500
    const { grade: saved, historyId, isUpdate } = await this.prisma
      .$transaction(async (tx) => {
        const existing = await tx.grade.findUnique({
          where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
          select: { id: true, score: true, feedback: true },
        });
        const cleanFeedback = feedbackProvided ? nextFeedback : (existing?.feedback ?? null);
        const unchanged =
          existing !== null &&
          existing.score.equals(score) &&
          (existing.feedback ?? null) === cleanFeedback;
  
        const grade = await tx.grade.upsert({
          where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
          create: {
            gradeItemId,
            studentId,
            score,
            feedback: cleanFeedback,
            gradingMethod: GradingMethod.MANUAL,
            gradedBy: viewer.id,
            gradedAt: new Date(),
          },
          // Lưu lại y nguyên → không đụng gì: nếu vẫn đổi gradingMethod thành MANUAL thì điểm chấm tự động
          // của đề kiểm tra bị "đóng băng" (các lượt làm sau không còn cập nhật sổ điểm) mà không ai hay
          update: unchanged
            ? {}
            : {
                score,
                feedback: cleanFeedback,
                gradingMethod: GradingMethod.MANUAL,
                gradedBy: viewer.id,
                gradedAt: new Date(),
              },
          include: { grader: { select: { fullName: true } } },
        });
  
        // Lịch sử: chỉ ghi khi điểm / nhận xét thật sự thay đổi (idempotent khi bấm lưu lại)
        let historyId: bigint | null = null;
        if (!unchanged) {
          ({ id: historyId } = await tx.gradeHistory.create({
            data: {
              gradeId: grade.id,
              gradeItemId,
              studentId,
              oldScore: existing?.score ?? null,
              newScore: score,
              oldFeedback: existing?.feedback ?? null,
              newFeedback: cleanFeedback,
              actorType: ActorType.USER,
              actorId: viewer.id,
              reason,
            },
            select: { id: true },
          }));
        }
  
        if (item.assignment) {
          await tx.submission.updateMany({
            where: { assignmentId: item.assignment.id, studentId, status: SubmissionStatus.SUBMITTED },
            data: { status: SubmissionStatus.GRADED },
          });
        }
        return { grade, historyId, isUpdate: existing !== null };
      })
      .catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new ConflictException('Điểm của sinh viên này vừa được người khác cập nhật, vui lòng tải lại sổ điểm');
        }
        throw err;
      });

    // Điểm thay đổi thật sự → báo cho sinh viên (lưu lại y nguyên thì không báo)
    const activity = item.assignment
      ? { kind: 'ASSIGNMENT' as const, id: item.assignment.id, title: item.assignment.title }
      : item.quiz
        ? { kind: 'QUIZ' as const, id: item.quiz.id, title: item.quiz.title }
        : null;
    if (historyId !== null && activity) {
      await this.notifications?.createMany({
        recipientIds: [studentId],
        courseId,
        ...NotificationMessages.gradePosted({
          gradeHistoryId: historyId,
          activity,
          score: saved.score,
          maxScore: item.maxScore,
          isUpdate,
          feedback: saved.feedback,
        }),
      });
    }

    return {
      gradeItemId: gradeItemId.toString(),
      studentId: studentId.toString(),
      category: item.category,
      maxScore: formatDecimal(item.maxScore),
      ...this.formatCell(saved, item.maxScore, item.category),
    };
  }

  private formatHistory(entries: Array<{
    id: bigint;
    oldScore: Prisma.Decimal | null;
    newScore: Prisma.Decimal | null;
    oldFeedback: string | null;
    newFeedback: string | null;
    actorType: ActorType;
    actor: { fullName: string } | null;
    reason: string | null;
    changedAt: Date;
  }>) {
    return entries.map((h) => ({
      id: h.id.toString(),
      oldScore: h.oldScore ? formatDecimal(h.oldScore) : null,
      newScore: h.newScore ? formatDecimal(h.newScore) : null,
      oldFeedback: h.oldFeedback,
      newFeedback: h.newFeedback,
      actorType: h.actorType,
      actorName: h.actorType === ActorType.SYSTEM ? 'Hệ thống' : (h.actor?.fullName ?? 'Giáo viên'),
      reason: h.reason,
      changedAt: h.changedAt,
    }));
  }

  /** Lịch sử thay đổi điểm của một ô — giáo viên chủ khóa học */
  async getGradeHistory(
    courseId: bigint,
    viewer: GradebookViewer,
    gradeItemId: bigint,
    studentId: bigint,
  ) {
    await this.assertTeacherOwnerOr404(courseId, viewer, { allowAdminView: true });
    const item = await this.prisma.gradeItem.findUnique({
      where: { id: gradeItemId },
      select: { id: true, courseId: true, category: true, maxScore: true },
    });
    if (!item || item.courseId !== courseId) {
      throw new NotFoundException('Đầu điểm không tồn tại trong khóa học này');
    }
    const [grade, histories] = await Promise.all([
      this.prisma.grade.findUnique({
        where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
        include: { grader: { select: { fullName: true } } },
      }),
      // Lịch sử theo (đầu điểm, sinh viên): vẫn còn sau khi điểm bị xóa / bỏ chấm
      this.prisma.gradeHistory.findMany({
        where: { gradeItemId, studentId },
        orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
        include: { actor: { select: { fullName: true } } },
      }),
    ]);
    return {
      gradeItemId: gradeItemId.toString(),
      studentId: studentId.toString(),
      current: grade ? this.formatCell(grade, item.maxScore, item.category) : null,
      history: this.formatHistory(histories),
    };
  }

  /**
   * Xóa điểm một ô (giáo viên chủ khóa học): ghi lịch sử "đã xóa" rồi xóa Grade trong cùng transaction.
   * Bài tập: bài nộp (nếu có) trở về "đã nộp, chưa chấm". Đề kiểm tra: bỏ ghi đè → tính lại điểm tự động từ các lượt làm.
   */
  async deleteGrade(
    courseId: bigint,
    viewer: GradebookViewer,
    gradeItemId: bigint,
    studentId: bigint,
    reason?: string,
  ) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer);
    if (course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException('Khóa học đã lưu trữ (chỉ đọc), không thể xóa điểm');
    }
    const item = await this.loadEditableGradeItem(courseId, gradeItemId);
    await this.assertStudentEnrolledOr404(courseId, studentId);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.grade.findUnique({
        where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
        select: { id: true, score: true, feedback: true },
      });
      if (!existing) throw new NotFoundException('Sinh viên chưa có điểm ở đầu điểm này');

      await tx.gradeHistory.create({
        data: {
          gradeId: existing.id,
          gradeItemId,
          studentId,
          oldScore: existing.score,
          newScore: null,
          oldFeedback: existing.feedback,
          newFeedback: null,
          actorType: ActorType.USER,
          actorId: viewer.id,
          reason: reason?.trim() || 'Giáo viên xóa điểm trong sổ điểm',
        },
      });
      await tx.grade.delete({ where: { id: existing.id } });

      if (item.assignment) {
        await tx.submission.updateMany({
          where: { assignmentId: item.assignment.id, studentId, status: SubmissionStatus.GRADED },
          data: { status: SubmissionStatus.SUBMITTED },
        });
      } else if (item.quiz && this.quizGradeSync) {
        // Bỏ điểm ghi đè → hệ thống chấm lại theo chính sách nhiều lượt (nếu sinh viên đã có lượt làm)
        await this.quizGradeSync.syncStudentGrade(item.quiz.id, studentId, tx);
      }
    });

    // Điểm đã bị xóa → thu hồi thông báo điểm cũ (đề kiểm tra quay về điểm tự chấm, sinh viên xem tại trang đề)
    const activity = item.assignment
      ? { targetType: 'ASSIGNMENT' as const, targetId: item.assignment.id }
      : item.quiz
        ? { targetType: 'QUIZ' as const, targetId: item.quiz.id }
        : null;
    if (activity) {
      await this.notifications?.retract({ recipientId: studentId, type: NotificationType.GRADE_POSTED, ...activity });
    }

    return this.getGradeHistory(courseId, viewer, gradeItemId, studentId);
  }

  // ===========================================================================
  // SINH VIÊN XEM ĐIỂM — chỉ điểm của chính mình (IDOR → 404)
  // ===========================================================================

  /** Điểm của tôi trong một khóa học: từng đầu điểm + nhận xét + lịch sử, điểm nhóm, tổng kết, TB lớp để so sánh */
  async getMyCourseGrades(courseId: bigint, viewer: GradebookViewer) {
    const course = await this.assertActiveStudentOr404(courseId, viewer);
    const { matrix, config } = await this.computeMatrix(courseId);
    const myId = viewer.id.toString();
    const myRow = matrix.rows.find((r) => r.student.id === myId) ?? null;

    const itemIds = matrix.items.map((i) => BigInt(i.id));
    const [myGrades, myHistories] = itemIds.length
      ? await Promise.all([
          this.prisma.grade.findMany({
            where: { studentId: viewer.id, gradeItemId: { in: itemIds } },
            include: { grader: { select: { fullName: true } } },
          }),
          this.prisma.gradeHistory.findMany({
            where: { studentId: viewer.id, gradeItemId: { in: itemIds } },
            orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
            include: { actor: { select: { fullName: true } } },
          }),
        ])
      : [[], []];
    const gradeByItem = new Map(myGrades.map((g) => [g.gradeItemId.toString(), g]));
    const historyByItem = new Map<string, typeof myHistories>();
    for (const h of myHistories) {
      const k = h.gradeItemId.toString();
      historyByItem.set(k, [...(historyByItem.get(k) ?? []), h]);
    }

    // Bảo mật: chỉ công bố trung bình lớp khi đủ số sinh viên có điểm, tránh suy ra điểm của bạn cùng lớp
    const enough = (count: number) => count >= MIN_GRADED_FOR_CLASS_AVERAGE;
    const gradedCount = (itemId: string) => matrix.rows.filter((r) => r.grades[itemId]).length;

    const items = matrix.items.map((item) => {
      const grade = gradeByItem.get(item.id) ?? null;
      const maxScore = new Prisma.Decimal(item.maxScore);
      const visible = enough(gradedCount(item.id));
      const classAverage = visible ? (matrix.averages.items[item.id] ?? null) : null;
      return {
        ...item,
        classAverage,
        // Quy đổi thang 10 để so sánh được với cột "Thang 10" của chính sinh viên
        classAverageOn10: classAverage ? formatDecimal(new Prisma.Decimal(classAverage).div(maxScore).mul(TEN)) : null,
        classAverageHidden: !visible,
        grade: grade ? this.formatCell(grade, maxScore, item.category) : null,
        history: this.formatHistory(historyByItem.get(item.id) ?? []),
      };
    });
    const groupVisible = {
      assignment: enough(matrix.rows.filter((r) => r.assignmentAvg !== null).length),
      quiz: enough(matrix.rows.filter((r) => r.quizAvg !== null).length),
      final: enough(matrix.rows.filter((r) => r.finalScore !== null).length),
    };

    return {
      course: {
        id: course.id.toString(),
        name: course.name,
        courseCode: course.courseCode,
        status: course.status,
        teacherName: course.owner.fullName,
      },
      config: { assignmentWeight: config.assignmentWeight, quizWeight: config.quizWeight },
      items,
      summary: {
        assignmentAvg: myRow?.assignmentAvg ?? null,
        assignmentGradedCount: myRow?.assignmentGradedCount ?? 0,
        assignmentItemCount: matrix.summary.assignmentItemCount,
        quizAvg: myRow?.quizAvg ?? null,
        quizGradedCount: myRow?.quizGradedCount ?? 0,
        quizItemCount: matrix.summary.quizItemCount,
        finalScore: myRow?.finalScore ?? null,
        weightNormalized: myRow?.weightNormalized ?? false,
        gradedCount: (myRow?.assignmentGradedCount ?? 0) + (myRow?.quizGradedCount ?? 0),
        itemCount: matrix.items.length,
      },
      classAverages: {
        assignmentAvg: groupVisible.assignment ? matrix.averages.assignmentAvg : null,
        quizAvg: groupVisible.quiz ? matrix.averages.quizAvg : null,
        finalScore: groupVisible.final ? matrix.averages.finalScore : null,
        /** Số sinh viên có điểm tối thiểu để công bố trung bình lớp */
        minGradedStudents: MIN_GRADED_FOR_CLASS_AVERAGE,
      },
    };
  }
}

export type GradebookMatrix = CalculatedMatrix;
