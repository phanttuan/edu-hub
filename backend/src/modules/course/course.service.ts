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
import { ActorType, CourseStatus, EnrollmentStatus, NotificationType, UserRole } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CreateCourseDto } from './dto/create-course.dto.js';
import { UpdateCourseDto } from './dto/update-course.dto.js';
import { UpdateCourseStatusDto } from './dto/update-course-status.dto.js';
import { generateCourseCode } from './utils/course-code.util.js';
import { DEFAULT_MODULE_TITLE, courseCacheNamespace } from '../learning-content/learning-content.constants.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { bumpGradebook } from '../gradebook/gradebook-cache.js';
import { resolvePage, toPaginated } from '../../common/pagination/pagination.js';
import type { CourseMembersQueryDto } from './dto/course-members-query.dto.js';
import { QuizAttemptService } from '../quiz-attempt/quiz-attempt.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { currentRequestContext } from '../../common/audit/request-context.js';
import { NotificationService } from '../notification/notification.service.js';
import {
  buildNotificationEventKey,
  NotificationEventSeed,
  NotificationTarget,
} from '../notification/notification.constants.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';

/** Học viên không thấy mã khóa học (CS-22): mã chỉ để giáo viên chia sẻ, lộ ra từ học viên là mất kiểm soát ghi danh */
function hideCourseCode<T extends { courseCode?: string }>(course: T): Omit<T, 'courseCode'> {
  const { courseCode: _courseCode, ...rest } = course;
  return rest;
}

/** Đếm chủ đề / bài tập / đề kiểm tra còn hoạt động (không tính mục trong thùng rác, NC-A5) */
const CONTENT_COUNTS = {
  modules: { where: ACTIVE },
  assignments: { where: ACTIVE },
  quizzes: { where: ACTIVE },
} as const;

