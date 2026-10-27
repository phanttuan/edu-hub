import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import {
  CalendarEventScope,
  CalendarItemType,
  CourseStatus,
  EnrollmentStatus,
  EventSource,
  UserRole,
} from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { CreateCalendarEventDto } from './dto/create-calendar-event.dto.js';
import type { UpdateCalendarEventDto } from './dto/update-calendar-event.dto.js';
import type { QueryCalendarEventsDto } from './dto/query-calendar-events.dto.js';

export interface CalendarViewer {
  id: bigint;
  role: UserRole;
}

@Injectable()
export class CalendarService {
  constructor(private readonly prisma: PrismaService) {}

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
      throw new BadRequestException('Thời gian bắt đầu (startAt) không hợp lệ');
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
        throw new BadRequestException('Thời gian kết thúc (endAt) không hợp lệ');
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
  ) {
    if (viewer.role !== UserRole.TEACHER) {
      throw new ForbiddenException(
        'Chỉ giáo viên mới được tạo hoặc chỉnh sửa sự kiện của khóa học',
      );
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

    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    if (course.ownerId !== viewer.id) {
      throw new ForbiddenException('Bạn không phải giáo viên chủ khóa học này');
    }

    if (course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(
        'Khóa học đã lưu trữ (chỉ đọc), không thể tạo hoặc chỉnh sửa sự kiện',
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
    if (viewer.role === UserRole.TEACHER) {
      const course = await this.prisma.course.findUnique({
        where: { id: tagCourseId },
        select: { id: true, ownerId: true },
      });
      if (!course || course.ownerId !== viewer.id) {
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

  private formatEventResponse(ev: any, viewerId: bigint) {
    const isCreator =
      ev.createdBy !== null &&
      ev.createdBy !== undefined &&
      BigInt(ev.createdBy) === viewerId;
    const isManual = ev.sourceType === EventSource.MANUAL;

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
            courseCode: ev.course.courseCode,
          }
        : null,
      tagCourseId: ev.tagCourseId ? ev.tagCourseId.toString() : null,
      tagCourse: ev.tagCourse
        ? {
            id: ev.tagCourse.id.toString(),
            name: ev.tagCourse.name,
            courseCode: ev.tagCourse.courseCode,
          }
        : null,
      createdBy: ev.createdBy ? ev.createdBy.toString() : null,
      canEdit: isManual && isCreator,
      createdAt: ev.createdAt,
      updatedAt: ev.updatedAt,
    };
  }

  /**
   * Tạo mới sự kiện COURSE (Jira 135) hoặc PERSONAL (Jira 138)
   */
  async createEvent(viewer: CalendarViewer, dto: CreateCalendarEventDto) {
    const { startAt, endAt } = this.resolveTimeRange({
      startAt: dto.startAt,
      endAt: dto.endAt,
      withoutDuration: dto.withoutDuration,
      durationMinutes: dto.durationMinutes,
    });

    let courseId: bigint | null = null;
    let tagCourseId: bigint | null = null;
    let itemType: CalendarItemType = dto.itemType ?? CalendarItemType.EVENT;

    if (dto.scope === CalendarEventScope.COURSE) {
      if (!dto.courseId) {
        throw new BadRequestException(
          'Vui lòng chọn khóa học (courseId) cho sự kiện khóa học',
        );
      }
      courseId = BigInt(dto.courseId);
      await this.assertTeacherOwnsActiveCourse(courseId, viewer);
      // Sự kiện của khóa học luôn có tagCourseId = null và itemType = EVENT
      tagCourseId = null;
      itemType = CalendarItemType.EVENT;
    } else {
      // Jira 138: Event PERSONAL bắt buộc có courseId = null
      courseId = null;
      if (dto.tagCourseId) {
        tagCourseId = await this.validatePersonalTagCourse(
          BigInt(dto.tagCourseId),
          viewer,
        );
      }
    }

    const created = await this.prisma.calendarEvent.create({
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
      },
      include: {
        course: { select: { id: true, name: true, courseCode: true } },
        tagCourse: { select: { id: true, name: true, courseCode: true } },
      },
    });

    return this.formatEventResponse(created, viewer.id);
  }

  /**
   * Lấy danh sách sự kiện hiển thị cho người dùng hiện tại (AC-023, AC-024, BR-EDU-150 & Jira 138)
   */
  async listEvents(viewer: CalendarViewer, query: QueryCalendarEventsDto) {
    let accessibleCourseIds: bigint[] = [];

    if (viewer.role === UserRole.TEACHER) {
      const ownedCourses = await this.prisma.course.findMany({
        where: { ownerId: viewer.id },
        select: { id: true },
      });
      accessibleCourseIds = ownedCourses.map((c) => c.id);
    } else if (viewer.role === UserRole.STUDENT) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { studentId: viewer.id, status: EnrollmentStatus.ACTIVE },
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
      include: {
        course: { select: { id: true, name: true, courseCode: true } },
        tagCourse: { select: { id: true, name: true, courseCode: true } },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });

    return events.map((ev) => this.formatEventResponse(ev, viewer.id));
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

    // Bảo mật: Lịch cá nhân của người khác trả về 404 Not Found
    if (existing.scope === CalendarEventScope.PERSONAL) {
      if (existing.createdBy !== viewer.id) {
        throw new NotFoundException('Sự kiện không tồn tại');
      }
    } else {
      // Sự kiện COURSE: chỉ giáo viên chủ khóa học đồng thời là người tạo được sửa
      if (
        viewer.role !== UserRole.TEACHER ||
        !existing.course ||
        existing.course.ownerId !== viewer.id ||
        existing.createdBy !== viewer.id
      ) {
        throw new ForbiddenException(
          'Bạn không có quyền chỉnh sửa sự kiện khóa học này',
        );
      }
      if (existing.course.status === CourseStatus.ARCHIVED) {
        throw new ConflictException(
          'Khóa học đã lưu trữ (chỉ đọc), không thể chỉnh sửa sự kiện',
        );
      }
    }

    if (existing.sourceType !== EventSource.MANUAL) {
      throw new BadRequestException(
        'Không thể chỉnh sửa trực tiếp sự kiện tự động của hệ thống (hạn bài tập/đề kiểm tra)',
      );
    }

    const targetScope = dto.scope ?? existing.scope;
    let nextCourseId: bigint | null = existing.courseId;
    let nextTagCourseId: bigint | null = existing.tagCourseId;
    let nextItemType: CalendarItemType = dto.itemType ?? existing.itemType;

    if (targetScope === CalendarEventScope.COURSE) {
      const targetCourseIdStr =
        dto.courseId ?? (existing.courseId ? existing.courseId.toString() : null);
      if (!targetCourseIdStr) {
        throw new BadRequestException(
          'Vui lòng chọn khóa học (courseId) cho sự kiện khóa học',
        );
      }
      nextCourseId = BigInt(targetCourseIdStr);
      await this.assertTeacherOwnsActiveCourse(nextCourseId, viewer);
      nextTagCourseId = null;
      nextItemType = CalendarItemType.EVENT;
    } else {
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
        isCompleted:
          targetScope === CalendarEventScope.COURSE
            ? false
            : dto.isCompleted !== undefined
              ? dto.isCompleted
              : undefined,
      },
      include: {
        course: { select: { id: true, name: true, courseCode: true } },
        tagCourse: { select: { id: true, name: true, courseCode: true } },
      },
    });

    return this.formatEventResponse(updated, viewer.id);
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

    if (existing.scope === CalendarEventScope.PERSONAL) {
      if (existing.createdBy !== viewer.id) {
        throw new NotFoundException('Sự kiện không tồn tại');
      }
    } else {
      if (
        viewer.role !== UserRole.TEACHER ||
        !existing.course ||
        existing.course.ownerId !== viewer.id ||
        existing.createdBy !== viewer.id
      ) {
        throw new ForbiddenException(
          'Bạn không có quyền hủy sự kiện khóa học này',
        );
      }
      if (existing.course.status === CourseStatus.ARCHIVED) {
        throw new ConflictException(
          'Khóa học đã lưu trữ (chỉ đọc), không thể hủy sự kiện',
        );
      }
    }

    if (existing.sourceType !== EventSource.MANUAL) {
      throw new BadRequestException(
        'Không thể xóa trực tiếp sự kiện tự động của hệ thống (hạn bài tập/đề kiểm tra)',
      );
    }

    await this.prisma.calendarEvent.delete({ where: { id: eventId } });
    return { id: eventId.toString(), deleted: true };
  }
}
