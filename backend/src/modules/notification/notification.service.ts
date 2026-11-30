import { createHash } from 'node:crypto';
import { Injectable, Logger, NotFoundException, type OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  AnnouncementStatus,
  CalendarEventScope,
  EnrollmentStatus,
  LessonStatus,
  NotificationType,
  UserRole,
} from '../../generated/prisma/enums.js';
import { NotificationGateway } from './notification.gateway.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { JobQueue, PermanentJobError, type JobContext, type JobPayload } from '../../common/jobs/job-queue.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { toPaginated, type PageMeta } from '../../common/pagination/pagination.js';

/** Tổng quan thông báo được đệm bấy nhiêu ms; mọi thay đổi thông báo của người dùng đều xóa đệm */
const SUMMARY_CACHE_TTL_MS = 60_000;
const summaryCacheKey = (userId: bigint | string) => `notif:summary:${userId}`;

/**
 * Loại việc nền của hàng đợi `notify` (NC-A3). Người nhận "cả lớp" / "chủ khóa học" được xác định lúc việc chạy,
 * nên học viên vào lớp ngay sau khi giáo viên công bố vẫn nhận được thông báo.
 */
export const NotifyJobType = {
  /** Danh sách người nhận cố định */
  DELIVER: 'notify.deliver',
  /** Mọi học viên đang học của khóa học */
  COURSE_STUDENTS: 'notify.course-students',
  /** Giáo viên phụ trách khóa học */
  COURSE_OWNER: 'notify.course-owner',
} as const;

/** Nội dung thông báo trong payload của việc nền — BigInt chuyển thành chuỗi để lưu JSON */
interface NotifyJobPayload extends JobPayload {
  eventKey: string;
  type: NotificationType;
  title: string;
  message: string;
  targetType: NotificationTargetType | null;
  targetId: string | null;
  courseId: string | null;
  /** Chỉ có ở `notify.deliver` */
  recipientIds?: string[];
}

/** Số người nhận tối đa mỗi lần ghi — lớp đông được chia lô, mỗi câu lệnh INSERT không quá lớn */
const INSERT_CHUNK_SIZE = 1_000;
import {
  buildNotificationEventKey,
  MESSAGE_MAX_LENGTH,
  NotificationEventSeed,
  NotificationSocketEvent,
  NotificationTarget,
  type NotificationTargetType,
  TITLE_MAX_LENGTH,
  truncateText,
} from './notification.constants.js';
import type { QueryNotificationsDto } from './dto/query-notifications.dto.js';

export interface NotificationViewer {
  id: bigint;
  role: UserRole;
}

export interface CreateNotificationsInput {
  recipientIds: bigint[];
  eventKey: string;
  type: NotificationType;
  title: string;
  message: string;
  targetType?: NotificationTargetType | null;
  targetId?: bigint | null;
  /** Khóa học nguồn; bỏ trống khi đích là COURSE thì lấy theo targetId */
  courseId?: bigint | null;
}

/** Dữ liệu một thông báo trả cho client (REST và Socket.IO) — id dạng chuỗi để JSON không lỗi BigInt */
export interface NotificationView {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  /** courseCode chỉ trả cho giáo viên phụ trách; học viên nhận null (CS-22: mã khóa học chỉ hiện cho giáo viên) */
  course: { id: string; name: string; courseCode: string | null } | null;
  targetType: string | null;
  targetId: string | null;
  /** false khi đối tượng đích đã bị xóa / ẩn hoặc người nhận không còn trong khóa học (BR-EDU-142) */
  targetAvailable: boolean;
  isRead: boolean;
  readAt: Date | null;
  createdAt: Date;
}

/** Hợp đồng phân trang chung (NC-A2) + con trỏ cho kiểu "Tải thêm": id của mục cuối, null khi hết */
export interface CursorPageMeta extends PageMeta {
  nextCursor: string | null;
}

const DEFAULT_PAGE_SIZE = 20;
/** CS-34: giãn cách giữa các lần thử lại khi tạo thông báo hàng loạt lỗi (3 lần thử tổng cộng) */
const DEFAULT_RETRY_DELAYS_MS = [250, 1000];
/** Lỗi dữ liệu (khóa ngoại không tồn tại, giá trị sai kiểu…) thử lại cũng vô ích */
const NON_RETRYABLE_PRISMA_CODES = new Set(['P2003', 'P2000', 'P2006', 'P2007', 'P2009', 'P2012']);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const VISIBLE_ACTIVITY = [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED];
const COURSE_SELECT = { id: true, name: true, courseCode: true, ownerId: true } as const;
/** Mục chưa bị xóa mềm và nằm trong chủ đề chưa bị xóa mềm (NC-A5) */
const LIVE_IN_MODULE = { ...ACTIVE, module: ACTIVE } as const;

type NotificationRow = Prisma.NotificationGetPayload<{ include: { course: { select: typeof COURSE_SELECT } } }>;

