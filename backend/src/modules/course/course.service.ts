import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  InternalServerErrorException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { CourseStatus, EnrollmentStatus, UserRole } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CreateCourseDto } from './dto/create-course.dto.js';
import { UpdateCourseDto } from './dto/update-course.dto.js';
import { UpdateCourseStatusDto } from './dto/update-course-status.dto.js';
import { generateCourseCode } from './utils/course-code.util.js';
import { DEFAULT_MODULE_TITLE } from '../learning-content/learning-content.constants.js';
import { QuizAttemptService } from '../quiz-attempt/quiz-attempt.service.js';
import { CacheService } from '../../common/redis/cache.service.js';

/** Khóa cache cây nội dung của một sinh viên trong khóa học — cùng định dạng với LearningContentService */
const studentContentCacheKey = (courseId: bigint, studentId: bigint) =>
  `course:${courseId}:content:${UserRole.STUDENT}:${studentId}`;

function courseDates<T extends { startDate?: Date | null; endDate?: Date | null }>(course: T) {
  return { ...course, ...('startDate' in course ? { startDate: course.startDate?.toISOString().slice(0, 10) ?? null } : {}), ...('endDate' in course ? { endDate: course.endDate?.toISOString().slice(0, 10) ?? null } : {}) };
}

export interface CourseListFilter {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class CourseService {
  private readonly logger = new Logger(CourseService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Tùy chọn để unit test cũ (new CourseService(prisma)) không phải truyền thêm
    @Optional() private readonly quizAttempts?: QuizAttemptService,
    // Xóa cache cây nội dung khóa học khi đổi tên / trạng thái / thành viên
    @Optional() private readonly cache?: CacheService,
  ) {}

  /**
   * Tạo môn học mới (chỉ dành cho Giảng viên / Giáo viên)
   * Tự động sinh mã duy nhất có cơ chế retry khi đụng unique constraint.
   */
  async create(teacherId: bigint, dto: CreateCourseDto) {
    const maxRetries = 5;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const courseCode = generateCourseCode();
      try {
        const course = await this.prisma.course.create({
          data: {
            ownerId: teacherId,
            courseCode,
            name: dto.name,
            description: dto.description ?? null,
            status: CourseStatus.ACTIVE,
            // Mỗi môn học luôn có module mặc định "Chung" (tạo cùng transaction)
            modules: {
              create: { title: DEFAULT_MODULE_TITLE, orderIndex: 1, isDefault: true },
            },
          },
        });
        return courseDates(course);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          this.logger.warn(
            `Trùng mã khóa học ${courseCode} ở lần thử ${attempt}. Đang sinh lại mã...`,
          );
          if (attempt === maxRetries) {
            throw new InternalServerErrorException(
              'Không thể khởi tạo mã khóa học duy nhất. Vui lòng thử lại.',
            );
          }
          continue;
        }
        throw error;
      }
    }

