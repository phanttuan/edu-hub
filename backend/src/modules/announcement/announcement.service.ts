import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service.js';
import {
  AnnouncementStatus,
  CourseStatus,
  EnrollmentStatus,
  NotificationType,
  UserRole,
} from '../../generated/prisma/enums.js';
import {
  htmlToPlainText,
  sanitizeRichHtml,
} from '../learning-content/utils/html-sanitizer.js';
import { CreateAnnouncementDto } from './dto/create-announcement.dto.js';
import { UpdateAnnouncementDto } from './dto/update-announcement.dto.js';
import {
  ANNOUNCEMENT_NOTIFICATION_SERVICE,
  type AnnouncementNotificationService,
} from './announcement-notification.js';

export interface AnnouncementViewer {
  id: bigint;
  role: UserRole;
}

const includeAuthor = {
  author: { select: { id: true, fullName: true, avatarUrl: true } },
};

export function buildAnnouncementEventKey(id: bigint): string {
  const bytes = createHash('sha256').update(`announcement:new:${id}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

@Injectable()
export class AnnouncementService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(ANNOUNCEMENT_NOTIFICATION_SERVICE)
    private readonly notifications?: AnnouncementNotificationService,
  ) {}

  private async requireCourse(
    viewer: AnnouncementViewer,
    courseId: bigint,
    write = false,
  ) {
    if (
      viewer.role !== UserRole.TEACHER &&
      (write || viewer.role !== UserRole.STUDENT)
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập thông báo khóa học',
      );
    }
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (viewer.role === UserRole.TEACHER) {
      if (course.ownerId !== viewer.id)
        throw new ForbiddenException(
          'Bạn không phải giáo viên phụ trách khóa học',
        );
    } else {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: {
          uk_enrollments_course_student: { courseId, studentId: viewer.id },
        },
      });
      if (enrollment?.status !== EnrollmentStatus.ACTIVE)
        throw new ForbiddenException(
          'Bạn không phải thành viên đang hoạt động của khóa học',
        );
    }
    if (write && course.status === CourseStatus.ARCHIVED) {
      throw new ConflictException(
        'Khóa học đã lưu trữ (chỉ đọc), không thể thay đổi thông báo',
      );
    }
    return course;
  }

  private cleanFields(dto: UpdateAnnouncementDto) {
    const data: { title?: string; content?: string } = {};
    if (dto.title !== undefined) {
      if (
        typeof dto.title !== 'string' ||
        !dto.title.trim() ||
        dto.title.trim().length > 255
      ) {
        throw new BadRequestException('Tiêu đề phải có từ 1 đến 255 ký tự');
      }
      data.title = dto.title.trim();
    }
    if (dto.content !== undefined) {
      if (typeof dto.content !== 'string')
        throw new BadRequestException('Nội dung không hợp lệ');
      data.content = sanitizeRichHtml(dto.content);
      if (
        !htmlToPlainText(data.content) &&
        !/<img\b[^>]*\bsrc="[^"]+"/i.test(data.content)
      ) {
        throw new BadRequestException('Nội dung thông báo không được để trống');
      }
    }
    return data;
  }

  async create(
    viewer: AnnouncementViewer,
    courseId: bigint,
    dto: CreateAnnouncementDto,
  ) {
    await this.requireCourse(viewer, courseId, true);
    const fields = this.cleanFields(dto);
    if (!fields.title || !fields.content)
      throw new BadRequestException('Tiêu đề và nội dung là bắt buộc');
    const announcement = await this.prisma.announcement.create({
      data: {
        title: fields.title,
        content: fields.content,
        courseId,
        authorId: viewer.id,
        status: AnnouncementStatus.ACTIVE,
      },
      include: includeAuthor,
    });
    if (this.notifications) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { courseId, status: EnrollmentStatus.ACTIVE },
        select: { studentId: true },
      });
      await this.notifications.createMany({
        recipientIds: enrollments.map(({ studentId }) => studentId),
        eventKey: buildAnnouncementEventKey(announcement.id),
        type: NotificationType.ANNOUNCEMENT_NEW,
        title: announcement.title,
        message: htmlToPlainText(announcement.content),
        targetType: 'COURSE',
        targetId: courseId,
      });
    }
    return announcement;
  }

  async findAll(viewer: AnnouncementViewer, courseId: bigint) {
    await this.requireCourse(viewer, courseId);
    return this.prisma.announcement.findMany({
      where: { courseId, status: AnnouncementStatus.ACTIVE },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: includeAuthor,
    });
  }

  private async requireEditable(
    viewer: AnnouncementViewer,
    courseId: bigint,
    id: bigint,
  ) {
    await this.requireCourse(viewer, courseId, true);
    const announcement = await this.prisma.announcement.findFirst({
      where: { id, courseId },
    });
    if (!announcement)
      throw new NotFoundException('Thông báo không tồn tại trong khóa học');
    if (announcement.authorId !== viewer.id)
      throw new ForbiddenException('Bạn không phải người đăng thông báo');
    if (announcement.status !== AnnouncementStatus.ACTIVE)
      throw new ConflictException('Thông báo đã bị hủy');
    return announcement;
  }

  async update(
    viewer: AnnouncementViewer,
    courseId: bigint,
    id: bigint,
    dto: UpdateAnnouncementDto,
  ) {
    await this.requireEditable(viewer, courseId, id);
    return this.prisma.announcement.update({
      where: { id },
      data: this.cleanFields(dto),
      include: includeAuthor,
    });
  }

  async cancel(viewer: AnnouncementViewer, courseId: bigint, id: bigint) {
    await this.requireEditable(viewer, courseId, id);
    return this.prisma.announcement.update({
      where: { id },
      data: { status: AnnouncementStatus.CANCELLED },
      include: includeAuthor,
    });
  }
}