@Injectable()
export class NotificationService implements OnModuleInit {
  private readonly logger = new Logger(NotificationService.name);
  /** Giãn cách thử lại (ms) — unit test đặt [0, 0] cho nhanh */
  retryDelaysMs: number[] = DEFAULT_RETRY_DELAYS_MS;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly gateway?: NotificationGateway,
    // Đệm số liệu tổng quan (6 lượt count / groupBy mỗi lần mở trang Thông báo); tùy chọn cho unit test cũ
    @Optional() private readonly cache?: CacheService,
    // NC-A3: hàng đợi nền (outbox). Không có (unit test cũ) → gửi đồng bộ như trước
    @Optional() private readonly jobs?: JobQueue,
  ) {}

  onModuleInit() {
    if (!this.jobs) return;
    this.jobs.registerHandler<NotifyJobPayload>(NotifyJobType.DELIVER, (ctx) => this.runDeliverJob(ctx));
    this.jobs.registerHandler<NotifyJobPayload>(NotifyJobType.COURSE_STUDENTS, (ctx) => this.runCourseStudentsJob(ctx));
    this.jobs.registerHandler<NotifyJobPayload>(NotifyJobType.COURSE_OWNER, (ctx) => this.runCourseOwnerJob(ctx));
  }

  // ───────────────────────── Tạo thông báo (gọi từ các module nghiệp vụ) ─────────────────────────

  /**
   * Lưu thông báo cho nhiều người nhận rồi đẩy realtime tới người đang kết nối.
   * - Lưu DB trước, realtime sau: mất kết nối không làm mất thông báo (BR-EDU-145, BR-EDU-210).
   * - skipDuplicates trên unique [recipientId, eventKey]: gửi lại cùng sự kiện không tạo bản trùng (BR-EDU-211).
   * - NC-A3: có `tx` hoặc nhiều người nhận → ghi việc `notify.deliver` vào hàng đợi (trong `tx` = outbox: thông báo
   *   chỉ được phát khi giao dịch nghiệp vụ commit, và được thử lại tới khi phát xong). Một người nhận, không có `tx`
   *   → ghi ngay như trước.
   * - Không có `tx` thì không ném lỗi: thao tác nghiệp vụ đã thành công thì không bị hỏng vì lỗi thông báo.
   *   Có `tx` mà xếp hàng lỗi thì lỗi được ném ra để giao dịch hủy (giao dịch PostgreSQL đã hỏng sau câu lệnh lỗi).
   * @returns số thông báo được tạo NGAY; 0 khi đã xếp hàng (sẽ tạo ở nền)
   */
  async createMany(input: CreateNotificationsInput, tx?: Prisma.TransactionClient): Promise<number> {
    const recipientIds = uniqueIds(input.recipientIds);
    if (recipientIds.length === 0) return 0;
    const courseId = resolveCourseId(input);

    if (this.jobs && (tx || recipientIds.length > 1)) {
      const payload = toJobPayload({ ...input, courseId }, recipientIds);
      const queued = await this.enqueue(NotifyJobType.DELIVER, payload, tx, () =>
        // Khóa chống trùng: cùng sự kiện, cùng tập người nhận
        `${NotifyJobType.DELIVER}:${input.eventKey}:${hashIds(recipientIds)}`,
      );
      if (queued) return 0;
    }
    return this.createManyNow({ ...input, recipientIds, courseId });
  }

  /**
   * Gửi thông báo cho mọi học viên đang học (enrollment ACTIVE) của khóa học.
   * NC-A3: có hàng đợi → ghi việc `notify.course-students` (trong `tx` nếu có); danh sách học viên lấy lúc việc chạy.
   * @returns số thông báo được tạo NGAY; 0 khi đã xếp hàng
   */
  async notifyCourseStudents(
    courseId: bigint,
    input: Omit<CreateNotificationsInput, 'recipientIds' | 'courseId'>,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    if (this.jobs) {
      const queued = await this.enqueue(NotifyJobType.COURSE_STUDENTS, toJobPayload({ ...input, courseId }), tx, () =>
        `${NotifyJobType.COURSE_STUDENTS}:${courseId}:${input.eventKey}`,
      );
      if (queued) return 0;
    }
    try {
      const recipientIds = await this.activeStudentIds(courseId);
      return await this.createManyNow({ ...input, courseId, recipientIds });
    } catch (err) {
      this.logger.error(
        `NOTIFICATION_CREATE_FAILED type=${input.type} eventKey=${input.eventKey} course=${courseId}: ` +
          `không lấy được danh sách học viên: ${(err as Error).message}`,
      );
      return 0;
    }
  }

  /**
   * Gửi thông báo cho giáo viên phụ trách khóa học (CS-32): bài nộp mới, học viên tham gia…
   * Gộp theo `eventKey`: gọi lại với cùng khóa không tạo bản trùng.
   * Một người nhận nên không có `tx` thì ghi ngay (giá trị trả về dùng để biết đã có thông báo chưa);
   * có `tx` → ghi việc `notify.course-owner` trong giao dịch (outbox) và trả 0.
   */
  async notifyCourseOwner(
    courseId: bigint,
    input: Omit<CreateNotificationsInput, 'recipientIds' | 'courseId'>,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    if (this.jobs && tx) {
      await this.enqueue(NotifyJobType.COURSE_OWNER, toJobPayload({ ...input, courseId }), tx, () =>
        `${NotifyJobType.COURSE_OWNER}:${courseId}:${input.eventKey}`,
      );
      return 0;
    }
    try {
      const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { ownerId: true } });
      if (!course) return 0;
      return await this.createManyNow({ ...input, courseId, recipientIds: [course.ownerId] });
    } catch (err) {
      this.logger.error(
        `NOTIFICATION_CREATE_FAILED type=${input.type} eventKey=${input.eventKey} course=${courseId}: ` +
          `không tìm được giáo viên phụ trách: ${(err as Error).message}`,
      );
      return 0;
    }
  }

  /**
   * Lịch của một hoạt động đã công bố thay đổi (đổi hạn nộp, giờ mở, giờ / địa điểm sự kiện) → tạo thông báo MỚI
   * loại ACTIVITY_UPDATED cho mọi học viên đang học (CS-31), thay vì chỉ sửa chữ trong thông báo cũ đã đọc.
   * `changeKey` mô tả lần thay đổi (vd. hạn mới dạng ISO): cùng một lần thay đổi gửi lại không tạo bản trùng.
   */
  async notifyScheduleChanged(
    input: {
      courseId: bigint;
      targetType: NotificationTargetType;
      targetId: bigint;
      changeKey: string;
      title: string;
      message: string;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    return this.notifyCourseStudents(
      input.courseId,
      {
        eventKey: buildNotificationEventKey(
          NotificationEventSeed.scheduleChanged(input.targetType, input.targetId, input.changeKey),
        ),
        type: NotificationType.ACTIVITY_UPDATED,
        title: input.title,
        message: input.message,
        targetType: input.targetType,
        targetId: input.targetId,
      },
      tx,
    );
  }

  // ───────────────────────── Hàng đợi `notify` (NC-A3) ─────────────────────────

  /**
   * Ghi một việc vào hàng đợi. Trong `tx`: lỗi được ném ra (giao dịch hủy) và có khóa chống trùng theo sự kiện —
   * việc chỉ tồn tại khi giao dịch commit. Ngoài giao dịch: lỗi → trả false để người gọi gửi đồng bộ thay thế;
   * không dùng khóa chống trùng vì cùng một sự kiện có thể được gửi lại hợp lệ sau khi đã thu hồi
   * (vd. sự kiện lịch chuyển khỏi khóa học rồi quay lại) — bảng thông báo đã tự chặn bản trùng.
   */
  private async enqueue(
    type: string,
    payload: NotifyJobPayload,
    tx: Prisma.TransactionClient | undefined,
    dedupeKey: () => string,
  ): Promise<boolean> {
    if (!this.jobs) return false;
    const input = { queue: 'notify' as const, type, payload, ...(tx && { dedupeKey: dedupeKey() }) };
    if (tx) {
      await this.jobs.enqueue(input, tx);
      return true;
    }
    try {
      await this.jobs.enqueue(input);
      return true;
    } catch (err) {
      this.logger.warn(`Không xếp hàng được thông báo ${type} (eventKey=${payload.eventKey}), gửi ngay: ${(err as Error).message}`);
      return false;
    }
  }

  private async runDeliverJob(ctx: JobContext<NotifyJobPayload>) {
    if (!(await this.targetStillExists(ctx.payload))) return { skipped: 'target-gone' };
    const input = fromJobPayload(ctx.payload, (ctx.payload.recipientIds ?? []).map((id) => BigInt(id)));
    return { created: await this.deliverOrThrow(input) };
  }

  private async runCourseStudentsJob(ctx: JobContext<NotifyJobPayload>) {
    if (!(await this.targetStillExists(ctx.payload))) return { skipped: 'target-gone' };
    const courseId = BigInt(ctx.payload.courseId!);
    const recipientIds = await this.activeStudentIds(courseId);
    return { recipients: recipientIds.length, created: await this.deliverOrThrow(fromJobPayload(ctx.payload, recipientIds)) };
  }

  /**
   * Việc nền chạy SAU thao tác nghiệp vụ: nếu trong lúc chờ, đối tượng đích đã bị xóa / hủy / chuyển sang khóa khác
   * (và thông báo của nó đã được thu hồi) thì không phát nữa — tránh thông báo "ma" trỏ tới nội dung không còn.
   * Thông báo không có đích (vd. "Sự kiện đã hủy") luôn được phát.
   */
  private async targetStillExists(payload: NotifyJobPayload): Promise<boolean> {
    if (!payload.targetType || payload.targetId === null) return true;
    const id = BigInt(payload.targetId);
    const courseId = payload.courseId === null ? undefined : BigInt(payload.courseId);
    switch (payload.targetType) {
      case NotificationTarget.CALENDAR_EVENT:
        return (
          (await this.prisma.calendarEvent.count({ where: { id, scope: CalendarEventScope.COURSE, ...(courseId !== undefined && { courseId }) } })) > 0
        );
      case NotificationTarget.ANNOUNCEMENT:
        return (await this.prisma.announcement.count({ where: { id, status: AnnouncementStatus.ACTIVE } })) > 0;
      case NotificationTarget.ASSIGNMENT:
        return (await this.prisma.assignment.count({ where: { id, ...LIVE_IN_MODULE } })) > 0;
      case NotificationTarget.QUIZ:
        return (await this.prisma.quiz.count({ where: { id, ...LIVE_IN_MODULE } })) > 0;
      case NotificationTarget.LESSON:
        return (await this.prisma.lesson.count({ where: { id, ...LIVE_IN_MODULE } })) > 0;
      default:
        return true;
    }
  }

  private async runCourseOwnerJob(ctx: JobContext<NotifyJobPayload>) {
    const courseId = BigInt(ctx.payload.courseId!);
    const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { ownerId: true } });
    // Khóa học đã bị xóa trước khi việc chạy → không còn ai để báo
    if (!course) return { created: 0 };
    return { created: await this.deliverOrThrow(fromJobPayload(ctx.payload, [course.ownerId])) };
  }

  /**
   * Dùng trong việc nền: lỗi được ném ra để hàng đợi thử lại (lỗi dữ liệu → không thử lại).
   * Thử lại an toàn: skipDuplicates theo [recipientId, eventKey] nên lần chạy lại chỉ tạo phần còn thiếu
   * và chỉ đẩy realtime những bản mới tạo.
   */
  private async deliverOrThrow(input: CreateNotificationsInput): Promise<number> {
    try {
      const created = await this.insertRows(input);
      await this.pushCreated(created, input.eventKey);
      return created.length;
    } catch (err) {
      if (NON_RETRYABLE_PRISMA_CODES.has((err as { code?: string }).code ?? '')) {
        throw new PermanentJobError(`Dữ liệu thông báo không hợp lệ: ${(err as Error).message}`);
      }
      throw err;
    }
  }

  private async activeStudentIds(courseId: bigint): Promise<bigint[]> {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { courseId, status: EnrollmentStatus.ACTIVE },
      select: { studentId: true },
    });
    return enrollments.map((e) => e.studentId);
  }

  /** Ghi DB theo lô (lớp đông không thành một câu INSERT khổng lồ); ném lỗi khi thất bại */
  private async insertRows(input: CreateNotificationsInput): Promise<NotificationRow[]> {
    const recipientIds = uniqueIds(input.recipientIds);
    const courseId = resolveCourseId(input);
    const created: NotificationRow[] = [];
    for (let i = 0; i < recipientIds.length; i += INSERT_CHUNK_SIZE) {
      const data = recipientIds.slice(i, i + INSERT_CHUNK_SIZE).map((recipientId) => ({
        recipientId,
        courseId,
        eventKey: input.eventKey,
        type: input.type,
        title: truncateText(input.title, TITLE_MAX_LENGTH),
        message: truncateText(input.message, MESSAGE_MAX_LENGTH),
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
      }));
      created.push(
        ...(await this.prisma.notification.createManyAndReturn({
          data,
          skipDuplicates: true,
          include: { course: { select: COURSE_SELECT } },
        })),
      );
    }
    return created;
  }

  /** Xóa đệm tổng quan + đẩy realtime; đã lưu DB nên lỗi ở bước này chỉ ghi nhật ký */
  private async pushCreated(created: NotificationRow[], eventKey: string) {
    try {
      await this.invalidateSummaries(created.map((row) => row.recipientId));
      for (const row of created) {
        this.gateway?.emitToUser(row.recipientId, NotificationSocketEvent.NEW, this.toView(row, true));
      }
    } catch (err) {
      // Client tải lại danh sách khi kết nối lại nên lỗi đẩy realtime chỉ cần ghi nhật ký
      this.logger.warn(`Không đẩy realtime được thông báo eventKey=${eventKey}: ${(err as Error).message}`);
    }
  }

  /** Ghi ngay (không qua hàng đợi), tự thử lại vài lần khi DB trục trặc thoáng qua; không bao giờ ném lỗi */
  private async createManyNow(input: CreateNotificationsInput): Promise<number> {
    const recipientIds = uniqueIds(input.recipientIds);
    if (recipientIds.length === 0) return 0;
    const courseId = resolveCourseId(input);

    // CS-34: cơ sở dữ liệu trục trặc thoáng qua (mất kết nối, hết pool, deadlock) → thử lại vài lần, giãn cách tăng dần.
    // skipDuplicates trên [recipientId, eventKey] nên lần thử lại không bao giờ tạo bản trùng.
    let created: NotificationRow[] | null = null;
    for (let attempt = 0; created === null; attempt++) {
      try {
        created = await this.insertRows({ ...input, recipientIds, courseId });
      } catch (err) {
        const retryable = !NON_RETRYABLE_PRISMA_CODES.has((err as { code?: string }).code ?? '');
        const delay = this.retryDelaysMs[attempt];
        if (!retryable || delay === undefined) {
          // Hết lượt thử: ghi nhật ký đủ thông tin để đối soát / gửi lại thủ công, KHÔNG ném lỗi —
          // thao tác nghiệp vụ (công bố, chấm điểm…) đã thành công thì không được hỏng theo.
          this.logger.error(
            `NOTIFICATION_CREATE_FAILED type=${input.type} eventKey=${input.eventKey} course=${courseId ?? '-'} ` +
              `target=${input.targetType ?? '-'}#${input.targetId ?? '-'} recipients=${recipientIds.length} ` +
              `attempts=${attempt + 1}: ${(err as Error).message}`,
            (err as Error).stack,
          );
          return 0;
        }
        this.logger.warn(
          `Tạo thông báo ${input.type} (eventKey=${input.eventKey}) lỗi lần ${attempt + 1}, thử lại sau ${delay}ms: ${(err as Error).message}`,
        );
        await sleep(delay);
      }
    }
    await this.pushCreated(created, input.eventKey);
    return created.length;
  }

  /**
   * Nội dung nguồn bị sửa (vd. giáo viên sửa thông báo lớp) → cập nhật tiêu đề / nội dung các thông báo
   * của sự kiện đó, giữ nguyên trạng thái đã đọc; không tạo thông báo mới.
   */
  async updateContent(eventKey: string, content: { title: string; message: string }): Promise<number> {
    const title = truncateText(content.title, TITLE_MAX_LENGTH);
    const message = truncateText(content.message, MESSAGE_MAX_LENGTH);
    // Chỉ đụng tới thông báo có nội dung khác → gọi ở mọi lần sửa nguồn mà không ghi / phát đồng bộ thừa
    const where: Prisma.NotificationWhereInput = {
      eventKey,
      OR: [{ title: { not: title } }, { message: { not: message } }],
    };
    try {
      // Học viên đã bị gỡ khỏi khóa học giữ nguyên bản thông báo cũ: không nhận nội dung mới của khóa học
      // mà họ không còn là thành viên (thông báo cũ của họ vẫn còn, chỉ không được cập nhật nữa).
      const source = await this.prisma.notification.findFirst({ where: { eventKey }, select: { courseId: true } });
      if (source?.courseId) {
        const removed = await this.prisma.enrollment.findMany({
          where: { courseId: source.courseId, status: EnrollmentStatus.REMOVED },
          select: { studentId: true },
        });
        if (removed.length > 0) where.recipientId = { notIn: removed.map((e) => e.studentId) };
      }
      const recipients = await this.recipientsOf(where);
      if (recipients.length === 0) return 0;
      const { count } = await this.prisma.notification.updateMany({ where, data: { title, message } });
      await this.syncChanged(recipients);
      return count;
    } catch (err) {
      this.logger.error(`Không cập nhật được thông báo eventKey=${eventKey}: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Thu hồi thông báo khi nội dung nguồn không còn đúng (hủy thông báo lớp, bỏ chấm / xóa điểm):
   * xóa các thông báo khớp điều kiện và báo các client đang mở tải lại danh sách.
   */
  async retract(where: {
    eventKey?: string;
    recipientId?: bigint;
    courseId?: bigint;
    type?: NotificationType;
    targetType?: NotificationTargetType;
    targetId?: bigint;
  }): Promise<number> {
    if (!where.eventKey && where.targetId === undefined) return 0; // không bao giờ xóa diện rộng
    try {
      const filter: Prisma.NotificationWhereInput = {
        ...(where.eventKey && { eventKey: where.eventKey }),
        ...(where.recipientId !== undefined && { recipientId: where.recipientId }),
        ...(where.courseId !== undefined && { courseId: where.courseId }),
        ...(where.type && { type: where.type }),
        ...(where.targetType && { targetType: where.targetType }),
        ...(where.targetId !== undefined && { targetId: where.targetId }),
      };
      const recipients = await this.recipientsOf(filter);
      if (recipients.length === 0) return 0;
      const { count } = await this.prisma.notification.deleteMany({ where: filter });
      await this.syncChanged(recipients);
      return count;
    } catch (err) {
      this.logger.error(`Không thu hồi được thông báo: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Ngắt mọi kết nối realtime của một người dùng (vd. đăng xuất): tab / thiết bị dùng phiên đã thu hồi
   * không nối lại được; thiết bị còn phiên hợp lệ tự làm mới token rồi nối lại.
   */
  disconnectUser(userId: bigint): void {
    this.gateway?.disconnectUser(userId);
  }

  /** Thu hồi mọi thông báo của một sự kiện nghiệp vụ (vd. giáo viên hủy thông báo lớp) */
  retractEvent(eventKey: string): Promise<number> {
    return this.retract({ eventKey });
  }

  // ───────────────────────── API cho người nhận ─────────────────────────

  /**
   * Danh sách thông báo của chính mình, mới nhất trước (NC-A2): `{ items, meta, unreadCount }`.
   * Hai cách lật trang, cùng một hình dạng trả về:
   * - theo số trang `page` (trang quản lý thông báo);
   * - theo con trỏ `before` = `meta.nextCursor` của lần trước ("Tải thêm" / cuộn vô hạn) — ổn định khi có thông báo
   *   mới chen vào đầu danh sách; `meta.page` khi đó là số trang tương ứng tính theo vị trí con trỏ.
   * `meta.total` là tổng số thông báo khớp bộ lọc (không phụ thuộc con trỏ).
   */
  async list(
    viewer: NotificationViewer,
    query: QueryNotificationsDto,
  ): Promise<{ items: NotificationView[]; meta: CursorPageMeta; unreadCount: number }> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const filter: Prisma.NotificationWhereInput = {
      recipientId: viewer.id,
      ...(query.status === 'unread' && { readAt: null }),
      ...(query.type && { type: query.type }),
      ...(query.courseId && { courseId: BigInt(query.courseId) }),
    };
    const before = query.before ? BigInt(query.before) : null;
    const requestedPage = query.page && query.page >= 1 ? query.page : 1;

    const [rows, total, unreadCount, newer] = await Promise.all([
      this.prisma.notification.findMany({
        where: before === null ? filter : { ...filter, id: { lt: before } },
        orderBy: { id: 'desc' },
        ...(before === null && { skip: (requestedPage - 1) * limit }),
        take: limit + 1,
        include: { course: { select: COURSE_SELECT } },
      }),
      this.prisma.notification.count({ where: filter }),
      this.countUnread(viewer.id),
      // Số thông báo đứng trước con trỏ → suy ra đang ở trang nào
      before === null ? Promise.resolve(0) : this.prisma.notification.count({ where: { ...filter, id: { gte: before } } }),
    ]);

    const pageRows = rows.slice(0, limit);
    const available = await this.resolveAvailability(viewer, pageRows);
    const page = before === null ? requestedPage : Math.floor(newer / limit) + 1;
    const { items, meta } = toPaginated(
      pageRows.map((row) => this.toView(row, available.has(row.id))),
      total,
      { page, limit },
    );
    return {
      items,
      meta: { ...meta, nextCursor: rows.length > limit ? pageRows[pageRows.length - 1].id.toString() : null },
      unreadCount,
    };
  }

  /** Tổng quan: tổng số, số chưa đọc, số theo loại và theo khóa học (thanh bên của trang thông báo) */
  async summary(viewer: NotificationViewer) {
    return this.cache
      ? this.cache.wrap(summaryCacheKey(viewer.id), SUMMARY_CACHE_TTL_MS, () => this.loadSummary(viewer))
      : this.loadSummary(viewer);
  }

  private async loadSummary(viewer: NotificationViewer) {
    const mine = { recipientId: viewer.id };
    const [total, unreadCount, byTypeAll, byTypeUnread, byCourseAll, byCourseUnread] = await Promise.all([
      this.prisma.notification.count({ where: mine }),
      this.countUnread(viewer.id),
      this.prisma.notification.groupBy({ by: ['type'], where: mine, _count: { _all: true } }),
      this.prisma.notification.groupBy({ by: ['type'], where: { ...mine, readAt: null }, _count: { _all: true } }),
      this.prisma.notification.groupBy({
        by: ['courseId'],
        where: { ...mine, courseId: { not: null } },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
      this.prisma.notification.groupBy({
        by: ['courseId'],
        where: { ...mine, courseId: { not: null }, readAt: null },
        _count: { _all: true },
      }),
    ]);

    const courseIds = byCourseAll.map((g) => g.courseId).filter((id): id is bigint => id !== null);
    const courses = courseIds.length
      ? await this.prisma.course.findMany({ where: { id: { in: courseIds } }, select: COURSE_SELECT })
      : [];
    const courseById = new Map(courses.map((c) => [c.id.toString(), c]));
    const unreadByCourse = new Map(byCourseUnread.map((g) => [String(g.courseId), g._count._all]));
    const unreadByType = new Map(byTypeUnread.map((g) => [g.type, g._count._all]));

    return {
      total,
      unreadCount,
      byType: byTypeAll.map((g) => ({
        type: g.type,
        count: g._count._all,
        unreadCount: unreadByType.get(g.type) ?? 0,
      })),
      byCourse: byCourseAll
        .flatMap((g) => {
          const course = courseById.get(String(g.courseId));
          if (!course) return [];
          return [
            {
              course: {
                id: course.id.toString(),
                name: course.name,
                courseCode: course.ownerId === viewer.id ? course.courseCode : null,
              },
              count: g._count._all,
              unreadCount: unreadByCourse.get(String(g.courseId)) ?? 0,
              latestAt: g._max.createdAt,
            },
          ];
        })
        .sort((a, b) => (b.latestAt?.getTime() ?? 0) - (a.latestAt?.getTime() ?? 0)),
    };
  }

  async unreadCount(viewer: NotificationViewer) {
    return { unreadCount: await this.countUnread(viewer.id) };
  }

  /** Đánh dấu đã đọc / chưa đọc một thông báo của chính mình */
  async setRead(viewer: NotificationViewer, id: bigint, read: boolean) {
    const existing = await this.prisma.notification.findFirst({
      where: { id, recipientId: viewer.id },
      select: { id: true, readAt: true },
    });
    // Thông báo của người khác trả 404 như không tồn tại (BR-EDU-140)
    if (!existing) throw new NotFoundException('Thông báo không tồn tại');

    const unchanged = read ? existing.readAt !== null : existing.readAt === null;
    const include = { course: { select: COURSE_SELECT } };
    const row = unchanged
      ? await this.prisma.notification.findUniqueOrThrow({ where: { id }, include })
      : await this.prisma.notification.update({
          where: { id },
          data: { readAt: read ? new Date() : null },
          include,
        });

    if (!unchanged) await this.syncUnreadCount(viewer.id);
    const available = await this.resolveAvailability(viewer, [row]);
    return this.toView(row, available.has(row.id));
  }

  /** Đánh dấu tất cả đã đọc — chỉ đổi readAt, không đổi nội dung (BR-EDU-144) */
  async markAllRead(viewer: NotificationViewer) {
    const { count } = await this.prisma.notification.updateMany({
      where: { recipientId: viewer.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (count > 0) await this.syncUnreadCount(viewer.id);
    return { updated: count, unreadCount: 0 };
  }

  /** Gỡ một thông báo khỏi danh sách của chính mình */
  async remove(viewer: NotificationViewer, id: bigint) {
    const { count } = await this.prisma.notification.deleteMany({ where: { id, recipientId: viewer.id } });
    if (count === 0) throw new NotFoundException('Thông báo không tồn tại');
    await this.syncUnreadCount(viewer.id);
    return { id: id.toString() };
  }

  // ───────────────────────── Nội bộ ─────────────────────────

  private countUnread(recipientId: bigint) {
    return this.prisma.notification.count({ where: { recipientId, readAt: null } });
  }

  private async recipientsOf(where: Prisma.NotificationWhereInput): Promise<bigint[]> {
    const rows = await this.prisma.notification.findMany({
      where,
      select: { recipientId: true },
      distinct: ['recipientId'],
    });
    return rows.map((r) => r.recipientId);
  }

  /** Số liệu tổng quan của những người này không còn đúng (thông báo mới / đã đọc / bị gỡ / thu hồi) */
  private invalidateSummaries(userIds: (bigint | string)[]) {
    if (!this.cache || userIds.length === 0) return Promise.resolve();
    return this.cache.del(...[...new Set(userIds.map(String))].map(summaryCacheKey));
  }

  /** Thông báo bị sửa / thu hồi từ phía nguồn → client của từng người nhận tải lại danh sách */
  private async syncChanged(recipientIds: bigint[]) {
    await this.invalidateSummaries(recipientIds);
    if (!this.gateway || recipientIds.length === 0) return;
    // Một truy vấn cho cả lớp thay vì đếm lần lượt từng học viên
    const unread = await this.prisma.notification.groupBy({
      by: ['recipientId'],
      where: { recipientId: { in: recipientIds }, readAt: null },
      _count: { _all: true },
    });
    const unreadOf = new Map(unread.map((g) => [g.recipientId.toString(), g._count._all]));
    for (const userId of recipientIds) {
      this.gateway.emitToUser(userId, NotificationSocketEvent.SYNC, {
        unreadCount: unreadOf.get(userId.toString()) ?? 0,
        changed: true,
      });
    }
  }

  /** Báo số chưa đọc mới cho các tab / thiết bị khác của cùng người dùng */
  private async syncUnreadCount(userId: bigint) {
    await this.invalidateSummaries([userId]);
    if (!this.gateway) return;
    try {
      const unreadCount = await this.countUnread(userId);
      this.gateway.emitToUser(userId, NotificationSocketEvent.SYNC, { unreadCount });
    } catch (err) {
      this.logger.warn(`Không đồng bộ được số chưa đọc của user ${userId}: ${(err as Error).message}`);
    }
  }

  /**
   * Xác định thông báo nào còn mở được đối tượng đích (BR-EDU-142):
   * đích còn tồn tại, còn hiển thị với học viên, và học viên vẫn đang học khóa học đó.
   * Gom truy vấn theo loại đích nên mỗi trang danh sách chỉ tốn vài truy vấn.
   */
  private async resolveAvailability(viewer: NotificationViewer, rows: NotificationRow[]): Promise<Set<bigint>> {
    const idsOf = (type: string) => [
      ...new Set(rows.filter((r) => r.targetType === type && r.targetId !== null).map((r) => r.targetId!)),
    ];
    const assignmentIds = idsOf(NotificationTarget.ASSIGNMENT);
    const quizIds = idsOf(NotificationTarget.QUIZ);
    const lessonIds = idsOf(NotificationTarget.LESSON);
    const eventIds = idsOf(NotificationTarget.CALENDAR_EVENT);
    const announcementIds = idsOf(NotificationTarget.ANNOUNCEMENT);
    const courseIds = [...new Set(rows.map((r) => r.courseId).filter((id): id is bigint => id !== null))];
    const isStudent = viewer.role === UserRole.STUDENT;
    const pickIds = (list: { id: bigint }[]) => list.map((x) => x.id.toString());

    const [assignments, quizzes, lessons, events, announcements, reachableCourses] = await Promise.all([
      assignmentIds.length
        ? this.prisma.assignment
            .findMany({
              // NC-A5: hoạt động / chủ đề đã vào thùng rác → thông báo còn đó nhưng liên kết không mở được
              where: { id: { in: assignmentIds }, ...LIVE_IN_MODULE, ...(isStudent && { status: { in: VISIBLE_ACTIVITY } }) },
              select: { id: true },
            })
            .then(pickIds)
        : [],
      quizIds.length
        ? this.prisma.quiz
            .findMany({
              where: { id: { in: quizIds }, ...LIVE_IN_MODULE, ...(isStudent && { status: { in: VISIBLE_ACTIVITY } }) },
              select: { id: true },
            })
            .then(pickIds)
        : [],
      lessonIds.length
        ? this.prisma.lesson
            .findMany({
              where: { id: { in: lessonIds }, ...LIVE_IN_MODULE, ...(isStudent && { status: LessonStatus.PUBLISHED }) },
              select: { id: true },
            })
            .then(pickIds)
        : [],
      eventIds.length
        ? this.prisma.calendarEvent
            .findMany({
              // Sự kiện phải vẫn là sự kiện khóa học; khóa học được kiểm tra khớp từng thông báo bên dưới
              where: { id: { in: eventIds }, scope: CalendarEventScope.COURSE },
              select: { id: true, courseId: true },
            })
            .then((list) => list.map((e) => `${e.id}@${e.courseId}`))
        : [],
      // Bài đăng thông báo lớp còn hiệu lực (chưa bị hủy)
      announcementIds.length
        ? this.prisma.announcement
            .findMany({ where: { id: { in: announcementIds }, status: AnnouncementStatus.ACTIVE }, select: { id: true } })
            .then(pickIds)
        : [],
      courseIds.length === 0
        ? []
        : isStudent
          ? this.prisma.enrollment
              .findMany({
                where: { studentId: viewer.id, courseId: { in: courseIds }, status: EnrollmentStatus.ACTIVE },
                select: { courseId: true },
              })
              .then((list) => list.map((e) => e.courseId.toString()))
          : this.prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true } }).then(pickIds),
    ]);

    // Id của các bảng khác nhau có thể trùng số → tra theo cặp (loại, id)
    const reachableTargets = new Set<string>([
      ...assignments.map((id) => `${NotificationTarget.ASSIGNMENT}:${id}`),
      ...quizzes.map((id) => `${NotificationTarget.QUIZ}:${id}`),
      ...lessons.map((id) => `${NotificationTarget.LESSON}:${id}`),
      ...announcements.map((id) => `${NotificationTarget.ANNOUNCEMENT}:${id}`),
      // Sự kiện chuyển sang khóa khác / thành lịch cá nhân → thông báo cũ của khóa trước không còn mở được
      ...events.map((key) => `${NotificationTarget.CALENDAR_EVENT}:${key}`),
      ...reachableCourses.map((id) => `${NotificationTarget.COURSE}:${id}`),
    ]);
    const courseOk = new Set(reachableCourses);

    const result = new Set<bigint>();
    for (const row of rows) {
      if (row.courseId !== null && !courseOk.has(row.courseId.toString())) continue;
      const key =
        row.targetType === NotificationTarget.CALENDAR_EVENT
          ? `${row.targetType}:${row.targetId}@${row.courseId}`
          : `${row.targetType}:${row.targetId}`;
      if (!row.targetType || row.targetId === null || reachableTargets.has(key)) {
        result.add(row.id);
      }
    }
    return result;
  }

  private toView(row: NotificationRow, targetAvailable: boolean): NotificationView {
    return {
      id: row.id.toString(),
      type: row.type,
      title: row.title,
      message: row.message,
      course: row.course
        ? {
            id: row.course.id.toString(),
            name: row.course.name,
            courseCode: row.course.ownerId === row.recipientId ? row.course.courseCode : null,
          }
        : null,
      targetType: row.targetType,
      targetId: row.targetId?.toString() ?? null,
      targetAvailable,
      isRead: row.readAt !== null,
      readAt: row.readAt,
      createdAt: row.createdAt,
    };
  }
}

// ───────────────────────── Tiện ích ─────────────────────────

function uniqueIds(ids: bigint[]): bigint[] {
  return [...new Set(ids.map((id) => id.toString()))].map((id) => BigInt(id));
}

/** Khóa học nguồn; bỏ trống khi đích là COURSE thì lấy theo targetId */
function resolveCourseId(input: Pick<CreateNotificationsInput, 'courseId' | 'targetType' | 'targetId'>): bigint | null {
  return input.courseId ?? (input.targetType === NotificationTarget.COURSE ? (input.targetId ?? null) : null);
}

/** Dấu vân tay ngắn của tập người nhận (đã sắp xếp) — dùng trong khóa chống trùng của việc nền */
function hashIds(ids: bigint[]): string {
  const sorted = ids.map(String).sort();
  return createHash('sha256').update(sorted.join(',')).digest('hex').slice(0, 16);
}

function toJobPayload(
  input: Omit<CreateNotificationsInput, 'recipientIds'>,
  recipientIds?: bigint[],
): NotifyJobPayload {
  return {
    eventKey: input.eventKey,
    type: input.type,
    title: input.title,
    message: input.message,
    targetType: input.targetType ?? null,
    targetId: input.targetId?.toString() ?? null,
    courseId: input.courseId?.toString() ?? null,
    ...(recipientIds && { recipientIds: recipientIds.map(String) }),
  };
}

function fromJobPayload(payload: NotifyJobPayload, recipientIds: bigint[]): CreateNotificationsInput {
  return {
    recipientIds,
    eventKey: payload.eventKey,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    targetType: payload.targetType,
    targetId: payload.targetId === null ? null : BigInt(payload.targetId),
    courseId: payload.courseId === null ? null : BigInt(payload.courseId),
  };
}
