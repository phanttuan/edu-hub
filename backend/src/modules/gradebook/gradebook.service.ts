import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  ActivityStatus,
  CourseStatus,
  EnrollmentStatus,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  calculateGradebookMatrix,
  formatDecimal,
  validateWeightsSumTo100,
  type CalculatorGradeItem,
} from './gradebook-calculator.js';
import type { UpdateGradeConfigDto } from './dto/update-grade-config.dto.js';

export interface GradebookViewer {
  id: bigint;
  role: UserRole;
}

const DEFAULT_WEIGHT = new Prisma.Decimal('50.00');
const ZERO = new Prisma.Decimal(0);

@Injectable()
export class GradebookService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Xác thực quyền truy cập: Chỉ duy nhất TEACHER sở hữu khóa học được phép truy cập.
   * Tất cả trường hợp khác (TEACHER khác IDOR, STUDENT, ADMIN, hoặc khóa học không tồn tại) đều trả về 404 Not Found.
   */
  async assertTeacherOwnerOr404(courseId: bigint, viewer: GradebookViewer) {
    if (viewer.role !== UserRole.TEACHER) {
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

    if (!course || course.ownerId !== viewer.id) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    return course;
  }

  /** Lấy cấu hình trọng số điểm của khóa học (mặc định 50.00 / 50.00 nếu chưa tạo) */
  async getGradeConfig(courseId: bigint, viewer: GradebookViewer) {
    await this.assertTeacherOwnerOr404(courseId, viewer);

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
   * API Matrix Sổ điểm: Danh sách học viên ACTIVE × Đầu điểm (Assignment + Quiz đã PUBLISHED/CLOSED),
   * kèm điểm trung bình từng nhóm, điểm tổng kết chuẩn hóa trọng số và trung bình chung của khóa học.
   */
  async getGradebook(courseId: bigint, viewer: GradebookViewer) {
    const course = await this.assertTeacherOwnerOr404(courseId, viewer);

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

    // Chỉ lấy GradeItem gắn với Assignment / Quiz ở trạng thái PUBLISHED hoặc CLOSED và maxScore > 0
    const activeStatuses = new Set<ActivityStatus>([
      ActivityStatus.PUBLISHED,
      ActivityStatus.CLOSED,
    ]);
    const validItems: CalculatorGradeItem[] = [];

    for (const gi of rawGradeItems) {
      if (!gi.maxScore.greaterThan(ZERO)) continue;
      if (gi.assignment && activeStatuses.has(gi.assignment.status)) {
        validItems.push({
          id: gi.id.toString(),
          category: gi.category,
          sourceId: gi.assignment.id.toString(),
          title: gi.assignment.title,
          maxScore: gi.maxScore,
          status: gi.assignment.status,
          dueAt: gi.assignment.dueAt,
        });
      } else if (gi.quiz && activeStatuses.has(gi.quiz.status)) {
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

    const calculated = calculateGradebookMatrix({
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
      course: {
        id: course.id.toString(),
        name: course.name,
        courseCode: course.courseCode,
        status: course.status,
      },
      config: {
        assignmentWeight: formatDecimal(assignmentWeight),
        quizWeight: formatDecimal(quizWeight),
        isDefault: !config,
        updatedAt: config?.updatedAt ?? null,
      },
      ...calculated,
    };
  }
}
