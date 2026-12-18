import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { NotificationService } from '../notification/notification.service.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { isAssignmentGradeHidden, postGradeNotification, retractGradeNotification } from './grade-visibility.js';
import {
  ActivityStatus,
  ActorType,
  CourseStatus,
  EnrollmentStatus,
  GradeAggregation,
  GradeCategory,
  GradingMethod,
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
import { QuizGradeSyncService, emptyQuizGradeChanges } from '../quiz-attempt/quiz-grade-sync.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { GRADEBOOK_CACHE_TTL_MS, bumpGradebook, gradebookNamespace } from './gradebook-cache.js';

export interface GradebookViewer {
  id: bigint;
  role: UserRole;
}

const DEFAULT_WEIGHT = new Prisma.Decimal('50.00');
const ZERO = new Prisma.Decimal(0);
const TEN = new Prisma.Decimal(10);
const DEFAULT_OVERRIDE_REASON = 'Giáo viên sửa điểm trong sổ điểm';
/** Trung bình lớp chỉ hiện cho học viên khi có ít nhất ngần này học viên có điểm (tránh suy ra điểm người khác) */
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
    @Optional() private readonly audit?: AuditLogService,
    // NC-A2: đệm sổ điểm theo khóa học (không có → tính trực tiếp mỗi lần, như unit test)
    @Optional() private readonly cache?: CacheService,
  ) {}

  /** Đệm theo phiên bản `gradebook:<courseId>` — mọi thao tác đổi điểm gọi `bumpGradebook` */
  private cached<T>(courseId: bigint, subKey: string, loader: () => Promise<T>): Promise<T> {
    if (!this.cache) return loader();
    return this.cache.wrapVersioned(gradebookNamespace(courseId), subKey, GRADEBOOK_CACHE_TTL_MS, loader);
  }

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
   * Học viên: phải có Enrollment ACTIVE trong khóa học. Mọi trường hợp khác (IDOR, đã bị gỡ, không phải học viên)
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
        missingAsZero: false,
        aggregation: GradeAggregation.MEAN_OF_PERCENT,
        isDefault: true,
        updatedAt: null,
      };
    }

    return {
      courseId: courseId.toString(),
      assignmentWeight: formatDecimal(config.assignmentWeight),
      quizWeight: formatDecimal(config.quizWeight),
      missingAsZero: config.missingAsZero,
      aggregation: config.aggregation,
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
        'Khóa học đã lưu trữ nên không thể đổi cấu hình điểm',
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
        ...(dto.missingAsZero !== undefined && { missingAsZero: dto.missingAsZero }),
        ...(dto.aggregation !== undefined && { aggregation: dto.aggregation }),
      },
      update: {
        assignmentWeight,
        quizWeight,
        ...(dto.missingAsZero !== undefined && { missingAsZero: dto.missingAsZero }),
        ...(dto.aggregation !== undefined && { aggregation: dto.aggregation }),
      },
    });
    await bumpGradebook(this.cache, courseId);

    return {
      courseId: courseId.toString(),
      assignmentWeight: formatDecimal(saved.assignmentWeight),
      quizWeight: formatDecimal(saved.quizWeight),
      missingAsZero: saved.missingAsZero,
      aggregation: saved.aggregation,
      isDefault: false,
      updatedAt: saved.updatedAt,
    };
  }

  /**
   * Đầu điểm hợp lệ của khóa học (PUBLISHED/CLOSED, maxScore > 0, hoạt động chưa bị xóa mềm — NC-A5)
   * kèm cấu hình điểm. Dùng chung cho ma trận cả lớp và điểm riêng của một học viên.
   */
  private async loadGradebookItems(courseId: bigint, studentView: boolean) {
    const [config, rawGradeItems] = await Promise.all([
      this.prisma.gradeConfig.findUnique({ where: { courseId } }),
      this.prisma.gradeItem.findMany({
        // NC-A5: bài tập / đề trong thùng rác → cột bị ẩn (điểm vẫn giữ, khôi phục là hiện lại)
        where: { courseId, OR: [{ assignment: { is: ACTIVE } }, { quiz: { is: ACTIVE } }] },
        include: {
          assignment: {
            select: {
              id: true,
              title: true,
              status: true,
              dueAt: true,
              orderIndex: true,
              manualGradeRelease: true,
              gradesReleasedAt: true,
              module: { select: { orderIndex: true } },
            },
          },
          quiz: {
            select: {
              id: true,
              title: true,
              status: true,
              dueAt: true,
              orderIndex: true,
              module: { select: { orderIndex: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const assignmentWeight = config?.assignmentWeight ?? DEFAULT_WEIGHT;
    const quizWeight = config?.quizWeight ?? DEFAULT_WEIGHT;
    const missingAsZero = config?.missingAsZero ?? false;
    const aggregation = config?.aggregation ?? GradeAggregation.MEAN_OF_PERCENT;

    type Item = CalculatorGradeItem & { sort: [number, number, number]; gradesHidden: boolean };
    const items: Item[] = [];
    for (const gi of rawGradeItems) {
      if (!gi.maxScore.greaterThan(ZERO)) continue;
      const activity = gi.assignment ?? gi.quiz;
      if (!activity || !ACTIVE_STATUSES.has(activity.status)) continue;
      // CS-05: bài tập chưa công bố điểm — học viên không thấy điểm, không tính vào điểm học viên xem
      const gradesHidden = gi.assignment ? isAssignmentGradeHidden(gi.assignment) : false;
      items.push({
        id: gi.id.toString(),
        category: gi.category,
        sourceId: activity.id.toString(),
        title: activity.title,
        maxScore: gi.maxScore,
        status: activity.status,
        dueAt: activity.dueAt,
        excludeFromTotals: studentView && gradesHidden,
        gradesHidden,
        sort: [activity.module?.orderIndex ?? 0, activity.orderIndex ?? 0, activity.dueAt.getTime()],
      });
    }
    // CS-10: cột theo thứ tự chủ đề → thứ tự trong chủ đề → hạn nộp (không theo ngày tạo)
    items.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || a.sort[2] - b.sort[2]);
    const validItems: CalculatorGradeItem[] = items.map(({ sort: _sort, gradesHidden: _hidden, ...item }) => item);

    return {
      validItems,
      validItemIds: validItems.map((i) => BigInt(i.id)),
      hiddenItemIds: new Set(items.filter((i) => i.gradesHidden).map((i) => i.id)),
      settings: { assignmentWeight, quizWeight, missingAsZero, aggregation },
      config: {
        assignmentWeight: formatDecimal(assignmentWeight),
        quizWeight: formatDecimal(quizWeight),
        missingAsZero,
        aggregation,
        isDefault: !config,
        updatedAt: config?.updatedAt ?? null,
      },
    };
  }

  /** CS-15: hạn riêng → ô chưa quá hạn với học viên được gia hạn không bị tính 0. `studentId` → chỉ của học viên đó */
  private async loadDueOverrides(validItemIds: bigint[], studentId?: bigint) {
    const [assignmentOverrides, quizOverrides] = await Promise.all([
      this.prisma.assignmentOverride.findMany({
        where: {
          assignment: { gradeItem: { id: { in: validItemIds } } },
          dueAt: { not: null },
          ...(studentId !== undefined && { studentId }),
        },
        select: { studentId: true, dueAt: true, assignment: { select: { gradeItem: { select: { id: true } } } } },
      }),
      this.prisma.quizOverride.findMany({
        where: {
          quiz: { gradeItem: { id: { in: validItemIds } } },
          dueAt: { not: null },
          ...(studentId !== undefined && { studentId }),
        },
        select: { studentId: true, dueAt: true, quiz: { select: { gradeItem: { select: { id: true } } } } },
      }),
    ]);
    const dueOverrides = new Map<string, Date>();
    for (const o of assignmentOverrides) {
      const itemId = o.assignment.gradeItem?.id;
      if (itemId !== undefined && o.dueAt) dueOverrides.set(`${o.studentId}:${itemId}`, o.dueAt);
    }
    for (const o of quizOverrides) {
      const itemId = o.quiz.gradeItem?.id;
      if (itemId !== undefined && o.dueAt) dueOverrides.set(`${o.studentId}:${itemId}`, o.dueAt);
    }
    return dueOverrides;
  }

  /**
   * Ô "đã nộp / đã làm nhưng chưa có điểm" (CS-01): bài tập có bài nộp, đề kiểm tra có lượt làm. Không phải thiếu bài
   * nên không bị tính 0 khi bật "thiếu = 0". `studentId` → chỉ của học viên đó. Khóa `${studentId}:${gradeItemId}`.
   */
  private async loadWorked(items: CalculatorGradeItem[], studentIds: bigint[]) {
    const itemOf = (category: GradeCategory) =>
      new Map(items.filter((i) => i.category === category).map((i) => [i.sourceId, i.id]));
    const assignmentItems = itemOf(GradeCategory.ASSIGNMENT);
    const quizItems = itemOf(GradeCategory.QUIZ);
    if (!studentIds.length || (!assignmentItems.size && !quizItems.size)) return new Set<string>();
    const [submissions, attempts] = await Promise.all([
      assignmentItems.size
        ? this.prisma.submission.findMany({
            where: { assignmentId: { in: [...assignmentItems.keys()].map(BigInt) }, studentId: { in: studentIds } },
            select: { assignmentId: true, studentId: true },
          })
        : Promise.resolve([]),
      quizItems.size
        ? this.prisma.quizAttempt.findMany({
            where: { quizId: { in: [...quizItems.keys()].map(BigInt) }, studentId: { in: studentIds } },
            select: { quizId: true, studentId: true },
            distinct: ['quizId', 'studentId'],
          })
        : Promise.resolve([]),
    ]);
    const worked = new Set<string>();
    for (const s of submissions) worked.add(`${s.studentId}:${assignmentItems.get(s.assignmentId.toString())}`);
    for (const a of attempts) worked.add(`${a.studentId}:${quizItems.get(a.quizId.toString())}`);
    return worked;
  }

  /**
   * Tính ma trận sổ điểm của khóa học: học viên ACTIVE × đầu điểm hợp lệ (PUBLISHED/CLOSED, maxScore > 0).
   * Dùng cho giáo viên xem, xuất tệp và số liệu trung bình lớp hiển thị cho học viên.
   */
  private async computeMatrix(courseId: bigint, { studentView = false }: { studentView?: boolean } = {}) {
    const [{ validItems, validItemIds, hiddenItemIds, settings, config }, enrollments] = await Promise.all([
      this.loadGradebookItems(courseId, studentView),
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
    ]);

    const studentIds = enrollments.map((e) => e.student.id);
    const [rawGrades, dueOverrides, worked] =
      validItemIds.length > 0 && studentIds.length > 0
        ? await Promise.all([
            this.prisma.grade.findMany({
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
            }),
            this.loadDueOverrides(validItemIds),
            this.loadWorked(validItems, studentIds),
          ])
        : [[], new Map<string, Date>(), new Set<string>()];
    // Học viên xem: điểm chưa công bố bị loại hẳn (không lộ qua trung bình lớp)
    const visibleGrades = studentView
      ? rawGrades.filter((g) => !hiddenItemIds.has(g.gradeItemId.toString()))
      : rawGrades;

    const matrix = calculateGradebookMatrix({
      ...settings,
      dueOverrides,
      worked,
      items: validItems,
      students: enrollments.map((e) => ({
        id: e.student.id.toString(),
        fullName: e.student.fullName,
        email: e.student.email,
        avatarUrl: e.student.avatarUrl,
        joinedAt: e.joinedAt,
      })),
      grades: visibleGrades.map((g) => ({
        gradeItemId: g.gradeItemId.toString(),
        studentId: g.studentId.toString(),
        score: g.score,
        gradingMethod: g.gradingMethod,
        gradedAt: g.gradedAt,
      })),
    });

    return { matrix, hiddenItemIds, dueOverrides, config };
  }

  /**
   * Phần dữ liệu sổ điểm của giáo viên không phụ thuộc người xem (ma trận + bộ lọc "chờ chấm") — được đệm theo khóa học.
   * Dùng chung cho xem sổ điểm và xuất tệp.
   */
  private loadTeacherGradebook(courseId: bigint) {
    return this.cached(courseId, 'teacher', async () => {
      const { matrix, config, hiddenItemIds } = await this.computeMatrix(courseId);

      // CS-10: bộ lọc "chờ chấm" — ô bài tập có bài nộp chưa chấm
      const assignmentSources = matrix.items.filter((i) => i.category === GradeCategory.ASSIGNMENT);
      const pending =
        assignmentSources.length > 0
          ? await this.prisma.submission.findMany({
              where: {
                assignmentId: { in: assignmentSources.map((i) => BigInt(i.sourceId)) },
                status: SubmissionStatus.SUBMITTED,
                student: { enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } } },
              },
              select: { assignmentId: true, studentId: true },
            })
          : [];
      const itemBySource = new Map(assignmentSources.map((i) => [i.sourceId, i.id]));
      const pendingByStudent: Record<string, string[]> = {};
      for (const p of pending) {
        const itemId = itemBySource.get(p.assignmentId.toString());
        if (!itemId) continue;
        const key = p.studentId.toString();
        (pendingByStudent[key] ??= []).push(itemId);
      }
      // Mảng / object thường để đi qua bộ đệm Redis (Set / Map không tuần tự hóa được)
      return { matrix, config, hiddenItemIds: [...hiddenItemIds], pendingByStudent };
    });
  }

  /**
   * API Matrix Sổ điểm: Danh sách học viên ACTIVE × Đầu điểm (Assignment + Quiz đã PUBLISHED/CLOSED),
   * kèm điểm trung bình từng nhóm, điểm tổng kết chuẩn hóa trọng số và trung bình chung của khóa học.
   */
  async getGradebook(courseId: bigint, viewer: GradebookViewer) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer, { allowAdminView: true });
    const { matrix, config, hiddenItemIds, pendingByStudent } = await this.loadTeacherGradebook(courseId);
    const hidden = new Set(hiddenItemIds);

    return {
      course: {
        id: course.id.toString(),
        name: course.name,
        courseCode: course.courseCode,
        status: course.status,
      },
      config,
      ...matrix,
      // CS-05: cột bài tập chưa công bố điểm cho học viên
      items: matrix.items.map((i) => ({ ...i, gradesHidden: hidden.has(i.id) })),
      rows: matrix.rows.map((r) => ({ ...r, pendingItemIds: pendingByStudent[r.student.id] ?? [] })),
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
    const { matrix, config } = await this.loadTeacherGradebook(courseId);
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
        assignment: {
          select: {
            id: true,
            title: true,
            status: true,
            dueAt: true,
            manualGradeRelease: true,
            gradesReleasedAt: true,
            deletedAt: true,
          },
        },
        quiz: { select: { id: true, title: true, status: true, dueAt: true, deletedAt: true } },
      },
    });
    // NC-A5: hoạt động trong thùng rác → cột bị ẩn, không sửa điểm được (khôi phục hoạt động trước)
    if (!item || item.courseId !== courseId || (item.assignment ?? item.quiz)?.deletedAt) {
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
      throw new NotFoundException('Học viên không thuộc khóa học này');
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
   * Sửa / nhập điểm thủ công một ô (đầu điểm × học viên): upsert Grade + ghi GradeHistory trong cùng transaction.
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
      throw new ConflictException('Khóa học đã lưu trữ nên không thể sửa điểm');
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
          throw new ConflictException('Điểm của học viên này vừa được người khác cập nhật, vui lòng tải lại sổ điểm');
        }
        throw err;
      });

    await bumpGradebook(this.cache, courseId);

    // Điểm thay đổi thật sự → MỘT thông báo cho học viên, thu hồi thông báo điểm cũ của cùng hoạt động (CS-05).
    // Bài tập công bố điểm thủ công chưa công bố → không báo (gửi khi giáo viên bấm "Công bố điểm").
    const activity = item.assignment
      ? { kind: 'ASSIGNMENT' as const, id: item.assignment.id, title: item.assignment.title }
      : item.quiz
        ? { kind: 'QUIZ' as const, id: item.quiz.id, title: item.quiz.title }
        : null;
    if (historyId !== null && activity && !isAssignmentGradeHidden(item.assignment)) {
      await postGradeNotification(this.notifications, {
        courseId,
        studentId,
        gradeHistoryId: historyId,
        activity,
        score: saved.score,
        maxScore: item.maxScore,
        isUpdate,
        feedback: saved.feedback,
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

  /**
   * CS-06: lịch sử điểm cho học viên chỉ gồm thời điểm và điểm cũ → mới. Nhận xét cũ, lý do sửa điểm nội bộ
   * và người sửa là thông tin của giáo viên (vd. nhận xét dán nhầm của học viên khác) — không trả cho học viên.
   */
  private formatStudentHistory(entries: Array<{
    id: bigint;
    oldScore: Prisma.Decimal | null;
    newScore: Prisma.Decimal | null;
    changedAt: Date;
  }>) {
    return entries
      .filter((h) => !(h.oldScore?.equals(h.newScore ?? -1) ?? false)) // chỉ đổi nhận xét → không phải đổi điểm
      .map((h) => ({
        id: h.id.toString(),
        oldScore: h.oldScore ? formatDecimal(h.oldScore) : null,
        newScore: h.newScore ? formatDecimal(h.newScore) : null,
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
      select: {
        id: true,
        courseId: true,
        category: true,
        maxScore: true,
        assignment: { select: { deletedAt: true } },
        quiz: { select: { deletedAt: true } },
      },
    });
    // NC-A5: cột của hoạt động trong thùng rác bị ẩn
    if (!item || item.courseId !== courseId || (item.assignment ?? item.quiz)?.deletedAt) {
      throw new NotFoundException('Đầu điểm không tồn tại trong khóa học này');
    }
    const [grade, histories] = await Promise.all([
      this.prisma.grade.findUnique({
        where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
        include: { grader: { select: { fullName: true } } },
      }),
      // Lịch sử theo (đầu điểm, học viên): vẫn còn sau khi điểm bị xóa / bỏ chấm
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
      throw new ConflictException('Khóa học đã lưu trữ nên không thể xóa điểm');
    }
    const item = await this.loadEditableGradeItem(courseId, gradeItemId);
    await this.assertStudentEnrolledOr404(courseId, studentId);

    // Đề kiểm tra: điểm tự chấm được khôi phục từ các lượt làm → báo điểm đó sau khi commit
    const quizChanges = emptyQuizGradeChanges();
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.grade.findUnique({
        where: { uk_grades_grade_item_student: { gradeItemId, studentId } },
        select: { id: true, score: true, feedback: true },
      });
      if (!existing) throw new NotFoundException('Học viên chưa có điểm ở đầu điểm này');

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
      // CS-47: xóa điểm để lại dấu vết trong nhật ký hệ thống
      await this.audit?.recordIn(tx, {
        actorId: viewer.id,
        action: AuditAction.GRADE_DELETED,
        entityType: 'Grade',
        entityId: existing.id,
        before: {
          gradeItemId: gradeItemId.toString(),
          studentId: studentId.toString(),
          score: formatDecimal(existing.score),
        },
        after: { reason: reason?.trim() || 'Giáo viên xóa điểm trong sổ điểm' },
      });

      if (item.assignment) {
        await tx.submission.updateMany({
          where: { assignmentId: item.assignment.id, studentId, status: SubmissionStatus.GRADED },
          data: { status: SubmissionStatus.SUBMITTED },
        });
      } else if (item.quiz && this.quizGradeSync) {
        // Bỏ điểm ghi đè → hệ thống chấm lại theo chính sách nhiều lượt (nếu học viên đã có lượt làm)
        await this.quizGradeSync.syncStudentGrade(item.quiz.id, studentId, tx, { changes: quizChanges });
      }
    });

    await bumpGradebook(this.cache, courseId);

    // Điểm đã bị xóa → thu hồi thông báo điểm cũ; đề kiểm tra quay về điểm tự chấm thì báo điểm đó
    const activity = item.assignment
      ? { kind: 'ASSIGNMENT' as const, id: item.assignment.id }
      : item.quiz
        ? { kind: 'QUIZ' as const, id: item.quiz.id }
        : null;
    if (activity) await retractGradeNotification(this.notifications, studentId, activity);
    if (item.quiz && this.quizGradeSync && quizChanges.posted.length) {
      await this.quizGradeSync.notifyGradeChanges({ ...item.quiz, courseId }, quizChanges);
    }

    return this.getGradeHistory(courseId, viewer, gradeItemId, studentId);
  }

  /**
   * CS-01: thao tác theo cột "Cho 0 mọi học viên chưa nộp" — chỉ khi hoạt động đã quá hạn hoặc đã đóng.
   * Bỏ qua học viên đã có điểm, đã nộp bài / đã có lượt làm (chờ chấm), hoặc còn hạn riêng chưa hết (CS-15).
   */
  async fillMissingWithZero(courseId: bigint, viewer: GradebookViewer, gradeItemId: bigint) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer);
    if (course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException('Khóa học đã lưu trữ nên không thể nhập điểm');
    }
    const item = await this.loadEditableGradeItem(courseId, gradeItemId);
    const activity = item.assignment ?? item.quiz!;
    const now = new Date();
    if (activity.status !== ActivityStatus.CLOSED && activity.dueAt > now) {
      throw new ConflictException('Hoạt động chưa quá hạn — chỉ cho 0 học viên chưa nộp sau hạn nộp hoặc khi đã đóng');
    }

    const enrollments = await this.prisma.enrollment.findMany({
      where: { courseId, status: EnrollmentStatus.ACTIVE, student: { role: UserRole.STUDENT } },
      select: { studentId: true },
    });
    const ids = enrollments.map((e) => e.studentId);
    const [graded, worked, extended] = await Promise.all([
      this.prisma.grade.findMany({ where: { gradeItemId, studentId: { in: ids } }, select: { studentId: true } }),
      item.assignment
        ? this.prisma.submission.findMany({
            where: { assignmentId: item.assignment.id, studentId: { in: ids } },
            select: { studentId: true },
          })
        : this.prisma.quizAttempt.findMany({
            where: { quizId: item.quiz!.id, studentId: { in: ids } },
            select: { studentId: true },
            distinct: ['studentId'],
          }),
      activity.status === ActivityStatus.CLOSED
        ? Promise.resolve([] as { studentId: bigint }[])
        : item.assignment
          ? this.prisma.assignmentOverride.findMany({
              where: { assignmentId: item.assignment.id, dueAt: { gt: now } },
              select: { studentId: true },
            })
          : this.prisma.quizOverride.findMany({
              where: { quizId: item.quiz!.id, dueAt: { gt: now } },
              select: { studentId: true },
            }),
    ]);
    const skip = new Set([...graded, ...worked, ...extended].map((r) => r.studentId));
    const targets = ids.filter((id) => !skip.has(id));
    if (targets.length === 0) return { created: 0 };

    const reason = item.assignment ? 'Cho 0 điểm: không nộp bài' : 'Cho 0 điểm: không làm đề kiểm tra';
    const created = await this.prisma
      .$transaction(async (tx) => {
        const rows: Array<{ studentId: bigint; historyId: bigint }> = [];
        for (const studentId of targets) {
          const grade = await tx.grade.create({
            data: {
              gradeItemId,
              studentId,
              score: ZERO,
              gradingMethod: GradingMethod.MANUAL,
              gradedBy: viewer.id,
              gradedAt: now,
            },
            select: { id: true },
          });
          const history = await tx.gradeHistory.create({
            data: {
              gradeId: grade.id,
              gradeItemId,
              studentId,
              oldScore: null,
              newScore: ZERO,
              actorType: ActorType.USER,
              actorId: viewer.id,
              reason,
            },
            select: { id: true },
          });
          rows.push({ studentId, historyId: history.id });
        }
        return rows;
      })
      .catch((err: unknown) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new ConflictException('Có điểm vừa được nhập cho cột này, vui lòng tải lại sổ điểm rồi thử lại');
        }
        throw err;
      });

    await bumpGradebook(this.cache, courseId);

    if (!isAssignmentGradeHidden(item.assignment)) {
      const kind = item.assignment ? ('ASSIGNMENT' as const) : ('QUIZ' as const);
      for (const r of created) {
        await postGradeNotification(this.notifications, {
          courseId,
          studentId: r.studentId,
          gradeHistoryId: r.historyId,
          activity: { kind, id: activity.id, title: activity.title },
          score: ZERO,
          maxScore: item.maxScore,
          isUpdate: false,
        });
      }
    }
    return { created: created.length };
  }

  // ===========================================================================
  // HỌC VIÊN XEM ĐIỂM — chỉ điểm của chính mình (IDOR → 404)
  // ===========================================================================

  /**
   * Số liệu cả lớp hiển thị cho học viên (trung bình lớp từng cột / từng nhóm và số học viên có điểm để quyết định
   * có công bố hay không). Tính ở chế độ học viên (CS-05: điểm chưa công bố bị loại khỏi mọi con số), chỉ giữ số liệu
   * tổng hợp — không có điểm của từng người — và đệm theo khóa học: cả lớp mở trang điểm chỉ tính ma trận một lần
   * cho mỗi phiên bản sổ điểm (NC-A2).
   */
  private loadStudentClassStats(courseId: bigint) {
    return this.cached(courseId, 'student-class-stats', async () => {
      const { matrix } = await this.computeMatrix(courseId, { studentView: true });
      const itemGradedCounts: Record<string, number> = {};
      for (const item of matrix.items) {
        itemGradedCounts[item.id] = matrix.rows.filter((r) => r.grades[item.id]).length;
      }
      return {
        itemAverages: matrix.averages.items,
        itemGradedCounts,
        averages: {
          assignmentAvg: matrix.averages.assignmentAvg,
          quizAvg: matrix.averages.quizAvg,
          finalScore: matrix.averages.finalScore,
        },
        groupGradedCounts: {
          assignment: matrix.rows.filter((r) => r.assignmentAvg !== null).length,
          quiz: matrix.rows.filter((r) => r.quizAvg !== null).length,
          final: matrix.rows.filter((r) => r.finalScore !== null).length,
        },
      };
    });
  }

  /**
   * Điểm của một học viên tính bằng truy vấn riêng cho học viên đó (NC-A2): cùng đầu điểm, cùng cấu hình, cùng hạn riêng
   * và cùng bộ tính `calculateGradebookMatrix` như ma trận cả lớp — một dòng của ma trận chỉ phụ thuộc dữ liệu của
   * chính học viên đó nên kết quả giống hệt dòng tương ứng trong ma trận cả lớp.
   */
  private async computeStudentRow(courseId: bigint, studentId: bigint) {
    const { validItems, validItemIds, hiddenItemIds, settings, config } = await this.loadGradebookItems(courseId, true);
    // Điểm chưa công bố (CS-05) không rời máy chủ: không tải, không tính
    const visibleItemIds = validItemIds.filter((id) => !hiddenItemIds.has(id.toString()));
    const [myGrades, myHistories, dueOverrides, worked] = validItemIds.length
      ? await Promise.all([
          visibleItemIds.length
            ? this.prisma.grade.findMany({
                where: { studentId, gradeItemId: { in: visibleItemIds } },
                include: { grader: { select: { fullName: true } } },
              })
            : Promise.resolve([]),
          visibleItemIds.length
            ? this.prisma.gradeHistory.findMany({
                where: { studentId, gradeItemId: { in: visibleItemIds } },
                orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
                select: { id: true, gradeItemId: true, oldScore: true, newScore: true, changedAt: true },
              })
            : Promise.resolve([]),
          this.loadDueOverrides(validItemIds, studentId),
          this.loadWorked(validItems, [studentId]),
        ])
      : [[], [], new Map<string, Date>(), new Set<string>()];

    const myId = studentId.toString();
    const matrix = calculateGradebookMatrix({
      ...settings,
      dueOverrides,
      worked,
      items: validItems,
      // Thông tin hiển thị của dòng không được dùng trong kết quả trả cho học viên
      students: [{ id: myId, fullName: '', email: '', avatarUrl: null, joinedAt: new Date(0) }],
      grades: myGrades.map((g) => ({
        gradeItemId: g.gradeItemId.toString(),
        studentId: myId,
        score: g.score,
        gradingMethod: g.gradingMethod,
        gradedAt: g.gradedAt,
      })),
    });
    return { matrix, myRow: matrix.rows[0] ?? null, myGrades, myHistories, hiddenItemIds, dueOverrides, config };
  }

  /** Điểm của tôi trong một khóa học: từng đầu điểm + nhận xét + lịch sử, điểm nhóm, tổng kết, TB lớp để so sánh */
  async getMyCourseGrades(courseId: bigint, viewer: GradebookViewer) {
    const course = await this.assertActiveStudentOr404(courseId, viewer);
    // CS-05: tính ở chế độ học viên — điểm bài tập chưa công bố bị loại khỏi mọi con số
    const [{ matrix, myRow, myGrades, myHistories, hiddenItemIds, dueOverrides, config }, classStats] =
      await Promise.all([this.computeStudentRow(courseId, viewer.id), this.loadStudentClassStats(courseId)]);
    const myId = viewer.id.toString();

    // Bài đã nộp / đề đã làm nhưng chưa có điểm (chờ chấm, điểm chưa công bố) đã được bộ tính loại khỏi "thiếu bài"
    // và không bị tính 0 trong điểm chính thức (CS-01)
    const missingItemIds = myRow?.missingItemIds ?? [];

    const gradeByItem = new Map(myGrades.map((g) => [g.gradeItemId.toString(), g]));
    const historyByItem = new Map<string, typeof myHistories>();
    for (const h of myHistories) {
      const k = h.gradeItemId.toString();
      historyByItem.set(k, [...(historyByItem.get(k) ?? []), h]);
    }

    // Bảo mật: chỉ công bố trung bình lớp khi đủ số học viên có điểm, tránh suy ra điểm của bạn cùng lớp
    const enough = (count: number) => count >= MIN_GRADED_FOR_CLASS_AVERAGE;

    const items = matrix.items.map((item) => {
      const grade = gradeByItem.get(item.id) ?? null;
      const maxScore = new Prisma.Decimal(item.maxScore);
      // Cột vừa xuất hiện sau lần đệm số liệu lớp → coi như chưa đủ học viên có điểm
      const visible = enough(classStats.itemGradedCounts[item.id] ?? 0);
      const classAverage = visible ? (classStats.itemAverages[item.id] ?? null) : null;
      return {
        ...item,
        classAverage,
        dueAt: dueOverrides.get(`${myId}:${item.id}`) ?? item.dueAt,
        // Quy đổi thang 10 để so sánh được với cột "Thang 10" của chính học viên
        classAverageOn10: classAverage ? formatDecimal(new Prisma.Decimal(classAverage).div(maxScore).mul(TEN)) : null,
        classAverageHidden: !visible,
        /** CS-05: giáo viên chưa công bố điểm của bài tập này */
        gradeHidden: hiddenItemIds.has(item.id),
        /** CS-01: đã quá hạn / đã đóng mà chưa có điểm */
        missing: missingItemIds.includes(item.id),
        grade: grade ? this.formatCell(grade, maxScore, item.category) : null,
        history: this.formatStudentHistory(historyByItem.get(item.id) ?? []),
      };
    });
    const groupVisible = {
      assignment: enough(classStats.groupGradedCounts.assignment),
      quiz: enough(classStats.groupGradedCounts.quiz),
      final: enough(classStats.groupGradedCounts.final),
    };

    return {
      course: {
        id: course.id.toString(),
        name: course.name,
        status: course.status,
        teacherName: course.owner.fullName,
      },
      config: {
        assignmentWeight: config.assignmentWeight,
        quizWeight: config.quizWeight,
        missingAsZero: config.missingAsZero,
        aggregation: config.aggregation,
      },
      items,
      summary: {
        /** CS-01: điểm tạm tính (chỉ bài đã chấm) — khác điểm chính thức khi bật "thiếu = 0" */
        provisional: myRow?.provisional ?? { assignmentAvg: null, quizAvg: null, finalScore: null },
        missingCount: missingItemIds.length,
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
        assignmentAvg: groupVisible.assignment ? classStats.averages.assignmentAvg : null,
        quizAvg: groupVisible.quiz ? classStats.averages.quizAvg : null,
        finalScore: groupVisible.final ? classStats.averages.finalScore : null,
        /** Số học viên có điểm tối thiểu để công bố trung bình lớp */
        minGradedStudents: MIN_GRADED_FOR_CLASS_AVERAGE,
      },
    };
  }
}

export type GradebookMatrix = CalculatedMatrix;
