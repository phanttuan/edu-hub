import { LISTED_ACTIVITY } from '../learning-content/learning-content.constants.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { deadlineInRange } from '../assignment/assignment-deadline.js';
import { sanitizeRichHtml } from '../learning-content/utils/html-sanitizer.js';
import { NotificationService } from '../notification/notification.service.js';
import { NotificationMessages } from '../notification/notification-messages.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { dashboardCacheNamespace } from '../dashboard/dashboard-cache.js';
import {
  ActivityStatus,
  AttemptStatus,
  CalendarEventScope,
  CalendarItemType,
  CourseStatus,
  EnrollmentStatus,
  EventSource,
  LessonStatus,
  LessonType,
  UserRole,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { CreateCalendarEventDto, LinkedActivityType } from './dto/create-calendar-event.dto.js';
import type { UpdateCalendarEventDto } from './dto/update-calendar-event.dto.js';
import type { QueryCalendarEventsDto } from './dto/query-calendar-events.dto.js';

export interface CalendarViewer {
  id: bigint;
  role: UserRole;
}

/** Quan hệ cần nạp cho mọi sự kiện trả về (kiểm tra quyền + hiển thị hoạt động liên quan) */
const EVENT_INCLUDE = {
  course: { select: { id: true, name: true, courseCode: true, ownerId: true, status: true } },
  tagCourse: { select: { id: true, name: true, courseCode: true, ownerId: true } },
  // deletedAt: hoạt động đã vào thùng rác (NC-A5) thì không hiện nút "Đi tới hoạt động"
  linkedLesson: { select: { id: true, title: true, status: true, deletedAt: true, module: { select: { deletedAt: true } } } },
  linkedAssignment: { select: { id: true, title: true, status: true, deletedAt: true, module: { select: { deletedAt: true } } } },
  linkedQuiz: { select: { id: true, title: true, status: true, deletedAt: true, module: { select: { deletedAt: true } } } },
} satisfies Prisma.CalendarEventInclude;

/** Hoạt động chưa bị xóa mềm, nằm trong chủ đề chưa bị xóa mềm (NC-A5) */
const LIVE_IN_MODULE = { ...ACTIVE, module: ACTIVE } as const;

type EventWithRelations = Prisma.CalendarEventGetPayload<{ include: typeof EVENT_INCLUDE }>;

/** Khoảng ngày mặc định khi client không gửi from / to */
const DEFAULT_RANGE_PAST_MS = 183 * 24 * 60 * 60_000;
const DEFAULT_RANGE_FUTURE_MS = 366 * 24 * 60 * 60_000;
/** Trần số sự kiện một lần truy vấn — chặn khoảng ngày quá rộng kéo cả bảng */
const MAX_EVENTS_PER_QUERY = 2000;

@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    // Tùy chọn để unit test (new CalendarService(prisma)) không phải truyền thêm
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly audit?: AuditLogService,
    // NC-B23: lịch thay đổi → làm mới trang tổng quan của chính người thao tác ngay (người khác: đệm tự hết hạn sau ≤ 30 giây)
    @Optional() private readonly cache?: CacheService,
  ) {}

  private async refreshDashboard(userId: bigint) {
    await this.cache?.bumpVersion(dashboardCacheNamespace(userId));
  }

  /**
   * Tính toán cặp (startAt, endAt) theo quy tắc:
   * - Nếu withoutDuration = true hoặc không có endAt & không có durationMinutes -> endAt = startAt (Jira 135)
   * - Nếu có durationMinutes -> endAt = startAt + durationMinutes
   * - Nếu có endAt -> kiểm tra endAt >= startAt (BR-EDU-149)
   */
  private resolveTimeRange(input: {
    startAt: string;
    endAt?: string | null;
    withoutDuration?: boolean;
    durationMinutes?: number;
  }): { startAt: Date; endAt: Date } {
    const startAt = new Date(input.startAt);
    if (Number.isNaN(startAt.getTime())) {
      throw new BadRequestException('Thời gian bắt đầu không hợp lệ');
    }

    if (input.withoutDuration === true) {
      return { startAt, endAt: new Date(startAt.getTime()) };
    }

    if (
      typeof input.durationMinutes === 'number' &&
      Number.isFinite(input.durationMinutes)
    ) {
      if (input.durationMinutes < 1) {
        throw new BadRequestException('Thời lượng tối thiểu là 1 phút');
      }
      const endAt = new Date(startAt.getTime() + input.durationMinutes * 60_000);
      return { startAt, endAt };
    }

    if (input.endAt) {
      const endAt = new Date(input.endAt);
      if (Number.isNaN(endAt.getTime())) {
        throw new BadRequestException('Thời gian kết thúc không hợp lệ');
      }
      if (endAt.getTime() < startAt.getTime()) {
        throw new BadRequestException(
          'Thời gian kết thúc không được sớm hơn thời gian bắt đầu',
        );
      }
      return { startAt, endAt };
    }

    return { startAt, endAt: new Date(startAt.getTime()) };
  }

  /**
   * Kiểm tra quyền của giáo viên chủ khóa học khi tạo/sửa/hủy sự kiện COURSE (Jira 135)
   */
  private async assertTeacherOwnsActiveCourse(
    courseId: bigint,
    viewer: CalendarViewer,
    db: Prisma.TransactionClient = this.prisma,
    options: { creating?: boolean } = {},
  ) {
    // Quản trị viên chỉ được xem nội dung khóa học (kể cả sự kiện khóa học)
    if (viewer.role !== UserRole.TEACHER) {
      throw new ForbiddenException(
        'Chỉ giáo viên phụ trách mới được tạo hoặc chỉnh sửa sự kiện của khóa học',
      );
    }

    const course = await db.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        ownerId: true,
        name: true,
        courseCode: true,
        status: true,
      },
    });

    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    if (course.ownerId !== viewer.id) {
      throw new ForbiddenException('Bạn không phải giáo viên chủ khóa học này');
    }

    if (course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(
        'Khóa học đã lưu trữ nên không thể tạo hoặc sửa sự kiện',
      );
    }

    if (options.creating && course.status === CourseStatus.CLOSED) {
      throw new BadRequestException(
        'Khóa học đã kết thúc, không thể tạo sự kiện mới.',
      );
    }

    return course;
  }

  /**
   * Kiểm tra tagCourseId khi người dùng gắn thẻ khóa học cho sự kiện PERSONAL (Jira 138)
   */
  private async validatePersonalTagCourse(
    tagCourseId: bigint,
    viewer: CalendarViewer,
  ): Promise<bigint> {
    if (viewer.role === UserRole.TEACHER || viewer.role === UserRole.ADMIN) {
      const course = await this.prisma.course.findUnique({
        where: { id: tagCourseId },
        select: { id: true, ownerId: true },
      });
      if (!course || (course.ownerId !== viewer.id && viewer.role !== UserRole.ADMIN)) {
        throw new BadRequestException(
          'Không thể gắn thẻ khóa học mà bạn không sở hữu',
        );
      }
      return course.id;
    }

    if (viewer.role === UserRole.STUDENT) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: {
          uk_enrollments_course_student: {
            courseId: tagCourseId,
            studentId: viewer.id,
          },
        },
        select: { status: true },
      });
      if (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE) {
        throw new BadRequestException(
          'Không thể gắn thẻ khóa học mà bạn không tham gia',
        );
      }
      return tagCourseId;
    }

    throw new BadRequestException('Không thể gắn thẻ khóa học này');
  }

  // ===========================================================================
  // QUYỀN SỬA / XÓA — một nguồn duy nhất cho cả cờ canEdit trả về giao diện lẫn kiểm tra khi ghi
  // ===========================================================================

  /**
   * Ai được sửa / xóa / đánh dấu hoàn thành một sự kiện:
   *  - Sự kiện hệ thống (hạn bài tập / đề kiểm tra): không ai.
   *  - PERSONAL: chỉ người tạo.
   *  - COURSE: chỉ giáo viên phụ trách khóa học (không phụ thuộc ai tạo — kể cả sự kiện cũ do người khác
   *    tạo), khi khóa học chưa lưu trữ. Học viên và quản trị viên chỉ được xem sự kiện của khóa học.
   */
  private canManage(
    ev: {
      scope: CalendarEventScope;
      createdBy: bigint | null;
      sourceType: EventSource;
      course?: { ownerId: bigint; status: CourseStatus } | null;
    },
    viewer: CalendarViewer,
  ): boolean {
    if (ev.sourceType !== EventSource.MANUAL) return false;
    const isCreator = ev.createdBy !== null && ev.createdBy === viewer.id;
    if (ev.scope === CalendarEventScope.PERSONAL) return isCreator;
    return (
      !!ev.course &&
      ev.course.status !== CourseStatus.ARCHIVED &&
      viewer.role === UserRole.TEACHER &&
      ev.course.ownerId === viewer.id
    );
  }

  /** Kiểm tra quyền trước khi ghi; thông báo lỗi rõ ràng theo từng trường hợp */
  private assertCanManage(
    ev: {
      scope: CalendarEventScope;
      createdBy: bigint | null;
      sourceType: EventSource;
      course: { ownerId: bigint; status: CourseStatus } | null;
    },
    viewer: CalendarViewer,
    action: 'chỉnh sửa' | 'xóa',
  ) {
    // Lịch cá nhân của người khác: trả 404 để không lộ sự tồn tại
    if (ev.scope === CalendarEventScope.PERSONAL && ev.createdBy !== viewer.id) {
      throw new NotFoundException('Sự kiện không tồn tại');
    }
    if (ev.sourceType !== EventSource.MANUAL) {
      throw new BadRequestException(
        `Không thể ${action} lịch hạn tự động của bài tập hoặc đề kiểm tra`,
      );
    }
    if (ev.scope === CalendarEventScope.COURSE) {
      if (viewer.role !== UserRole.TEACHER) {
        throw new ForbiddenException(
          viewer.role === UserRole.ADMIN
            ? `Quản trị viên chỉ có quyền xem, không thể ${action} sự kiện của khóa học`
            : `Học viên không thể ${action} sự kiện do giáo viên tạo trong khóa học`,
        );
      }
      if (!ev.course || ev.course.ownerId !== viewer.id) {
        throw new ForbiddenException(`Bạn không có quyền ${action} sự kiện khóa học này`);
      }
      if (ev.course.status === CourseStatus.ARCHIVED) {
        throw new ConflictException(
          `Khóa học đã lưu trữ nên không thể ${action} sự kiện`,
        );
      }
    }
  }

  // ===========================================================================
  // HOẠT ĐỘNG LIÊN QUAN (bài học / bài tập / đề kiểm tra) của sự kiện khóa học
  // ===========================================================================

  /** Xác thực hoạt động thuộc đúng khóa học; trả về bộ cột liên kết (tối đa một cột có giá trị) */
  private async resolveLinkedActivity(
    courseId: bigint,
    linkedType: LinkedActivityType | null | undefined,
    linkedId: string | null | undefined,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<{ linkedLessonId: bigint | null; linkedAssignmentId: bigint | null; linkedQuizId: bigint | null }> {
    const none = { linkedLessonId: null, linkedAssignmentId: null, linkedQuizId: null };
    if (!linkedType && !linkedId) return none;
    if (!linkedType || !linkedId) {
      throw new BadRequestException('Vui lòng chọn đầy đủ loại và hoạt động liên quan');
    }
    const id = BigInt(linkedId);
    const notInCourse = () =>
      new BadRequestException('Hoạt động liên quan không thuộc khóa học của sự kiện');
    // NC-A5: hoạt động trong thùng rác coi như không tồn tại
    if (linkedType === 'LESSON') {
      const lesson = await db.lesson.findFirst({
        where: { id, ...LIVE_IN_MODULE },
        select: { module: { select: { courseId: true } } },
      });
      if (!lesson || lesson.module.courseId !== courseId) throw notInCourse();
      return { ...none, linkedLessonId: id };
    }
    if (linkedType === 'ASSIGNMENT') {
      const a = await db.assignment.findFirst({ where: { id, ...LIVE_IN_MODULE }, select: { courseId: true } });
      if (!a || a.courseId !== courseId) throw notInCourse();
      return { ...none, linkedAssignmentId: id };
    }
    const q = await db.quiz.findFirst({ where: { id, ...LIVE_IN_MODULE }, select: { courseId: true } });
    if (!q || q.courseId !== courseId) throw notInCourse();
    return { ...none, linkedQuizId: id };
  }

  /**
   * Hoạt động liên quan để hiển thị nút "Đi tới hoạt động".
   * Học viên chỉ thấy liên kết khi hoạt động đã công bố (bài học PUBLISHED, bài tập / đề PUBLISHED hoặc CLOSED).
   */
  private formatLinkedActivity(ev: EventWithRelations, viewer: CalendarViewer) {
    const isStudent = viewer.role === UserRole.STUDENT;
    if (ev.linkedLesson) {
      if (isStudent && ev.linkedLesson.status !== LessonStatus.PUBLISHED) return null;
      return { type: 'LESSON' as const, id: ev.linkedLesson.id.toString(), title: ev.linkedLesson.title, status: ev.linkedLesson.status };
    }
    const act = ev.linkedAssignment
      ? { type: 'ASSIGNMENT' as const, ...ev.linkedAssignment }
      : ev.linkedQuiz
        ? { type: 'QUIZ' as const, ...ev.linkedQuiz }
        : null;
    if (!act) return null;
    // Hoạt động / chủ đề đã vào thùng rác → không còn đích để mở
    if (act.deletedAt || act.module?.deletedAt) return null;
    if (isStudent && act.status === ActivityStatus.DRAFT) return null;
    return { type: act.type, id: act.id.toString(), title: act.title, status: act.status };
  }

  /** Giáo viên chủ khóa học: danh sách hoạt động có thể gắn vào sự kiện (theo thứ tự chủ đề) */
  async listLinkableActivities(viewer: CalendarViewer, courseId: bigint) {
    if (viewer.role !== UserRole.TEACHER && viewer.role !== UserRole.ADMIN) {
      throw new ForbiddenException('Chỉ giáo viên mới gắn được hoạt động vào sự kiện');
    }
    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { ownerId: true } });
    if (!course || (course.ownerId !== viewer.id && viewer.role !== UserRole.ADMIN)) {
      throw new NotFoundException('Khóa học không tồn tại');
    }
    const modules = await this.prisma.module.findMany({
      // NC-A5: bỏ chủ đề / hoạt động trong thùng rác
      where: { courseId, ...ACTIVE },
      orderBy: { orderIndex: 'asc' },
      select: {
        title: true,
        lessons: {
          where: { ...ACTIVE, type: { not: LessonType.LABEL }, status: { not: LessonStatus.ARCHIVED } },
          orderBy: { orderIndex: 'asc' },
          select: { id: true, title: true, status: true, orderIndex: true },
        },
        assignments: { where: ACTIVE, orderBy: { orderIndex: 'asc' }, select: { id: true, title: true, status: true, orderIndex: true } },
        // Đề kiểm tra dùng chung dãy thứ tự với bài học / bài tập trong chủ đề
        quizzes: {
          where: ACTIVE,
          orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
          select: { id: true, title: true, status: true, orderIndex: true },
        },
      },
    });
    return modules.map((m) => ({
      moduleTitle: m.title,
      items: [
        ...[
          ...m.lessons.map((l) => ({ type: 'LESSON' as const, id: l.id.toString(), title: l.title, status: l.status, order: l.orderIndex })),
          ...m.assignments.map((a) => ({ type: 'ASSIGNMENT' as const, id: a.id.toString(), title: a.title, status: a.status, order: a.orderIndex })),
          ...m.quizzes.map((q) => ({ type: 'QUIZ' as const, id: q.id.toString(), title: q.title, status: q.status, order: q.orderIndex })),
        ].sort((x, y) => x.order - y.order),
      ].map(({ order: _order, ...rest }) => rest),
    })).filter((m) => m.items.length > 0);
  }

  private formatEventResponse(ev: EventWithRelations, viewer: CalendarViewer) {
    return {
      id: ev.id.toString(),
      title: ev.title,
      description: ev.description ?? null,
      location: ev.location ?? null,
      scope: ev.scope,
      itemType: ev.itemType,
      isCompleted: Boolean(ev.isCompleted),
      startAt: ev.startAt,
      endAt: ev.endAt,
      withoutDuration:
        new Date(ev.startAt).getTime() === new Date(ev.endAt).getTime(),
      sourceType: ev.sourceType,
      sourceId: ev.sourceId ? ev.sourceId.toString() : null,
      courseId: ev.courseId ? ev.courseId.toString() : null,
      course: ev.course
        ? {
            id: ev.course.id.toString(),
            name: ev.course.name,
            courseCode: ev.course.ownerId === viewer.id ? ev.course.courseCode : null,
          }
        : null,
      tagCourseId: ev.tagCourseId ? ev.tagCourseId.toString() : null,
      tagCourse: ev.tagCourse
        ? {
            id: ev.tagCourse.id.toString(),
            name: ev.tagCourse.name,
            courseCode: ev.tagCourse.ownerId === viewer.id ? ev.tagCourse.courseCode : null,
          }
        : null,
      createdBy: ev.createdBy ? ev.createdBy.toString() : null,
      // Cờ duy nhất để giao diện quyết định hiện nút Chỉnh sửa / Xóa / Đánh dấu xong
      canEdit: this.canManage(ev, viewer),
      linkedActivity: this.formatLinkedActivity(ev, viewer),
      createdAt: ev.createdAt,
      updatedAt: ev.updatedAt,
    };
  }

  /**
   * Tạo mới sự kiện COURSE (Jira 135) hoặc PERSONAL (Jira 138)
   */
  async createEvent(viewer: CalendarViewer, dto: CreateCalendarEventDto, transaction?: Prisma.TransactionClient) {
    const db = transaction ?? this.prisma;
    if (transaction && dto.scope !== CalendarEventScope.COURSE) throw new BadRequestException('Lộ trình chỉ tạo lịch khóa học');
    const { startAt, endAt } = this.resolveTimeRange({
      startAt: dto.startAt,
      endAt: dto.endAt,
      withoutDuration: dto.withoutDuration,
      durationMinutes: dto.durationMinutes,
    });

    let courseId: bigint | null = null;
    let tagCourseId: bigint | null = null;
    let itemType: CalendarItemType = dto.itemType ?? CalendarItemType.EVENT;
    let links = { linkedLessonId: null as bigint | null, linkedAssignmentId: null as bigint | null, linkedQuizId: null as bigint | null };

    if (dto.scope === CalendarEventScope.COURSE) {
      if (!dto.courseId) {
        throw new BadRequestException(
          'Vui lòng chọn khóa học cho sự kiện này',
        );
      }
      courseId = BigInt(dto.courseId);
      await this.assertTeacherOwnsActiveCourse(courseId, viewer, db, { creating: true });
      // Sự kiện của khóa học luôn có tagCourseId = null và itemType = EVENT
      tagCourseId = null;
      itemType = CalendarItemType.EVENT;
      links = await this.resolveLinkedActivity(courseId, dto.linkedType, dto.linkedId, db);
    } else {
      if (dto.linkedType || dto.linkedId) {
        throw new BadRequestException('Chỉ sự kiện khóa học mới gắn được hoạt động liên quan');
      }
      // Jira 138: Event PERSONAL bắt buộc có courseId = null
      courseId = null;
      if (dto.tagCourseId) {
        tagCourseId = await this.validatePersonalTagCourse(
          BigInt(dto.tagCourseId),
          viewer,
        );
      }
    }

    const persist = async (client: Prisma.TransactionClient) => {
      const created = await client.calendarEvent.create({
        data: {
          title: dto.title.trim(),
          description: dto.description ?? null,
          location: dto.location ?? null,
          scope: dto.scope,
          itemType,
          isCompleted: false,
          courseId,
          tagCourseId,
          createdBy: viewer.id,
          startAt,
          endAt,
          sourceType: EventSource.MANUAL,
          sourceId: null,
          ...links,
        },
        include: EVENT_INCLUDE,
      });
      // Sự kiện của khóa học → báo cho học viên; sự kiện cá nhân thì không. Gọi từ lộ trình (có `transaction`) thì không báo.
      // CS-37: sự kiện đã kết thúc (ghi bù vào lịch) không báo "Sự kiện mới" — học viên không còn gì để tham gia.
      // NC-A3 (outbox): việc phát thông báo ghi trong CÙNG giao dịch tạo sự kiện.
      if (!transaction && created.scope === CalendarEventScope.COURSE && created.courseId !== null && !this.hasEnded(created)) {
        await this.notifications?.notifyCourseStudents(created.courseId, NotificationMessages.courseEventCreated(created), client);
      }
      return created;
    };
    // Chỉ mở giao dịch riêng khi có thông báo cần ghi cùng (sự kiện khóa học); lộ trình đã truyền giao dịch của nó
    const needsOwnTx = !transaction && Boolean(this.notifications) && dto.scope === CalendarEventScope.COURSE;
    const created = needsOwnTx ? await this.prisma.$transaction((tx) => persist(tx)) : await persist(db);

    if (!transaction) await this.refreshDashboard(viewer.id);
    return this.formatEventResponse(created, viewer);
  }

  /**
   * Xem một sự kiện (mở từ thông báo "Sự kiện mới"): người tạo với lịch cá nhân;
   * giáo viên phụ trách / quản trị viên hoặc học viên đang học với sự kiện khóa học.
   * Không có quyền → 404 để không lộ sự tồn tại.
   */
  async getEvent(viewer: CalendarViewer, eventId: bigint) {
    const ev = await this.prisma.calendarEvent.findUnique({
      where: { id: eventId },
      include: EVENT_INCLUDE,
    });
    if (!ev) throw new NotFoundException('Sự kiện không tồn tại');

    let canView = false;
    if (ev.scope === CalendarEventScope.PERSONAL) {
      canView = ev.createdBy === viewer.id;
    } else if (ev.courseId !== null) {
      if (viewer.role === UserRole.ADMIN) canView = true;
      else if (viewer.role === UserRole.TEACHER) canView = ev.course?.ownerId === viewer.id;
      else if (ev.course?.status !== CourseStatus.ARCHIVED) {
        // Khớp với lịch của học viên: khóa đã lưu trữ không hiện sự kiện
        const enrollment = await this.prisma.enrollment.findUnique({
          where: { uk_enrollments_course_student: { courseId: ev.courseId, studentId: viewer.id } },
          select: { status: true },
        });
        canView = enrollment?.status === EnrollmentStatus.ACTIVE;
      }
    }
    if (!canView) throw new NotFoundException('Sự kiện không tồn tại');
    return this.formatEventResponse(ev, viewer);
  }

  /**
   * Lấy danh sách sự kiện hiển thị cho người dùng hiện tại (AC-023, AC-024, BR-EDU-150 & Jira 138)
   */
  async listEvents(viewer: CalendarViewer, rawQuery: QueryCalendarEventsDto) {
    // Không gửi khoảng ngày → không trả toàn bộ lịch sử: mặc định từ 6 tháng trước tới 12 tháng sau
    const query: QueryCalendarEventsDto =
      rawQuery.from || rawQuery.to
        ? rawQuery
        : {
            ...rawQuery,
            from: new Date(Date.now() - DEFAULT_RANGE_PAST_MS).toISOString(),
            to: new Date(Date.now() + DEFAULT_RANGE_FUTURE_MS).toISOString(),
          };
    let accessibleCourseIds: bigint[] = [];

    if (viewer.role === UserRole.TEACHER) {
      const ownedCourses = await this.prisma.course.findMany({
        // Khóa đã lưu trữ không còn hoạt động → ẩn hạn nộp và sự kiện khóa học khỏi lịch
        where: { ownerId: viewer.id, status: { not: CourseStatus.ARCHIVED } },
        select: { id: true },
      });
      accessibleCourseIds = ownedCourses.map((c) => c.id);
    } else if (viewer.role === UserRole.STUDENT) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { studentId: viewer.id, status: EnrollmentStatus.ACTIVE, course: { status: { not: CourseStatus.ARCHIVED } } },
        select: { courseId: true },
      });
      accessibleCourseIds = enrollments.map((e) => e.courseId);
    }

    const visibilityOr: Prisma.CalendarEventWhereInput[] = [
      {
        scope: CalendarEventScope.PERSONAL,
        createdBy: viewer.id,
      },
    ];

    if (accessibleCourseIds.length > 0) {
      visibilityOr.push({
        scope: CalendarEventScope.COURSE,
        courseId: { in: accessibleCourseIds },
      });
    }

    const andFilters: Prisma.CalendarEventWhereInput[] = [{ OR: visibilityOr }];

    if (query.scope) {
      andFilters.push({ scope: query.scope });
    }
    if (query.itemType) {
      andFilters.push({ itemType: query.itemType });
    }
    if (query.courseId) {
      const filterCourseId = BigInt(query.courseId);
      andFilters.push({
        OR: [{ courseId: filterCourseId }, { tagCourseId: filterCourseId }],
      });
    }
    if (query.from) {
      andFilters.push({ endAt: { gte: new Date(query.from) } });
    }
    if (query.to) {
      andFilters.push({ startAt: { lte: new Date(query.to) } });
    }

    const events = await this.prisma.calendarEvent.findMany({
      where: { AND: andFilters },
      include: EVENT_INCLUDE,
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      // Lấy dư một bản để biết có vượt trần không
      take: MAX_EVENTS_PER_QUERY + 1,
    });
    // CS-37: không cắt im lặng (lịch thiếu sự kiện mà người xem không biết) → báo rõ để thu hẹp khoảng ngày
    if (events.length > MAX_EVENTS_PER_QUERY) {
      throw new BadRequestException(
        `Khoảng thời gian đã chọn có hơn ${MAX_EVENTS_PER_QUERY.toLocaleString('vi-VN')} sự kiện. ` +
          'Vui lòng thu hẹp khoảng ngày hoặc lọc theo khóa học.',
      );
    }

    const manual = events.map((ev) => this.formatEventResponse(ev, viewer));
    const deadlines = await this.listDeadlineEvents(viewer, accessibleCourseIds, query);

    // Gộp sự kiện thủ công + hạn bài tập / đề kiểm tra, sắp theo thời gian
    return [...manual, ...deadlines].sort((a, b) => {
      const diff = new Date(a.startAt).getTime() - new Date(b.startAt).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
  }

  /**
   * Hạn nộp bài tập / hạn làm đề kiểm tra (FR-EDU-108, 109) — tự gộp từ dueAt lúc đọc, không sinh bản ghi CalendarEvent.
   * Chỉ hoạt động PUBLISHED / CLOSED của khóa học người dùng có quyền thấy (giáo viên phụ trách, học viên ACTIVE).
   * Mã sự kiện dạng "assignment-<id>" / "quiz-<id>" nên không thể sửa / xóa qua API sự kiện (parseEventId từ chối).
   */
  private async listDeadlineEvents(
    viewer: CalendarViewer,
    accessibleCourseIds: bigint[],
    query: QueryCalendarEventsDto,
  ) {
    if (accessibleCourseIds.length === 0) return [];
    if (query.scope && query.scope !== CalendarEventScope.COURSE) return [];
    if (query.itemType && query.itemType !== CalendarItemType.EVENT) return [];

    let courseIds = accessibleCourseIds;
    if (query.courseId) {
      const wanted = BigInt(query.courseId);
      courseIds = accessibleCourseIds.filter((id) => id === wanted);
      if (courseIds.length === 0) return [];
    }

    // Hoạt động hiện trên lịch ở cả ngày mở (Bắt đầu) lẫn hạn chót (Kết thúc) → lấy khi một trong hai mốc nằm trong khoảng
    const isStudent = viewer.role === UserRole.STUDENT;
    const inRange: { gte?: Date; lte?: Date } = {};
    if (query.from) inRange.gte = new Date(query.from);
    if (query.to) inRange.lte = new Date(query.to);
    const where = {
      courseId: { in: courseIds },
      status: { in: [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED] },
      // NC-A5: bỏ hoạt động / chủ đề trong thùng rác; học viên còn bỏ mục bị ẩn khỏi khóa học
      ...(isStudent
        ? { ...LISTED_ACTIVITY, ...ACTIVE, module: { ...LISTED_ACTIVITY.module, ...ACTIVE } }
        : LIVE_IN_MODULE),
      ...(query.from || query.to ? { OR: [deadlineInRange(inRange, isStudent ? viewer.id : undefined), { openAt: inRange }] } : {}),
    };
    const courseSelect = { select: { id: true, name: true, courseCode: true } };

    const [assignments, quizzes] = await Promise.all([
      this.prisma.assignment.findMany({
        where,
        select: {
          id: true,
          title: true,
          description: true,
          maxScore: true,
          openAt: true,
          dueAt: true,
          allowLateSubmission: true,
          overrides: isStudent && { where: { studentId: viewer.id }, select: { dueAt: true } },
          courseId: true,
          status: true,
          course: courseSelect,
        },
      }),
      this.prisma.quiz.findMany({
        where,
        select: {
          id: true,
          title: true,
          instructions: true,
          openAt: true,
          dueAt: true,
          durationMinutes: true,
          maxAttempts: true,
          overrides: isStudent && { where: { studentId: viewer.id }, select: { dueAt: true, extraMinutes: true, extraAttempts: true } },
          courseId: true,
          status: true,
          course: courseSelect,
          gradeItem: { select: { maxScore: true } },
        },
      }),
    ]);

    // Tình trạng của người xem: học viên → bài nộp / số lượt của mình; giáo viên → số bài đã nộp / số học viên đã làm
    const assignmentIds = assignments.map((a) => a.id);
    const quizIds = quizzes.map((q) => q.id);
    const [mySubmissions, myAttempts, myAssignmentGrades, classStats] = await Promise.all([
      isStudent && assignmentIds.length
        ? this.prisma.submission.findMany({
            where: { studentId: viewer.id, assignmentId: { in: assignmentIds } },
            select: { assignmentId: true, status: true, isLate: true, submittedAt: true },
          })
        : Promise.resolve([]),
      isStudent && quizIds.length
        ? this.prisma.quizAttempt.findMany({
            where: { studentId: viewer.id, quizId: { in: quizIds } },
            select: { quizId: true, status: true },
          })
        : Promise.resolve([]),
      // Điểm nhập thẳng trong sổ điểm (nộp giấy, làm bù) dù chưa có bài nộp online → coi như đã chấm
      isStudent && assignmentIds.length
        ? this.prisma.grade.findMany({
            where: { studentId: viewer.id, gradeItem: { assignmentId: { in: assignmentIds } } },
            select: { gradeItem: { select: { assignmentId: true } } },
          })
        : Promise.resolve([]),
      isStudent ? Promise.resolve(null) : this.classProgressStats(courseIds, assignments, quizzes),
    ]);
    const submissionByAssignment = new Map(mySubmissions.map((s) => [s.assignmentId.toString(), s]));
    const gradedAssignmentIds = new Set(myAssignmentGrades.map((g) => g.gradeItem.assignmentId?.toString()));
    const enrolledByCourse = classStats?.enrolledByCourse ?? new Map<string, number>();
    const submittedByAssignment = classStats?.submittedByAssignment ?? new Map<string, number>();
    const attemptStudentsByQuiz = classStats?.attemptStudentsByQuiz ?? new Map<string, number>();

    const base = (
      kind: 'assignment' | 'quiz',
      a: { id: bigint; title: string; dueAt: Date; courseId: bigint; status: ActivityStatus; course: { id: bigint; name: string; courseCode: string } },
    ) => ({
      id: `${kind}-${a.id.toString()}`,
      title: kind === 'assignment' ? `Hạn nộp: ${a.title}` : `Hạn làm bài: ${a.title}`,
      description: null as string | null,
      location: null as string | null,
      scope: CalendarEventScope.COURSE,
      itemType: CalendarItemType.EVENT,
      isCompleted: false,
      startAt: a.dueAt,
      endAt: a.dueAt,
      withoutDuration: true,
      sourceType: kind === 'assignment' ? EventSource.ASSIGNMENT_DEADLINE : EventSource.QUIZ_DEADLINE,
      sourceId: a.id.toString(),
      sourceStatus: a.status,
      courseId: a.courseId.toString(),
      course: { id: a.course.id.toString(), name: a.course.name, courseCode: isStudent ? null : a.course.courseCode },
      tagCourseId: null as string | null,
      tagCourse: null,
      createdBy: null as string | null,
      canEdit: false,
      createdAt: a.dueAt,
      updatedAt: a.dueAt,
    });

    const assignmentEvents = assignments.map((a) => {
      const dueAt = a.overrides?.[0]?.dueAt ?? a.dueAt;
      const mine = submissionByAssignment.get(a.id.toString());
      return {
        ...base('assignment', { ...a, dueAt }),
        // Tổng quan hoạt động cho popup chi tiết (mô tả đã được làm sạch HTML khi lưu)
        activity: {
          title: a.title,
          descriptionHtml: isStudent && a.openAt > new Date() ? null : a.description,
          openAt: a.openAt,
          dueAt,
          maxScore: a.maxScore.toFixed(2),
          allowLateSubmission: a.allowLateSubmission,
          durationMinutes: null as number | null,
          maxAttempts: null as number | null,
          my: isStudent
            ? {
                state: mine ? mine.status : gradedAssignmentIds.has(a.id.toString()) ? 'GRADED' : 'NOT_SUBMITTED',
                isLate: mine?.isLate ?? false,
                submittedAt: mine?.submittedAt ?? null,
                attemptsUsed: null as number | null,
                inProgress: false,
              }
            : null,
          stats: isStudent
            ? null
            : { done: submittedByAssignment.get(a.id.toString()) ?? 0, total: enrolledByCourse.get(a.courseId.toString()) ?? 0 },
        },
      };
    });

    const quizEvents = quizzes.map((q) => {
      const override = q.overrides?.[0];
      const dueAt = override?.dueAt ?? q.dueAt;
      const mine = myAttempts.filter((t) => t.quizId === q.id);
      return {
        ...base('quiz', { ...q, dueAt }),
        activity: {
          title: q.title,
          // Hướng dẫn đề tạo trước bản sửa XSS có thể còn HTML thô → làm sạch trước khi trả về
          descriptionHtml: q.instructions ? sanitizeRichHtml(q.instructions) : q.instructions,
          openAt: q.openAt,
          dueAt,
          maxScore: q.gradeItem ? q.gradeItem.maxScore.toFixed(2) : null,
          allowLateSubmission: false,
          durationMinutes: q.durationMinutes === null ? null : q.durationMinutes + (override?.extraMinutes ?? 0),
          maxAttempts: q.maxAttempts + (override?.extraAttempts ?? 0),
          my: isStudent
            ? {
                state: mine.some((t) => t.status !== AttemptStatus.IN_PROGRESS) ? 'ATTEMPTED' : 'NOT_ATTEMPTED',
                isLate: false,
                submittedAt: null,
                attemptsUsed: mine.length,
                inProgress: mine.some((t) => t.status === AttemptStatus.IN_PROGRESS),
              }
            : null,
          stats: isStudent
            ? null
            : { done: attemptStudentsByQuiz.get(q.id.toString()) ?? 0, total: enrolledByCourse.get(q.courseId.toString()) ?? 0 },
        },
      };
    });

    return [...assignmentEvents, ...quizEvents];
  }

  /**
   * Thống kê lớp cho giáo viên (NC-A2): sĩ số, số bài đã nộp, số học viên đã làm đề — đếm bằng truy vấn tổng hợp
   * thay vì tải mọi bài nộp / lượt làm / ghi danh về rồi đếm (10 khóa × 300 học viên từng kéo hàng chục nghìn dòng).
   * Kết quả giữ nguyên quy tắc cũ: chỉ tính học viên ĐANG tham gia khóa học của hoạt động (người đã rời lớp không
   * làm "đã nộp" vượt sĩ số); bài nộp duy nhất theo (bài tập, học viên); đề tính số học viên khác nhau có lượt đã nộp.
   */
  private async classProgressStats(
    courseIds: bigint[],
    assignments: { id: bigint; courseId: bigint }[],
    quizzes: { id: bigint; courseId: bigint }[],
  ) {
    // Ghép bài tập theo khóa học → mỗi nhánh OR ràng buộc học viên đang học ĐÚNG khóa của bài tập đó
    const assignmentIdsByCourse = new Map<string, { courseId: bigint; ids: bigint[] }>();
    for (const a of assignments) {
      const entry = assignmentIdsByCourse.get(a.courseId.toString()) ?? { courseId: a.courseId, ids: [] };
      entry.ids.push(a.id);
      assignmentIdsByCourse.set(a.courseId.toString(), entry);
    }
    const quizIds = quizzes.map((q) => q.id);

    const [enrolled, submitted, attempted] = await Promise.all([
      courseIds.length
        ? this.prisma.enrollment.groupBy({
            by: ['courseId'],
            where: { courseId: { in: courseIds }, status: EnrollmentStatus.ACTIVE },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      assignmentIdsByCourse.size
        ? this.prisma.submission.groupBy({
            by: ['assignmentId'],
            where: {
              OR: [...assignmentIdsByCourse.values()].map(({ courseId, ids }) => ({
                assignmentId: { in: ids },
                student: { enrollments: { some: { courseId, status: EnrollmentStatus.ACTIVE } } },
              })),
            },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      // COUNT(DISTINCT học viên) không diễn đạt được bằng groupBy của Prisma → truy vấn có tham số
      quizIds.length
        ? this.prisma.$queryRaw<{ quizId: bigint; count: number }[]>`
            SELECT qa.quiz_id AS "quizId", COUNT(DISTINCT qa.student_id)::int AS "count"
            FROM quiz_attempts qa
            JOIN quizzes q ON q.id = qa.quiz_id
            JOIN enrollments e ON e.course_id = q.course_id AND e.student_id = qa.student_id
            WHERE qa.quiz_id IN (${Prisma.join(quizIds)})
              AND qa.status::text <> ${AttemptStatus.IN_PROGRESS}
              AND e.status::text = ${EnrollmentStatus.ACTIVE}
            GROUP BY qa.quiz_id`
        : Promise.resolve([]),
    ]);

    return {
      enrolledByCourse: new Map(enrolled.map((g) => [g.courseId.toString(), g._count._all])),
      submittedByAssignment: new Map(submitted.map((g) => [g.assignmentId.toString(), g._count._all])),
      attemptStudentsByQuiz: new Map(attempted.map((r) => [r.quizId.toString(), Number(r.count)])),
    };
  }

  /**
   * Cập nhật sự kiện / việc cần làm (FR-EDU-111 & Jira 138)
   */
  async updateEvent(
    viewer: CalendarViewer,
    eventId: bigint,
    dto: UpdateCalendarEventDto,
  ) {
    const existing = await this.prisma.calendarEvent.findUnique({
      where: { id: eventId },
      include: {
        course: {
          select: {
            id: true,
            ownerId: true,
            name: true,
            courseCode: true,
            status: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Sự kiện không tồn tại');
    }

    // Một nguồn kiểm tra quyền duy nhất (học viên không bao giờ sửa được sự kiện khóa học)
    this.assertCanManage(existing, viewer, 'chỉnh sửa');

    const targetScope = dto.scope ?? existing.scope;
    let nextCourseId: bigint | null = existing.courseId;
    let nextTagCourseId: bigint | null = existing.tagCourseId;
    let nextItemType: CalendarItemType = dto.itemType ?? existing.itemType;
    let links = {
      linkedLessonId: existing.linkedLessonId,
      linkedAssignmentId: existing.linkedAssignmentId,
      linkedQuizId: existing.linkedQuizId,
    };

    if (targetScope === CalendarEventScope.COURSE) {
      const targetCourseIdStr =
        dto.courseId ?? (existing.courseId ? existing.courseId.toString() : null);
      if (!targetCourseIdStr) {
        throw new BadRequestException(
          'Vui lòng chọn khóa học cho sự kiện này',
        );
      }
      nextCourseId = BigInt(targetCourseIdStr);
      const isNewCourseTarget =
        existing.scope !== CalendarEventScope.COURSE || existing.courseId !== nextCourseId;
      await this.assertTeacherOwnsActiveCourse(nextCourseId, viewer, this.prisma, {
        creating: isNewCourseTarget,
      });
      nextTagCourseId = null;
      nextItemType = CalendarItemType.EVENT;
      if (dto.linkedType !== undefined || dto.linkedId !== undefined) {
        // Gửi null → bỏ liên kết; gửi giá trị → kiểm tra thuộc khóa học
        links = await this.resolveLinkedActivity(nextCourseId, dto.linkedType, dto.linkedId);
      } else if (nextCourseId !== existing.courseId) {
        // Đổi khóa học mà không chọn lại hoạt động → bỏ liên kết cũ (thuộc khóa khác)
        links = { linkedLessonId: null, linkedAssignmentId: null, linkedQuizId: null };
      }
    } else {
      if (dto.linkedType || dto.linkedId) {
        throw new BadRequestException('Chỉ sự kiện khóa học mới gắn được hoạt động liên quan');
      }
      links = { linkedLessonId: null, linkedAssignmentId: null, linkedQuizId: null };
      nextCourseId = null;
      if (dto.tagCourseId === null) {
        nextTagCourseId = null;
      } else if (dto.tagCourseId !== undefined) {
        nextTagCourseId = await this.validatePersonalTagCourse(
          BigInt(dto.tagCourseId),
          viewer,
        );
      }
    }

    let startAt = existing.startAt;
    let endAt = existing.endAt;

    if (
      dto.startAt !== undefined ||
      dto.endAt !== undefined ||
      dto.withoutDuration !== undefined ||
      dto.durationMinutes !== undefined
    ) {
      const resolved = this.resolveTimeRange({
        startAt: dto.startAt ?? existing.startAt.toISOString(),
        endAt:
          dto.endAt !== undefined
            ? dto.endAt
            : dto.withoutDuration || dto.durationMinutes
              ? undefined
              : existing.endAt.toISOString(),
        withoutDuration: dto.withoutDuration,
        durationMinutes: dto.durationMinutes,
      });
      startAt = resolved.startAt;
      endAt = resolved.endAt;
    }

    const updated = await this.prisma.calendarEvent.update({
      where: { id: eventId },
      data: {
        title: dto.title !== undefined ? dto.title.trim() : undefined,
        description: dto.description !== undefined ? dto.description : undefined,
        location: dto.location !== undefined ? dto.location : undefined,
        scope: targetScope,
        itemType: nextItemType,
        courseId: nextCourseId,
        tagCourseId: nextTagCourseId,
        startAt,
        endAt,
        // Chỉ việc cần làm mới có "đã xong": đổi sang sự kiện (hoặc sự kiện khóa học) → bỏ cờ, tránh bị gạch ngang mãi
        isCompleted:
          targetScope === CalendarEventScope.COURSE || nextItemType !== CalendarItemType.TASK
            ? false
            : dto.isCompleted !== undefined
              ? dto.isCompleted
              : undefined,
        ...links,
      },
      include: EVENT_INCLUDE,
    });

    await this.syncEventNotifications(existing, updated);
    await this.refreshDashboard(viewer.id);
    return this.formatEventResponse(updated, viewer);
  }

  /** Sự kiện đã kết thúc (không có thời lượng thì tính theo giờ bắt đầu) */
  private hasEnded(ev: { endAt: Date }, now = Date.now()): boolean {
    return ev.endAt.getTime() < now;
  }

  /**
   * Đồng bộ thông báo sau khi sửa sự kiện (CS-31):
   * - cùng khóa, đổi giờ / địa điểm của sự kiện chưa kết thúc → thông báo MỚI "Sự kiện đã thay đổi"
   *   (ACTIVITY_UPDATED), đồng thời thông báo "Sự kiện mới" cũ hiển thị thông tin mới;
   * - cùng khóa, chỉ đổi tiêu đề / mô tả → chỉ sửa ngầm nội dung thông báo đã gửi;
   * - rời khóa học cũ (sang khóa khác hoặc thành lịch cá nhân) → thu hồi thông báo cũ; nếu sự kiện chưa diễn ra
   *   thì học viên khóa cũ nhận thông báo "đã hủy" (với họ, buổi đó không còn nữa);
   * - trở thành sự kiện của một khóa học → báo "Sự kiện mới" cho học viên khóa đó (trừ khi đã kết thúc).
   */
  private async syncEventNotifications(
    before: { scope: CalendarEventScope; courseId: bigint | null; title: string; startAt: Date; endAt: Date; location: string | null },
    after: { id: bigint; scope: CalendarEventScope; courseId: bigint | null; title: string; startAt: Date; endAt: Date; location: string | null },
  ) {
    if (!this.notifications) return;
    const wasCourse = before.scope === CalendarEventScope.COURSE && before.courseId !== null;
    const isCourse = after.scope === CalendarEventScope.COURSE && after.courseId !== null;
    const sameCourse = wasCourse && isCourse && before.courseId === after.courseId;
    if (sameCourse) {
      const m = NotificationMessages.courseEventCreated(after);
      await this.notifications.updateContent(m.eventKey, { title: m.title, message: m.message });
      const scheduleChanged =
        before.startAt.getTime() !== after.startAt.getTime() ||
        before.endAt.getTime() !== after.endAt.getTime() ||
        (before.location ?? '') !== (after.location ?? '');
      // Dời một buổi đã qua sang thời điểm cũng đã qua thì không còn gì để nhắc
      if (scheduleChanged && !(this.hasEnded(before) && this.hasEnded(after))) {
        await this.notifications.notifyScheduleChanged({
          courseId: after.courseId!,
          ...NotificationMessages.courseEventChanged(before, after),
        });
      }
      return;
    }
    if (wasCourse) {
      await this.notifications.retract({ targetType: 'CALENDAR_EVENT', targetId: after.id, courseId: before.courseId! });
      if (!this.hasEnded(before)) {
        await this.notifications.notifyCourseStudents(
          before.courseId!,
          NotificationMessages.courseEventCancelled({ ...before, id: after.id }),
        );
      }
    }
    if (isCourse && !this.hasEnded(after)) {
      await this.notifications.notifyCourseStudents(after.courseId!, NotificationMessages.courseEventCreated(after));
    }
  }

  /**
   * Hủy (xóa) sự kiện / việc cần làm (FR-EDU-111 & Jira 138)
   */
  async deleteEvent(viewer: CalendarViewer, eventId: bigint) {
    const existing = await this.prisma.calendarEvent.findUnique({
      where: { id: eventId },
      include: {
        course: {
          select: { id: true, ownerId: true, status: true },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Sự kiện không tồn tại');
    }

    this.assertCanManage(existing, viewer, 'xóa');

    await this.prisma.calendarEvent.delete({ where: { id: eventId } });
    const isCourseEvent = existing.scope === CalendarEventScope.COURSE && existing.courseId !== null;
    if (isCourseEvent) {
      // CS-47: xóa nội dung khóa học phải để lại dấu vết
      await this.audit?.record({
        actorId: viewer.id,
        action: AuditAction.CALENDAR_EVENT_DELETED,
        entityType: 'CalendarEvent',
        entityId: existing.id,
        before: {
          courseId: existing.courseId!.toString(),
          title: existing.title,
          startAt: existing.startAt.toISOString(),
          endAt: existing.endAt.toISOString(),
          location: existing.location,
        },
      });
    }
    if (this.notifications && isCourseEvent) {
      // Thông báo cũ trỏ tới sự kiện đã xóa → thu hồi (không để học viên mở ra trang lỗi)
      await this.notifications.retract({
        targetType: 'CALENDAR_EVENT',
        targetId: existing.id,
        courseId: existing.courseId!,
      });
      // CS-31: hủy buổi chưa diễn ra (vd. buổi học bù ngày mai) → học viên phải được báo "đã hủy",
      // không chỉ lặng lẽ mất thông báo cũ. Sự kiện đã qua thì chỉ thu hồi.
      if (!this.hasEnded(existing)) {
        await this.notifications.notifyCourseStudents(existing.courseId!, NotificationMessages.courseEventCancelled(existing));
      }
    }
    await this.refreshDashboard(viewer.id);
    return { id: eventId.toString(), deleted: true };
  }
}
