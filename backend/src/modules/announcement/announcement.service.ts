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
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import type { Prisma } from '../../generated/prisma/client.js';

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

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;

function parseCursor(value: string): bigint {
  if (!/^[1-9]\d{0,18}$/.test(value)) throw new BadRequestException('Con trỏ phân trang (before) không hợp lệ');
  return BigInt(value);
}

@Injectable()
export class AnnouncementService {
  private readonly logger = new Logger(AnnouncementService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(ANNOUNCEMENT_NOTIFICATION_SERVICE)
    private readonly notifications?: AnnouncementNotificationService,
    @Optional() private readonly audit?: AuditLogService,
  ) {}

  private async requireCourse(
    viewer: AnnouncementViewer,
    courseId: bigint,
    write = false,
  ) {
    // Đọc: giáo viên phụ trách, học viên đang tham gia, quản trị viên (chỉ xem). Ghi: chỉ giáo viên phụ trách.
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
          // CS-37: trỏ tới đúng bài đăng (giao diện mở trang khóa học và cuộn tới bài này)
          targetType: 'ANNOUNCEMENT',
          targetId: announcement.id,
          courseId,
        });
      } catch (err) {
        this.logger.error(`Không gửi được thông báo cho thông báo lớp #${announcement.id}: ${(err as Error).message}`);
      }
    }
    return announcement;
  }

  /**
   * Bảng tin thông báo lớp, phân trang phía máy chủ theo con trỏ (CS-37): mới nhất trước, mỗi trang `limit` bài
   * (mặc định 10, tối đa 50); `before` = id bài cuối của trang trước. `q` tìm theo tiêu đề / nội dung.
   */
  async findAll(
    viewer: AnnouncementViewer,
    courseId: bigint,
    query: { before?: string; limit?: number; q?: string } = {},
  ) {
    await this.requireCourse(viewer, courseId);
    const limit = Math.min(Math.max(Math.trunc(query.limit ?? DEFAULT_PAGE_SIZE), 1), MAX_PAGE_SIZE);
    const q = query.q?.trim().slice(0, 200);
    const where: Prisma.AnnouncementWhereInput = {
      courseId,
      status: AnnouncementStatus.ACTIVE,
      ...(q && {
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { content: { contains: q, mode: 'insensitive' } },
        ],
      }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.announcement.findMany({
        where: { ...where, ...(query.before && { id: { lt: parseCursor(query.before) } }) },
        // id tăng theo thời gian tạo → con trỏ theo id ổn định cả khi nhiều bài cùng thời điểm
        orderBy: [{ id: 'desc' }],
        include: includeAuthor,
        take: limit + 1,
      }),
      this.prisma.announcement.count({ where }),
    ]);
    const items = rows.slice(0, limit);
    return {
      items,
      nextCursor: rows.length > limit ? items[items.length - 1].id.toString() : null,
      total,
    };
  }

  /** Một bài đăng — đích của liên kết trong thông báo (CS-37: dẫn tới đúng bài đăng) */
  async findOne(viewer: AnnouncementViewer, courseId: bigint, id: bigint) {
    await this.requireCourse(viewer, courseId);
    const announcement = await this.prisma.announcement.findFirst({
      where: { id, courseId, status: AnnouncementStatus.ACTIVE },
      include: includeAuthor,
    });
    if (!announcement) {
      throw new NotFoundException('Thông báo không tồn tại hoặc đã bị giáo viên hủy');
    }
    return announcement;
  }

  /**
   * CS-36: một quy tắc cho mọi nội dung của khóa học — giáo viên phụ trách khóa (đã kiểm tra trong requireCourse)
   * sửa và hủy được mọi thông báo lớp, kể cả bài do người khác đăng (vd. trước khi khóa học đổi giáo viên).
   */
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
    const before = await this.requireEditable(viewer, courseId, id);
    const cancelled = await this.prisma.announcement.update({
      where: { id },
      data: { status: AnnouncementStatus.CANCELLED },
      include: includeAuthor,
    });
    // CS-47: hủy thông báo lớp là thao tác xóa nội dung → ghi nhật ký hệ thống
    await this.audit?.record({
      actorId: viewer.id,
      action: AuditAction.ANNOUNCEMENT_CANCELLED,
      entityType: 'ANNOUNCEMENT',
      entityId: id,
      before: { courseId: courseId.toString(), authorId: before.authorId.toString(), title: before.title },
    });
    // Thông báo lớp đã hủy → thu hồi thông báo đã gửi để học viên không còn đọc nội dung cũ
    await this.notifications?.retractEvent?.(buildAnnouncementEventKey(id));
    return cancelled;
  }
}
