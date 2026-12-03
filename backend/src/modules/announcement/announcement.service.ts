import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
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
import { toPaginated, type PageMeta } from '../../common/pagination/pagination.js';

export interface AnnouncementViewer {
  id: bigint;
  role: UserRole;
}

const includeAuthor = {
  author: { select: { id: true, fullName: true, avatarUrl: true } },
} satisfies Prisma.AnnouncementInclude;

type AnnouncementWithAuthor = Prisma.AnnouncementGetPayload<{ include: typeof includeAuthor }>;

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
  if (!/^[1-9]\d{0,18}$/.test(value)) throw new BadRequestException('Vị trí phân trang không hợp lệ');
  return BigInt(value);
}

@Injectable()
export class AnnouncementService {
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
        'Khóa học đã lưu trữ nên không thể thay đổi thông báo',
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
    const { title, content } = this.cleanFields(dto);
    if (!title || !content)
      throw new BadRequestException('Tiêu đề và nội dung là bắt buộc');
    // NC-A3 (outbox): bài đăng và việc "phát thông báo cho cả lớp" ghi trong CÙNG giao dịch → không bao giờ có bài
    // đăng mà học viên không được báo; việc phát chạy ở nền, có thử lại, danh sách học viên lấy lúc phát.
    return this.prisma.$transaction(async (tx) => {
      const announcement = await tx.announcement.create({
        data: {
          title,
          content,
          courseId,
          authorId: viewer.id,
          status: AnnouncementStatus.ACTIVE,
        },
        include: includeAuthor,
      });
      await this.notifications?.notifyCourseStudents(
        courseId,
        {
          eventKey: buildAnnouncementEventKey(announcement.id),
          type: NotificationType.ANNOUNCEMENT_NEW,
          ...announcementNotificationContent(announcement),
          // CS-37: trỏ tới đúng bài đăng (giao diện mở trang khóa học và cuộn tới bài này)
          targetType: 'ANNOUNCEMENT',
          targetId: announcement.id,
        },
        tx,
      );
      return announcement;
    });
  }

  /**
   * Bảng tin thông báo lớp (CS-37, NC-A2): mới nhất trước, mỗi trang `limit` bài (mặc định 10, tối đa 50),
   * `q` tìm theo tiêu đề / nội dung. Trả `{ items, meta: { total, page, limit, totalPages, nextCursor } }`;
   * lật trang bằng `page` hoặc con trỏ `before` = `meta.nextCursor` ("Xem thêm", ổn định khi có bài mới chen vào).
   */
  async findAll(
    viewer: AnnouncementViewer,
    courseId: bigint,
    query: { before?: string; page?: number; limit?: number; q?: string } = {},
  ): Promise<{ items: AnnouncementWithAuthor[]; meta: PageMeta & { nextCursor: string | null } }> {
    await this.requireCourse(viewer, courseId);
    const limit = Math.min(Math.max(Math.trunc(query.limit ?? DEFAULT_PAGE_SIZE), 1), MAX_PAGE_SIZE);
    const before = query.before ? parseCursor(query.before) : null;
    const requestedPage = Number.isInteger(query.page) && query.page! >= 1 ? query.page! : 1;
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
    const [rows, total, newer] = await Promise.all([
      this.prisma.announcement.findMany({
        where: before === null ? where : { ...where, id: { lt: before } },
        // id tăng theo thời gian tạo → con trỏ theo id ổn định cả khi nhiều bài cùng thời điểm
        orderBy: [{ id: 'desc' }],
        include: includeAuthor,
        ...(before === null && { skip: (requestedPage - 1) * limit }),
        take: limit + 1,
      }),
      this.prisma.announcement.count({ where }),
      // Số bài đứng trước con trỏ → suy ra số trang hiện tại
      before === null ? Promise.resolve(0) : this.prisma.announcement.count({ where: { ...where, id: { gte: before } } }),
    ]);
    const pageRows = rows.slice(0, limit);
    const page = before === null ? requestedPage : Math.floor(newer / limit) + 1;
    const { items, meta } = toPaginated(pageRows, total, { page, limit });
    return {
      items,
      meta: { ...meta, nextCursor: rows.length > limit ? pageRows[pageRows.length - 1].id.toString() : null },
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
      entityType: 'Announcement',
      entityId: id,
      before: { courseId: courseId.toString(), authorId: before.authorId.toString(), title: before.title },
    });
    // Thông báo lớp đã hủy → thu hồi thông báo đã gửi để học viên không còn đọc nội dung cũ
    await this.notifications?.retractEvent?.(buildAnnouncementEventKey(id));
    return cancelled;
  }
}
