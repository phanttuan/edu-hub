import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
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
import { buildNotificationEventKey } from '../notification/notification.constants.js';

export interface AnnouncementViewer {
  id: bigint;
  role: UserRole;
}

const includeAuthor = {
  author: { select: { id: true, fullName: true, avatarUrl: true } },
};

/** Tiêu đề / nội dung thông báo — cùng kiểu với các loại khác ("Bài tập mới: …", "Đề kiểm tra mới: …") */
function announcementNotificationContent(a: { title: string; content: string }) {
  return { title: `Thông báo lớp: ${a.title}`, message: htmlToPlainText(a.content) };
}

export function buildAnnouncementEventKey(id: bigint): string {
  return buildNotificationEventKey(`announcement:new:${id}`);
}

@Injectable()
export class AnnouncementService {
  private readonly logger = new Logger(AnnouncementService.name);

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
    // Đọc: giáo viên phụ trách, sinh viên đang tham gia, quản trị viên (chỉ xem). Ghi: chỉ giáo viên phụ trách.
    const canRead =
      viewer.role === UserRole.STUDENT || viewer.role === UserRole.ADMIN;
    if (viewer.role !== UserRole.TEACHER && (write || !canRead)) {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập thông báo khóa học',
      );
    }
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (viewer.role === UserRole.ADMIN) return course;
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
      // Thông báo lớp đã lưu thành công → lỗi khi gửi thông báo không được làm request lỗi theo
      // (nếu không, giáo viên bấm đăng lại sẽ tạo thông báo lớp trùng)
      try {
        const enrollments = await this.prisma.enrollment.findMany({
          where: { courseId, status: EnrollmentStatus.ACTIVE },
          select: { studentId: true },
        });
        await this.notifications.createMany({
          recipientIds: enrollments.map(({ studentId }) => studentId),
          eventKey: buildAnnouncementEventKey(announcement.id),
          type: NotificationType.ANNOUNCEMENT_NEW,
          ...announcementNotificationContent(announcement),
          targetType: 'COURSE',
          targetId: courseId,
        });
      } catch (err) {
        this.logger.error(`Không gửi được thông báo cho thông báo lớp #${announcement.id}: ${(err as Error).message}`);
      }
    }
    return announcement;
  }

  async findAll(viewer: AnnouncementViewer, courseId: bigint) {
    await this.requireCourse(viewer, courseId);
    return this.prisma.announcement.findMany({
      where: { courseId, status: AnnouncementStatus.ACTIVE },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: includeAuthor,
      // Bảng tin hiển thị các thông báo mới nhất; trần này chặn khóa học lâu năm kéo cả nghìn bản ghi
      take: 300,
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
    const before = await this.requireEditable(viewer, courseId, id);
    const updated = await this.prisma.announcement.update({
      where: { id },
      data: this.cleanFields(dto),
      include: includeAuthor,
    });
    // Sửa tiêu đề / nội dung → thông báo đã gửi hiển thị bản mới (không gửi thêm thông báo)
    if (updated.title !== before.title || updated.content !== before.content) {
      await this.notifications?.updateContent?.(
        buildAnnouncementEventKey(id),
        announcementNotificationContent(updated),
      );
    }
    return updated;
  }

  async cancel(viewer: AnnouncementViewer, courseId: bigint, id: bigint) {
    await this.requireEditable(viewer, courseId, id);
    const cancelled = await this.prisma.announcement.update({
      where: { id },
      data: { status: AnnouncementStatus.CANCELLED },
      include: includeAuthor,
    });
    // Thông báo lớp đã hủy → thu hồi thông báo đã gửi để sinh viên không còn đọc nội dung cũ
    await this.notifications?.retractEvent?.(buildAnnouncementEventKey(id));
    return cancelled;
  }
}