/** Mốc giờ (UTC) để gộp thông báo "học viên mới tham gia" theo từng giờ */
const hourBucket = (date: Date) => date.toISOString().slice(0, 13);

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
    // Nhật ký hệ thống (CS-47) và thông báo ghi danh (CS-22, CS-32) — tùy chọn cho unit test cũ
    @Optional() private readonly audit?: AuditLogService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly cloudinary?: CloudinaryService,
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
   * Cập nhật thông tin môn học (tên, mô tả, nhận học viên bằng mã). Chỉ cho phép khi môn học chưa bị ARCHIVED.
   * Có `actorId` → ghi nhật ký COURSE_UPDATED trong cùng giao dịch, chỉ gồm các trường thực sự đổi
   * (giá trị trước / sau); gửi lại đúng giá trị cũ thì không ghi.
   */
  async update(courseId: bigint, dto: UpdateCourseDto, actorId?: bigint) {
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

    const dataToUpdate: { name?: string; description?: string; joinEnabled?: boolean } = {};
    if (dto.name !== undefined) {
      dataToUpdate.name = dto.name;
    }
    if (dto.description !== undefined) {
      dataToUpdate.description = dto.description;
    }
    // CS-21: nhận / ngừng nhận học viên mới bằng mã — tách khỏi trạng thái khóa học
    if (dto.joinEnabled !== undefined) {
      dataToUpdate.joinEnabled = dto.joinEnabled;
    }

    const changed = (Object.keys(dataToUpdate) as (keyof typeof dataToUpdate)[]).filter(
      (key) => dataToUpdate[key] !== existing[key],
    );
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.course.update({
        where: { id: courseId },
        data: dataToUpdate,
      });
      if (actorId !== undefined && changed.length) {
        await this.audit?.recordIn(tx, {
          actorId,
          action: AuditAction.COURSE_UPDATED,
          entityType: 'Course',
          entityId: courseId,
          before: Object.fromEntries(changed.map((key) => [key, existing[key]])),
          after: Object.fromEntries(changed.map((key) => [key, dataToUpdate[key]])),
        });
      }
      return row;
    });
    // Tên / mô tả nằm trong cây nội dung đã đệm của mọi người xem
    await this.bumpCourseCache(courseId);
    return courseDates(updated);
  }

  /** Dữ liệu khóa học đổi → tăng phiên bản đệm của khóa (NC-A4), mọi bản đệm cũ hết hiệu lực trên mọi máy chủ */
  private async bumpCourseCache(courseId: bigint) {
    await this.cache?.bumpVersion(courseCacheNamespace(courseId));
  }

  /** Thành viên đổi (tham gia / rời / bị gỡ / khôi phục) → hàng của sổ điểm đổi, làm mới đệm sổ điểm */
  private async bumpMembership(courseId: bigint) {
    await this.bumpCourseCache(courseId);
    await bumpGradebook(this.cache, courseId);
  }

  /**
   * Thay đổi trạng thái môn học (Đóng, Lưu trữ, Mở lại).
   * Có `audit` (giáo viên phụ trách hoặc quản trị viên thao tác) → đổi có điều kiện chống ghi đè đồng thời và ghi
   * nhật ký COURSE_STATUS_CHANGED trong cùng giao dịch. Quản trị viên bắt buộc nêu lý do; giáo viên thì không.
   */
  async changeStatus(courseId: bigint, dto: UpdateCourseStatusDto, audit?: {
    actorId: bigint; reason?: string; requestId?: string;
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

    const ctx = currentRequestContext();
    const updated = audit
      ? await this.prisma.$transaction(async (tx) => {
          const result = await tx.course.updateMany({
            where: { id: courseId, status: existing.status, updatedAt: existing.updatedAt },
            data: { status: dto.status },
          });
          if (result.count !== 1) throw new ConflictException('Khóa học vừa thay đổi. Vui lòng tải lại');
          await tx.auditLog.create({ data: {
            actorId: audit.actorId, action: AuditAction.COURSE_STATUS_CHANGED, entityType: 'Course', entityId: courseId,
            requestId: audit.requestId ?? ctx?.requestId ?? null, ipAddress: ctx?.ipAddress ?? null,
            userAgent: ctx?.userAgent ?? null, beforeData: { status: existing.status },
            afterData: { status: dto.status, ...(audit.reason ? { reason: audit.reason } : {}) },
          } });
          return tx.course.findUniqueOrThrow({ where: { id: courseId } });
        })
      : await this.prisma.course.update({ where: { id: courseId }, data: { status: dto.status } });
    await this.bumpCourseCache(courseId);
    return courseDates(updated);
  }

  /**
   * Lấy chi tiết môn học
   */
  async findOne(courseId: bigint, viewerRole?: UserRole) {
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
            ...CONTENT_COUNTS,
          },
        },
      },
    });

    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    return viewerRole === UserRole.STUDENT ? hideCourseCode(courseDates(course)) : courseDates(course);
  }

  /**
   * Danh sách thành viên khóa học, phân trang ở máy chủ (NC-A2): `{ owner, items, meta, removedCount? }`.
   * - `status=ACTIVE` (mặc định): học viên đang tham gia, theo thứ tự tham gia.
   * - `status=REMOVED`: học viên đã bị gỡ / đã rời (mới nhất trước) — chỉ chủ khóa học / quản trị viên.
   * - `search`: tìm theo họ tên; chủ khóa học / quản trị viên tìm được cả theo email (chỉ mục trigram).
   * Quyền truy cập do CourseMemberGuard đảm bảo (chủ lớp / học viên ACTIVE / admin).
   * Email của học viên chỉ trả cho chủ lớp / admin (học viên khác chỉ thấy email của chính mình).
   */
  async findMembers(
    courseId: bigint,
    requester: { id: bigint; role: UserRole },
    query: CourseMembersQueryDto = {},
  ) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { owner: { select: { id: true, fullName: true, email: true, avatarUrl: true } } },
    });
    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    const canSeeEmails = requester.role === UserRole.ADMIN || course.owner.id === requester.id;
    const status = query.status === 'REMOVED' ? EnrollmentStatus.REMOVED : EnrollmentStatus.ACTIVE;
    if (status === EnrollmentStatus.REMOVED && !canSeeEmails) {
      throw new ForbiddenException('Chỉ giáo viên phụ trách mới xem được học viên đã rời khóa học');
    }

    const search = query.search?.trim();
    const where: Prisma.EnrollmentWhereInput = {
      courseId,
      status,
      ...(search && {
        student: {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            // Học viên không dò được email bạn học qua kết quả tìm kiếm
            ...(canSeeEmails ? [{ email: { contains: search, mode: 'insensitive' as const } }] : []),
          ],
        },
      }),
    };
    const page = resolvePage(query);
    const [total, rows, removedCount] = await Promise.all([
      this.prisma.enrollment.count({ where }),
      this.prisma.enrollment.findMany({
        where,
        select: {
          status: true,
          joinedAt: true,
          removedAt: true,
          student: { select: { id: true, fullName: true, email: true, avatarUrl: true } },
        },
        orderBy:
          status === EnrollmentStatus.REMOVED
            ? [{ removedAt: 'desc' }, { id: 'desc' }]
            : [{ joinedAt: 'asc' }, { id: 'asc' }],
        skip: page.skip,
        take: page.take,
      }),
      // Chủ khóa học thấy ngay có bao nhiêu học viên đã rời (mục "Đã gỡ") mà không phải tải danh sách đó
      canSeeEmails
        ? this.prisma.enrollment.count({ where: { courseId, status: EnrollmentStatus.REMOVED } })
        : Promise.resolve(undefined),
    ]);

    const items = rows.map((e) => {
      const { email, ...student } = e.student;
      return {
        ...student,
        ...((canSeeEmails || student.id === requester.id) && { email }),
        status: e.status,
        joinedAt: e.joinedAt,
        ...(status === EnrollmentStatus.REMOVED && { removedAt: e.removedAt }),
      };
    });
    return {
      owner: course.owner,
      ...toPaginated(items, total, page),
      ...(removedCount !== undefined && { removedCount }),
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
              ...CONTENT_COUNTS,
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
   * Lấy danh sách môn học mà học viên đang tham gia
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

    if (filter.search?.trim()) {
      // Học viên không thấy mã khóa học → chỉ tìm theo tên / giáo viên (không dò được mã qua kết quả tìm)
      const trimmed = filter.search.trim();
      where.OR = [
        { name: { contains: trimmed, mode: 'insensitive' } },
        { owner: { fullName: { contains: trimmed, mode: 'insensitive' } } },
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
              ...CONTENT_COUNTS,
            },
          },
        },
      }),
    ]);

    return {
      items: items.map((c) => hideCourseCode(courseDates(c))),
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
              ...CONTENT_COUNTS,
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
   * Học viên tham gia khóa học bằng mã khóa học.
   * - Khóa đã kết thúc (CLOSED) / lưu trữ (ARCHIVED) hoặc đang tắt nhận học viên (`joinEnabled = false`) → từ chối (CS-21).
   * - Từng bị giáo viên gỡ → không tự vào lại được; từng TỰ rời khóa → được tham gia lại bằng mã (CS-22).
   * - Báo cho giáo viên, gộp theo khóa học trong từng giờ (CS-32).
   */
  async joinCourse(studentId: bigint, courseCode: string) {
    const normalizedCode = courseCode.trim().toUpperCase();

    const course = await this.prisma.course.findUnique({
      where: { courseCode: normalizedCode },
    });

    if (!course) {
      throw new NotFoundException('Mã khóa học không hợp lệ hoặc không tồn tại');
    }

    if (course.status === CourseStatus.ARCHIVED) {
      throw new ForbiddenException('Khóa học đã lưu trữ, không thể tham gia');
    }
    if (course.status === CourseStatus.CLOSED) {
      throw new ForbiddenException('Khóa học đã kết thúc, không nhận học viên mới');
    }
    if (!course.joinEnabled) {
      throw new ForbiddenException(
        'Khóa học đang tạm ngừng nhận học viên mới. Vui lòng liên hệ giáo viên phụ trách.',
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

      // Lần rời khóa gần nhất do học viên TỰ rời → cho tham gia lại; do giáo viên gỡ → không (thao tác gỡ
      // sẽ vô nghĩa nếu học viên cầm mã vào lại được). Chỉ chủ khóa học khôi phục được (restoreMember).
      const lastChange = await this.prisma.auditLog.findFirst({
        where: {
          entityType: 'Enrollment',
          entityId: existingEnrollment.id,
          action: {
            in: [AuditAction.ENROLLMENT_LEFT, AuditAction.ENROLLMENT_REMOVED, AuditAction.ENROLLMENT_RESTORED],
          },
        },
        orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
        select: { action: true },
      });
      if (lastChange?.action !== AuditAction.ENROLLMENT_LEFT) {
        throw new ForbiddenException(
          'Bạn đã bị giáo viên gỡ khỏi khóa học này. Vui lòng liên hệ giáo viên để được thêm lại.',
        );
      }

      const reactivated = await this.prisma.enrollment.update({
        where: { id: existingEnrollment.id },
        data: { status: EnrollmentStatus.ACTIVE, removedAt: null },
      });
      await this.bumpMembership(course.id);
      await this.notifyOwnerJoined(course, studentId);
      return { course: hideCourseCode(course), enrollment: reactivated, isReactivated: true };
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
      await bumpGradebook(this.cache, course.id);
      await this.notifyOwnerJoined(course, studentId);

      return {
        course: hideCourseCode(course),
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
   * Báo giáo viên có học viên tham gia (CS-22, CS-32): một thông báo cho mỗi khóa học mỗi giờ; học viên thứ hai
   * trở đi trong cùng giờ chỉ cập nhật nội dung (số học viên mới), không bắn thêm thông báo.
   */
  private async notifyOwnerJoined(course: { id: bigint; name: string }, studentId: bigint) {
    if (!this.notifications) return;
    try {
      const bucket = hourBucket(new Date());
      const eventKey = buildNotificationEventKey(NotificationEventSeed.enrollmentReceived(course.id, bucket));
      const [student, joinedThisHour] = await Promise.all([
        this.prisma.user.findUnique({ where: { id: studentId }, select: { fullName: true } }),
        this.prisma.enrollment.count({
          where: {
            courseId: course.id,
            status: EnrollmentStatus.ACTIVE,
            joinedAt: { gte: new Date(`${bucket}:00:00.000Z`) },
          },
        }),
      ]);
      const name = student?.fullName ?? 'Một học viên';
      const content = {
        title: `Học viên mới tham gia «${course.name}»`,
        message:
          joinedThisHour > 1
            ? `${name} và ${joinedThisHour - 1} học viên khác vừa tham gia khóa học «${course.name}» bằng mã khóa học.`
            : `${name} vừa tham gia khóa học «${course.name}» bằng mã khóa học.`,
      };
      const created = await this.notifications.notifyCourseOwner(course.id, {
        eventKey,
        type: NotificationType.ENROLLMENT_NEW,
        ...content,
        targetType: NotificationTarget.COURSE,
        targetId: course.id,
      });
      if (created === 0) await this.notifications.updateContent(eventKey, content);
    } catch (err) {
      this.logger.warn(`Không gửi được thông báo học viên mới cho khóa học ${course.id}: ${(err as Error).message}`);
    }
  }

  /**
   * Báo cho học viên khi bị gỡ khỏi / được khôi phục vào khóa học (CS-22). Gọi trong giao dịch đổi ghi danh (`tx`)
   * → thông báo nằm trong outbox (NC-A3): ghi danh đổi thành công thì thông báo chắc chắn được phát.
   */
  private async notifyStudentEnrollment(
    courseId: bigint,
    studentId: bigint,
    action: 'removed' | 'restored',
    at: Date,
    tx: Prisma.TransactionClient,
  ) {
    if (!this.notifications) return;
    const course = await tx.course.findUnique({ where: { id: courseId }, select: { name: true } });
    const name = course?.name ?? 'khóa học';
    await this.notifications.createMany({
      recipientIds: [studentId],
      courseId,
      eventKey: buildNotificationEventKey(`enrollment:updated:${courseId}:${studentId}:${action}:${at.toISOString()}`),
      type: NotificationType.ENROLLMENT_UPDATED,
      title:
        action === 'removed'
          ? `Bạn đã được gỡ khỏi khóa học «${name}»`
          : `Bạn đã được thêm lại vào khóa học «${name}»`,
      message:
        action === 'removed'
          ? `Giáo viên đã gỡ bạn khỏi khóa học «${name}». Bài nộp và điểm của bạn vẫn được giữ lại; hãy liên hệ giáo viên nếu đây là nhầm lẫn.`
          : `Giáo viên đã khôi phục bạn vào khóa học «${name}». Bạn có thể tiếp tục học và xem lại bài làm, điểm số trước đây.`,
      targetType: NotificationTarget.COURSE,
      targetId: courseId,
    }, tx);
  }

  /**
   * Dọn dẹp chung khi học viên rời khóa (bị gỡ hoặc tự rời): xóa đệm cây nội dung, chốt lượt làm bài dở,
   * bỏ thẻ khóa học khỏi lịch cá nhân.
   */
  private async afterEnrollmentEnded(courseId: bigint, studentId: bigint) {
    await this.bumpMembership(courseId);
    // Lượt làm bài trắc nghiệm đang dở → chốt ngay, không để treo vô thời hạn
    await this.quizAttempts?.finalizeStudentAttempts(courseId, studentId);
    // Lịch cá nhân gắn thẻ khóa học này → bỏ thẻ (học viên không còn truy cập khóa), sự kiện vẫn giữ
    await this.prisma.calendarEvent.updateMany({
      where: { createdBy: studentId, scope: 'PERSONAL', tagCourseId: courseId },
      data: { tagCourseId: null },
    });
  }

  /**
   * Gỡ học viên khỏi khóa học (CH-91)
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
        'Chỉ chủ sở hữu khóa học mới có quyền gỡ học viên',
      );
    }

    // Khóa học lưu trữ là chỉ đọc (cũng không khôi phục thành viên được) → gỡ ở đây là không hoàn tác được
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ nên không thể gỡ học viên');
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

    const removedAt = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.enrollment.update({
        where: { id: enrollment.id },
        data: { status: EnrollmentStatus.REMOVED, removedAt },
      });
      // CS-47: ghi trong cùng giao dịch — lịch sử này còn quyết định học viên có tự vào lại được không
      await this.recordEnrollmentAudit(tx, {
        actorId: requesterId,
        action: AuditAction.ENROLLMENT_REMOVED,
        entityId: enrollment.id,
        before: { status: EnrollmentStatus.ACTIVE },
        after: { status: EnrollmentStatus.REMOVED, courseId: courseId.toString(), studentId: studentId.toString() },
      });
      await this.notifyStudentEnrollment(courseId, studentId, 'removed', removedAt, tx);
      return row;
    });
    await this.afterEnrollmentEnded(courseId, studentId);

    return {
      message: 'Đã gỡ học viên khỏi khóa học',
      data: updated,
    };
  }

  /**
   * Khôi phục học viên đã bị gỡ / đã tự rời (REMOVED → ACTIVE). Chỉ chủ khóa học — học viên bị gỡ không tự
   * tham gia lại được bằng mã. Bài nộp / điểm cũ vẫn còn nên hiện lại như trước.
   */
  async restoreMember(courseId: bigint, studentId: bigint, actorId: bigint | null = null) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, status: true },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ nên không thể khôi phục học viên');
    }

    const enrollment = await this.prisma.enrollment.findFirst({
      where: { courseId, studentId, status: EnrollmentStatus.REMOVED },
      select: { id: true },
    });
    if (!enrollment) {
      throw new NotFoundException('Không tìm thấy học viên đã bị gỡ trong khóa học này');
    }
    const restoredAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const restored = await tx.enrollment.updateMany({
        where: { id: enrollment.id, status: EnrollmentStatus.REMOVED },
        data: { status: EnrollmentStatus.ACTIVE, removedAt: null },
      });
      if (restored.count === 0) {
        throw new NotFoundException('Không tìm thấy học viên đã bị gỡ trong khóa học này');
      }
      await this.recordEnrollmentAudit(tx, {
        actorId,
        action: AuditAction.ENROLLMENT_RESTORED,
        entityId: enrollment.id,
        before: { status: EnrollmentStatus.REMOVED },
        after: { status: EnrollmentStatus.ACTIVE, courseId: courseId.toString(), studentId: studentId.toString() },
      });
      await this.notifyStudentEnrollment(courseId, studentId, 'restored', restoredAt, tx);
    });
    await this.bumpMembership(courseId);

    return { message: 'Đã khôi phục học viên vào khóa học' };
  }

  /**
   * Học viên tự rời khóa học (CS-22). Giữ bài nộp và điểm như khi bị gỡ; khác ở chỗ học viên được
   * tham gia lại bằng mã khóa học nếu khóa còn nhận học viên.
   */
  async leaveCourse(studentId: bigint, courseId: bigint) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, status: true },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ nên không thể rời khóa học');
    }
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { uk_enrollments_course_student: { courseId, studentId } },
      select: { id: true, status: true },
    });
    if (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE) {
      throw new NotFoundException('Bạn không phải thành viên của khóa học này');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.enrollment.update({
        where: { id: enrollment.id },
        data: { status: EnrollmentStatus.REMOVED, removedAt: new Date() },
      });
      // Bắt buộc ghi cùng giao dịch: joinCourse dựa vào bản ghi này để cho học viên tự tham gia lại
      await this.recordEnrollmentAudit(tx, {
        actorId: studentId,
        action: AuditAction.ENROLLMENT_LEFT,
        entityId: enrollment.id,
        before: { status: EnrollmentStatus.ACTIVE },
        after: { status: EnrollmentStatus.REMOVED, courseId: courseId.toString(), studentId: studentId.toString() },
      });
    });
    await this.afterEnrollmentEnded(courseId, studentId);
    return { message: 'Bạn đã rời khóa học. Bài nộp và điểm số trước đây vẫn được giữ lại.' };
  }

  private async recordEnrollmentAudit(
    tx: Prisma.TransactionClient,
    entry: {
      actorId: bigint | null;
      action: (typeof AuditAction)[keyof typeof AuditAction];
      entityId: bigint;
      before: Prisma.InputJsonValue;
      after: Prisma.InputJsonValue;
    },
  ) {
    if (this.audit) {
      await this.audit.recordIn(tx, { ...entry, entityType: 'Enrollment' });
      return;
    }
    if (typeof tx.auditLog?.create === 'function') {
      await tx.auditLog.create({
        data: {
          actorId: entry.actorId,
          actorType: entry.actorId === null ? ActorType.SYSTEM : ActorType.USER,
          action: entry.action,
          entityType: 'Enrollment',
          entityId: entry.entityId,
          beforeData: entry.before,
          afterData: entry.after,
        },
      });
    }
  }

  /**
   * Đổi mã khóa học (CS-22): mã cũ hết hiệu lực ngay, học viên đang học không bị ảnh hưởng.
   * Dùng khi mã bị lộ — thay cho việc phải đóng cả khóa học.
   */
  async regenerateCourseCode(courseId: bigint, actorId: bigint) {
    const existing = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, status: true, courseCode: true },
    });
    if (!existing) throw new NotFoundException('Khóa học không tồn tại');
    if (existing.status !== CourseStatus.ACTIVE) {
      throw new BadRequestException('Chỉ đổi được mã cho khóa học đang hoạt động');
    }

    for (let attempt = 1; attempt <= 5; attempt++) {
      const courseCode = generateCourseCode();
      try {
        const updated = await this.prisma.$transaction(async (tx) => {
          const row = await tx.course.update({ where: { id: courseId }, data: { courseCode } });
          await this.audit?.recordIn(tx, {
            actorId,
            action: AuditAction.COURSE_CODE_REGENERATED,
            entityType: 'Course',
            entityId: courseId,
            before: { courseCode: existing.courseCode },
            after: { courseCode },
          });
          return row;
        });
        await this.bumpCourseCache(courseId);
        return courseDates(updated);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') continue;
        throw error;
      }
    }
    throw new InternalServerErrorException('Không thể sinh mã khóa học mới. Vui lòng thử lại.');
  }

  /**
   * Xóa khóa học tạo nhầm (CS-22, CS-63): chỉ khi CHƯA có dữ liệu học tập (bài nộp, lượt làm, điểm,
   * lịch sử điểm, tiến độ học). Có dữ liệu → 409, hướng dẫn kết thúc / lưu trữ thay vì xóa.
   */
  async deleteCourse(courseId: bigint, actorId: bigint) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, name: true, status: true, courseCode: true },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ. Hãy khôi phục trước khi xóa.');
    }

    const [submissions, attempts, grades, histories, progresses] = await Promise.all([
      this.prisma.submission.count({ where: { assignment: { courseId } } }),
      this.prisma.quizAttempt.count({ where: { quiz: { courseId } } }),
      this.prisma.grade.count({ where: { gradeItem: { courseId } } }),
      this.prisma.gradeHistory.count({ where: { gradeItem: { courseId } } }),
      this.prisma.lessonProgress.count({ where: { lesson: { module: { courseId } } } }),
    ]);
    if (submissions + attempts + grades + histories + progresses > 0) {
      throw new ConflictException(
        'Khóa học đã có dữ liệu học tập nên không thể xóa. Hãy kết thúc hoặc lưu trữ khóa học.',
      );
    }

    const [resources, stagedFiles] = await Promise.all([
      this.prisma.resource.findMany({ where: { lesson: { module: { courseId } } }, select: { storageKey: true } }),
      this.prisma.teachingPlanFile.findMany({ where: { courseId }, select: { storageKey: true } }),
    ]);

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.audit?.recordIn(tx, {
          actorId,
          action: AuditAction.COURSE_DELETED,
          entityType: 'Course',
          entityId: courseId,
          before: { name: course.name, courseCode: course.courseCode, status: course.status },
        });
        await tx.course.delete({ where: { id: courseId } });
      });
    } catch (error) {
      // Dữ liệu học tập phát sinh giữa lúc kiểm tra và lúc xóa → cơ sở dữ liệu chặn (Restrict)
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new ConflictException('Khóa học vừa phát sinh dữ liệu học tập nên không thể xóa. Hãy lưu trữ khóa học.');
      }
      throw error;
    }
    await this.bumpCourseCache(courseId);
    await this.cloudinary?.destroyMany([...resources, ...stagedFiles].map((r) => r.storageKey));
    return { message: 'Đã xóa khóa học' };
  }
}
