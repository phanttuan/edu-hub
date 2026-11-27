import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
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

/** Tổng quan thông báo được đệm bấy nhiêu ms; mọi thay đổi thông báo của người dùng đều xóa đệm */
const SUMMARY_CACHE_TTL_MS = 60_000;
const summaryCacheKey = (userId: bigint | string) => `notif:summary:${userId}`;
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

const DEFAULT_PAGE_SIZE = 20;
/** CS-34: giãn cách giữa các lần thử lại khi tạo thông báo hàng loạt lỗi (3 lần thử tổng cộng) */
const DEFAULT_RETRY_DELAYS_MS = [250, 1000];
/** Lỗi dữ liệu (khóa ngoại không tồn tại, giá trị sai kiểu…) thử lại cũng vô ích */
const NON_RETRYABLE_PRISMA_CODES = new Set(['P2003', 'P2000', 'P2006', 'P2007', 'P2009', 'P2012']);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const VISIBLE_ACTIVITY = [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED];
const COURSE_SELECT = { id: true, name: true, courseCode: true, ownerId: true } as const;

type NotificationRow = Prisma.NotificationGetPayload<{ include: { course: { select: typeof COURSE_SELECT } } }>;

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);
  /** Giãn cách thử lại (ms) — unit test đặt [0, 0] cho nhanh */
  retryDelaysMs: number[] = DEFAULT_RETRY_DELAYS_MS;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly gateway?: NotificationGateway,
    // Đệm số liệu tổng quan (6 lượt count / groupBy mỗi lần mở trang Thông báo); tùy chọn cho unit test cũ
    @Optional() private readonly cache?: CacheService,
  ) {}

  // ───────────────────────── Tạo thông báo (gọi từ các module nghiệp vụ) ─────────────────────────

  /**
   * Lưu thông báo cho nhiều người nhận rồi đẩy realtime tới người đang kết nối.
   * - Lưu DB trước, realtime sau: mất kết nối không làm mất thông báo (BR-EDU-145, BR-EDU-210).
   * - skipDuplicates trên unique [recipientId, eventKey]: gửi lại cùng sự kiện không tạo bản trùng (BR-EDU-211).
   * - Không ném lỗi: thao tác nghiệp vụ (xuất bản, chấm điểm…) đã thành công thì không bị hỏng vì lỗi thông báo.
   * @returns số thông báo mới được tạo
   */
  async createMany(input: CreateNotificationsInput): Promise<number> {
    const recipientIds = [...new Set(input.recipientIds.map((id) => id.toString()))].map((id) => BigInt(id));
    if (recipientIds.length === 0) return 0;

    const courseId =
      input.courseId ?? (input.targetType === NotificationTarget.COURSE ? (input.targetId ?? null) : null);
    const data = recipientIds.map((recipientId) => ({
      recipientId,
      courseId,
      eventKey: input.eventKey,
      type: input.type,
      title: truncateText(input.title, TITLE_MAX_LENGTH),
      message: truncateText(input.message, MESSAGE_MAX_LENGTH),
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
    }));

    // CS-34: cơ sở dữ liệu trục trặc thoáng qua (mất kết nối, hết pool, deadlock) → thử lại vài lần, giãn cách tăng dần.
    // skipDuplicates trên [recipientId, eventKey] nên lần thử lại không bao giờ tạo bản trùng.
    let created: NotificationRow[] | null = null;
    for (let attempt = 0; created === null; attempt++) {
      try {
        created = await this.prisma.notification.createManyAndReturn({
          data,
          skipDuplicates: true,
          include: { course: { select: COURSE_SELECT } },
        });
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

    try {
      await this.invalidateSummaries(created.map((row) => row.recipientId));
      for (const row of created) {
        this.gateway?.emitToUser(row.recipientId, NotificationSocketEvent.NEW, this.toView(row, true));
      }
    } catch (err) {
      // Đã lưu DB: client tải lại danh sách khi kết nối lại nên lỗi đẩy realtime chỉ cần ghi nhật ký
      this.logger.warn(`Không đẩy realtime được thông báo eventKey=${input.eventKey}: ${(err as Error).message}`);
    }
    return created.length;
  }

  /** Gửi thông báo cho mọi học viên đang học (enrollment ACTIVE) của khóa học */
  async notifyCourseStudents(
    courseId: bigint,
    input: Omit<CreateNotificationsInput, 'recipientIds' | 'courseId'>,
  ): Promise<number> {
    try {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { courseId, status: EnrollmentStatus.ACTIVE },
        select: { studentId: true },
      });
      return await this.createMany({
        ...input,
        courseId,
        recipientIds: enrollments.map((e) => e.studentId),
      });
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
   */
  async notifyCourseOwner(
    courseId: bigint,
    input: Omit<CreateNotificationsInput, 'recipientIds' | 'courseId'>,
  ): Promise<number> {
    try {
      const course = await this.prisma.course.findUnique({ where: { id: courseId }, select: { ownerId: true } });
      if (!course) return 0;
      return await this.createMany({ ...input, courseId, recipientIds: [course.ownerId] });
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
  async notifyScheduleChanged(input: {
    courseId: bigint;
    targetType: NotificationTargetType;
    targetId: bigint;
    changeKey: string;
    title: string;
    message: string;
  }): Promise<number> {
    return this.notifyCourseStudents(input.courseId, {
      eventKey: buildNotificationEventKey(
        NotificationEventSeed.scheduleChanged(input.targetType, input.targetId, input.changeKey),
      ),
      type: NotificationType.ACTIVITY_UPDATED,
      title: input.title,
      message: input.message,
      targetType: input.targetType,
      targetId: input.targetId,
    });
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

  async list(viewer: NotificationViewer, query: QueryNotificationsDto) {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const where: Prisma.NotificationWhereInput = {
      recipientId: viewer.id,
      ...(query.status === 'unread' && { readAt: null }),
      ...(query.type && { type: query.type }),
      ...(query.courseId && { courseId: BigInt(query.courseId) }),
      ...(query.before && { id: { lt: BigInt(query.before) } }),
    };

    const [rows, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: { id: 'desc' },
        take: limit + 1,
        include: { course: { select: COURSE_SELECT } },
      }),
      this.countUnread(viewer.id),
    ]);

    const page = rows.slice(0, limit);
    const available = await this.resolveAvailability(viewer, page);
    return {
      items: page.map((row) => this.toView(row, available.has(row.id))),
      nextCursor: rows.length > limit ? page[page.length - 1].id.toString() : null,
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
              where: { id: { in: assignmentIds }, ...(isStudent && { status: { in: VISIBLE_ACTIVITY } }) },
              select: { id: true },
            })
            .then(pickIds)
        : [],
      quizIds.length
        ? this.prisma.quiz
            .findMany({
              where: { id: { in: quizIds }, ...(isStudent && { status: { in: VISIBLE_ACTIVITY } }) },
              select: { id: true },
            })
            .then(pickIds)
        : [],
      lessonIds.length
        ? this.prisma.lesson
            .findMany({
              where: { id: { in: lessonIds }, ...(isStudent && { status: LessonStatus.PUBLISHED }) },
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