    throw new InternalServerErrorException(
      'Không thể khởi tạo mã khóa học duy nhất. Vui lòng thử lại.',
    );
  }

  /**
   * Cập nhật thông tin môn học (Tên, mô tả)
   * Chỉ cho phép khi môn học chưa bị ARCHIVED.
   */
  async update(courseId: bigint, dto: UpdateCourseDto) {
    const existing = await this.prisma.course.findUnique({
      where: { id: courseId },
    });

    if (!existing) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    if (existing.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(
        'Khóa học đã lưu trữ, không thể chỉnh sửa thông tin',
      );
    }

    const dataToUpdate: Prisma.CourseUpdateInput = {};
    if (dto.name !== undefined) {
      dataToUpdate.name = dto.name;
    }
    if (dto.description !== undefined) {
      dataToUpdate.description = dto.description;
    }

    const updated = await this.prisma.course.update({
      where: { id: courseId },
      data: dataToUpdate,
    });
    // Tên / mô tả nằm trong cây nội dung đã đệm của mọi người xem
    await this.cache?.delByPrefix(`course:${courseId}:`);
    return courseDates(updated);
  }

  /**
   * Thay đổi trạng thái môn học (Đóng, Lưu trữ, Mở lại)
   */
  async changeStatus(courseId: bigint, dto: UpdateCourseStatusDto, audit?: {
    actorId: bigint; reason: string; requestId?: string;
  }) {
    const existing = await this.prisma.course.findUnique({
      where: { id: courseId },
    });

    if (!existing) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    if (existing.status === dto.status) {
      throw new ConflictException('Khóa học đã ở trạng thái này');
    }

    // Kiểm tra quy tắc chuyển trạng thái
    if (existing.status === CourseStatus.ARCHIVED && dto.status !== CourseStatus.ACTIVE) {
      throw new BadRequestException(
        'Khóa học lưu trữ chỉ có thể khôi phục về trạng thái hoạt động',
      );
    }

    const updated = audit
      ? await this.prisma.$transaction(async (tx) => {
          const result = await tx.course.updateMany({
            where: { id: courseId, status: existing.status, updatedAt: existing.updatedAt },
            data: { status: dto.status },
          });
          if (result.count !== 1) throw new ConflictException('Khóa học vừa thay đổi. Vui lòng tải lại');
          await tx.auditLog.create({ data: {
            actorId: audit.actorId, action: 'COURSE_STATUS_CHANGED', entityType: 'Course', entityId: courseId,
            requestId: audit.requestId, beforeData: { status: existing.status },
            afterData: { status: dto.status, reason: audit.reason },
          } });
          return tx.course.findUniqueOrThrow({ where: { id: courseId } });
        })
      : await this.prisma.course.update({ where: { id: courseId }, data: { status: dto.status } });
    await this.cache?.delByPrefix(`course:${courseId}:`);
    return courseDates(updated);
  }

  /**
   * Lấy chi tiết môn học
   */
  async findOne(courseId: bigint) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      include: {
        owner: {
          select: {
            id: true,
            fullName: true,
            email: true,
            avatarUrl: true,
          },
        },
        _count: {
          select: {
            enrollments: {
              where: { status: EnrollmentStatus.ACTIVE },
            },
            modules: true,
            assignments: true,
            quizzes: true,
          },
        },
      },
    });

    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    return courseDates(course);
  }

  /**
   * Lấy danh sách thành viên lớp học: giảng viên phụ trách + sinh viên đang tham gia.
   * Quyền truy cập do CourseMemberGuard đảm bảo (chủ lớp / sinh viên ACTIVE / admin).
   * Email của sinh viên chỉ trả cho chủ lớp / admin (sinh viên khác chỉ thấy email của chính mình).
   */
  async findMembers(courseId: bigint, requester: { id: bigint; role: UserRole }) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        owner: {
          select: {
            id: true,
            fullName: true,
            email: true,
            avatarUrl: true,
          },
        },
        enrollments: {
          where: { status: EnrollmentStatus.ACTIVE },
          select: {
            status: true,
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
          orderBy: { joinedAt: 'asc' },
        },
      },
    });

    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    const canSeeEmails = requester.role === UserRole.ADMIN || course.owner.id === requester.id;

    // Chủ khóa học / admin thấy thêm danh sách đã bị gỡ để khôi phục khi cần
    const removedStudents = canSeeEmails
      ? (
          await this.prisma.enrollment.findMany({
            where: { courseId, status: EnrollmentStatus.REMOVED },
            select: {
              removedAt: true,
              student: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
            },
            orderBy: { removedAt: 'desc' },
          })
        ).map((e) => ({ ...e.student, status: EnrollmentStatus.REMOVED, removedAt: e.removedAt }))
      : undefined;

    return {
      ...(removedStudents && { removedStudents }),
      owner: course.owner,
      students: course.enrollments.map((e) => {
        const { email, ...student } = e.student;
        return {
          ...student,
          ...((canSeeEmails || student.id === requester.id) && { email }),
          status: e.status,
          joinedAt: e.joinedAt,
        };
      }),
    };
  }

  /**
   * Lấy danh sách môn học do giáo viên quản lý
   */
  async findTeacherCourses(teacherId: bigint, filter: CourseListFilter) {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(50, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CourseWhereInput = {
      ownerId: teacherId,
    };

    if (filter.status && filter.status !== 'all') {
      const upperStatus = filter.status.toUpperCase();
      if (Object.values(CourseStatus).includes(upperStatus as CourseStatus)) {
        where.status = upperStatus as CourseStatus;
      }
    } else if (!filter.status) {
      // Mặc định ẩn ARCHIVED nếu không truyền query status
      where.status = {
        in: [CourseStatus.ACTIVE, CourseStatus.CLOSED],
      };
    }

    if (filter.search) {
      const trimmed = filter.search.trim();
      where.OR = [
        { name: { contains: trimmed, mode: 'insensitive' } },
        { courseCode: { contains: trimmed, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.course.count({ where }),
      this.prisma.course.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        include: {
          _count: {
            select: {
              enrollments: {
                where: { status: EnrollmentStatus.ACTIVE },
              },
              modules: true,
              assignments: true,
              quizzes: true,
            },
          },
        },
      }),
    ]);

    return {
      items: items.map(courseDates),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Lấy danh sách môn học mà sinh viên đang tham gia
   */
  async findStudentCourses(studentId: bigint, filter: CourseListFilter) {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(50, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CourseWhereInput = {
      enrollments: {
        some: {
          studentId,
          status: EnrollmentStatus.ACTIVE,
        },
      },
    };

    if (filter.status && filter.status !== 'all') {
      const upperStatus = filter.status.toUpperCase();
      if (Object.values(CourseStatus).includes(upperStatus as CourseStatus)) {
        where.status = upperStatus as CourseStatus;
      }
    } else if (!filter.status) {
      // Mặc định ẩn ARCHIVED nếu không truyền query status
      where.status = {
        in: [CourseStatus.ACTIVE, CourseStatus.CLOSED],
      };
    }

    if (filter.search) {
      const trimmed = filter.search.trim();
      where.OR = [
        { name: { contains: trimmed, mode: 'insensitive' } },
        { courseCode: { contains: trimmed, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.course.count({ where }),
      this.prisma.course.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: 'desc' },
        include: {
          owner: {
            select: {
              id: true,
              fullName: true,
              email: true,
              avatarUrl: true,
            },
          },
          _count: {
            select: {
              enrollments: {
                where: { status: EnrollmentStatus.ACTIVE },
              },
              modules: true,
              assignments: true,
              quizzes: true,
            },
          },
        },
      }),
    ]);

    return {
      items: items.map(courseDates),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Lấy danh sách tất cả môn học (Quản trị viên)
   */
  async findAllCourses(filter: CourseListFilter) {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(50, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;

    const where: Prisma.CourseWhereInput = {};

    if (filter.status && filter.status !== 'all') {
      const upperStatus = filter.status.toUpperCase();
      if (Object.values(CourseStatus).includes(upperStatus as CourseStatus)) {
        where.status = upperStatus as CourseStatus;
      }
    }

    if (filter.search) {
      const trimmed = filter.search.trim();
      where.OR = [
        { name: { contains: trimmed, mode: 'insensitive' } },
        { courseCode: { contains: trimmed, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      this.prisma.course.count({ where }),
      this.prisma.course.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        include: {
          owner: {
            select: {
              id: true,
              fullName: true,
              email: true,
              avatarUrl: true,
            },
          },
          _count: {
            select: {
              enrollments: {
                where: { status: EnrollmentStatus.ACTIVE },
              },
              modules: true,
              assignments: true,
              quizzes: true,
            },
          },
        },
      }),
    ]);

    return {
      items: items.map(courseDates),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Sinh viên tham gia môn học bằng mã mời
   * Tự động tái kích hoạt và khôi phục quyền nếu sinh viên từng bị xóa trước đó.
   */
  async joinCourse(studentId: bigint, courseCode: string) {
    const normalizedCode = courseCode.trim().toUpperCase();

    const course = await this.prisma.course.findUnique({
      where: { courseCode: normalizedCode },
    });

    if (!course) {
      throw new NotFoundException('Mã khóa học không hợp lệ hoặc không tồn tại');
    }

    if (
      course.status === CourseStatus.CLOSED ||
      course.status === CourseStatus.ARCHIVED
    ) {
      throw new ForbiddenException(
        'Khóa học đã đóng hoặc lưu trữ, không thể tham gia',
      );
    }

    // Kiểm tra thông tin đăng ký hiện tại
    const existingEnrollment = await this.prisma.enrollment.findUnique({
      where: {
        uk_enrollments_course_student: {
          courseId: course.id,
          studentId,
        },
      },
    });

    if (existingEnrollment) {
      if (existingEnrollment.status === EnrollmentStatus.ACTIVE) {
        throw new ConflictException('Bạn đã là thành viên của khóa học này');
      }

      // Đã bị giáo viên gỡ → không tự vào lại bằng mã mời (mã vẫn còn trong tay sinh viên,
      // nếu cho phép thì thao tác "gỡ" vô nghĩa). Chỉ chủ khóa học khôi phục được (restoreMember).
      throw new ForbiddenException(
        'Bạn đã bị giáo viên gỡ khỏi khóa học này. Vui lòng liên hệ giáo viên để được thêm lại.',
      );
    }

    // Tạo mới enrollment
    try {
      const newEnrollment = await this.prisma.enrollment.create({
        data: {
          courseId: course.id,
          studentId,
          status: EnrollmentStatus.ACTIVE,
        },
      });

      return {
        course,
        enrollment: newEnrollment,
        isReactivated: false,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Bạn đã là thành viên của khóa học này');
      }
      throw error;
    }
  }

  /**
   * Gỡ sinh viên khỏi khóa học (CH-91)
   * Chỉ chủ sở hữu (owner) mới có quyền gỡ.
   * Giữ nguyên bài nộp và điểm số, chuyển status -> REMOVED và ghi nhận removedAt.
   */
  async removeMember(requesterId: bigint, courseId: bigint, studentId: bigint) {
    if (requesterId === studentId) {
      throw new ConflictException('Không thể tự gỡ chính mình khỏi khóa học');
    }

    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, ownerId: true, status: true },
    });

    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    if (course.ownerId !== requesterId) {
      throw new ForbiddenException(
        'Chỉ chủ sở hữu khóa học mới có quyền gỡ sinh viên',
      );
    }

    // Khóa học lưu trữ là chỉ đọc (cũng không khôi phục thành viên được) → gỡ ở đây là không hoàn tác được
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ (chỉ đọc), không thể gỡ thành viên');
    }

    const enrollment = await this.prisma.enrollment.findUnique({
      where: {
        uk_enrollments_course_student: {
          courseId,
          studentId,
        },
      },
    });

    if (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE) {
      throw new NotFoundException('Thành viên không tồn tại trong khóa học');
    }

    const updated = await this.prisma.enrollment.update({
      where: { id: enrollment.id },
      data: {
        status: EnrollmentStatus.REMOVED,
        removedAt: new Date(),
      },
    });
    // Sinh viên bị gỡ không được đọc tiếp cây nội dung còn trong cache
    await this.cache?.del(studentContentCacheKey(courseId, studentId));

    // Lượt làm bài trắc nghiệm đang dở của sinh viên bị gỡ → chốt ngay, không để treo vô thời hạn
    await this.quizAttempts?.finalizeStudentAttempts(courseId, studentId);

    // Lịch cá nhân gắn thẻ khóa học này → bỏ thẻ (sinh viên không còn truy cập khóa), sự kiện vẫn giữ
    await this.prisma.calendarEvent.updateMany({
      where: { createdBy: studentId, scope: 'PERSONAL', tagCourseId: courseId },
      data: { tagCourseId: null },
    });

    return {
      message: 'Đã gỡ sinh viên khỏi khóa học',
      data: updated,
    };
  }

  /**
   * Khôi phục sinh viên đã bị gỡ (REMOVED → ACTIVE). Chỉ chủ khóa học (hoặc admin) — sinh viên
   * bị gỡ không tự tham gia lại được bằng mã mời. Bài nộp / điểm cũ vẫn còn nên hiện lại như trước.
   */
  async restoreMember(courseId: bigint, studentId: bigint) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, status: true },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ (chỉ đọc), không thể khôi phục thành viên');
    }

    const restored = await this.prisma.enrollment.updateMany({
      where: { courseId, studentId, status: EnrollmentStatus.REMOVED },
      data: { status: EnrollmentStatus.ACTIVE, removedAt: null },
    });
    if (restored.count === 0) {
      throw new NotFoundException('Không tìm thấy sinh viên đã bị gỡ trong khóa học này');
    }
    await this.cache?.del(studentContentCacheKey(courseId, studentId));

    return { message: 'Đã khôi phục sinh viên vào khóa học' };
  }
}

