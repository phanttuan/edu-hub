import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { NotificationService } from './notification.service.js';
import type { NotificationGateway } from './notification.gateway.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { NotificationType, UserRole } from '../../generated/prisma/enums.js';
import { buildNotificationEventKey, NotificationSocketEvent } from './notification.constants.js';
import { buildAnnouncementEventKey } from '../announcement/announcement.service.js';

const student = { id: 20n, role: UserRole.STUDENT };
const course = { id: 1n, name: 'Lập trình Web', courseCode: 'WEB301' };

function row(over: Record<string, unknown> = {}) {
  return {
    id: 100n,
    recipientId: 20n,
    courseId: 1n,
    eventKey: 'k',
    type: NotificationType.ASSIGNMENT_NEW,
    title: 'Bài tập mới: Lab 1',
    message: 'Hạn nộp 23:59 12/11/2026',
    targetType: 'ASSIGNMENT',
    targetId: 7n,
    readAt: null,
    createdAt: new Date('2026-11-05T01:00:00.000Z'),
    course,
    ...over,
  };
}

describe('NotificationService', () => {
  let prisma: any;
  let gateway: { emitToUser: ReturnType<typeof vi.fn> };
  let service: NotificationService;

  beforeEach(() => {
    prisma = {
      notification: {
        createManyAndReturn: vi.fn().mockResolvedValue([]),
        findMany: vi.fn().mockResolvedValue([]),
        findFirst: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn().mockResolvedValue(3),
        groupBy: vi.fn().mockResolvedValue([]),
      },
      enrollment: { findMany: vi.fn().mockResolvedValue([]) },
      assignment: { findMany: vi.fn().mockResolvedValue([]) },
      quiz: { findMany: vi.fn().mockResolvedValue([]) },
      lesson: { findMany: vi.fn().mockResolvedValue([]) },
      calendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
      course: { findMany: vi.fn().mockResolvedValue([]) },
    };
    gateway = { emitToUser: vi.fn() };
    service = new NotificationService(
      prisma as unknown as PrismaService,
      gateway as unknown as NotificationGateway,
    );
  });

  describe('createMany', () => {
    const input = {
      recipientIds: [20n, 21n, 20n],
      eventKey: buildNotificationEventKey('assignment:new:7'),
      type: NotificationType.ASSIGNMENT_NEW,
      title: 'Bài tập mới: Lab 1',
      message: 'Hạn nộp',
      targetType: 'ASSIGNMENT' as const,
      targetId: 7n,
      courseId: 1n,
    };

    it('lưu một bản cho mỗi người nhận (bỏ trùng), skipDuplicates theo eventKey, rồi đẩy realtime bản mới', async () => {
      prisma.notification.createManyAndReturn.mockResolvedValue([row(), row({ id: 101n, recipientId: 21n })]);

      const created = await service.createMany(input);

      expect(created).toBe(2);
      const arg = prisma.notification.createManyAndReturn.mock.calls[0][0];
      expect(arg.skipDuplicates).toBe(true);
      expect(arg.data.map((d: { recipientId: bigint }) => d.recipientId)).toEqual([20n, 21n]);
      expect(arg.data[0]).toMatchObject({ courseId: 1n, eventKey: input.eventKey, targetType: 'ASSIGNMENT' });
      expect(gateway.emitToUser).toHaveBeenCalledTimes(2);
      expect(gateway.emitToUser).toHaveBeenCalledWith(
        20n,
        NotificationSocketEvent.NEW,
        expect.objectContaining({ id: '100', targetId: '7', isRead: false, targetAvailable: true }),
      );
    });

    it('gửi lại cùng sự kiện: DB bỏ qua bản trùng → không đẩy realtime lần nữa', async () => {
      prisma.notification.createManyAndReturn.mockResolvedValue([]);
      expect(await service.createMany(input)).toBe(0);
      expect(gateway.emitToUser).not.toHaveBeenCalled();
    });

    it('đích COURSE không truyền courseId → courseId lấy theo targetId', async () => {
      await service.createMany({ ...input, courseId: undefined, targetType: 'COURSE', targetId: 9n });
      expect(prisma.notification.createManyAndReturn.mock.calls[0][0].data[0].courseId).toBe(9n);
    });

    it('cắt tiêu đề / nội dung quá dài', async () => {
      await service.createMany({ ...input, title: 'a'.repeat(400), message: 'b'.repeat(900) });
      const data = prisma.notification.createManyAndReturn.mock.calls[0][0].data[0];
      expect(data.title).toHaveLength(255);
      expect(data.title.endsWith('…')).toBe(true);
      expect(data.message).toHaveLength(500);
    });

    it('không có người nhận → không chạm DB', async () => {
      expect(await service.createMany({ ...input, recipientIds: [] })).toBe(0);
      expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    });

    it('lỗi DB không ném ra ngoài — thao tác nghiệp vụ gọi tới không bị hỏng (sau khi đã thử lại hết lượt)', async () => {
      service.retryDelaysMs = [0, 0];
      prisma.notification.createManyAndReturn.mockRejectedValue(new Error('db down'));
      await expect(service.createMany(input)).resolves.toBe(0);
      expect(prisma.notification.createManyAndReturn).toHaveBeenCalledTimes(3);
    });

    it('CS-34: lỗi thoáng qua → thử lại và tạo được ở lần sau', async () => {
      service.retryDelaysMs = [0, 0];
      prisma.notification.createManyAndReturn
        .mockRejectedValueOnce(new Error('connection reset'))
        .mockResolvedValueOnce([row()]);
      await expect(service.createMany(input)).resolves.toBe(1);
      expect(prisma.notification.createManyAndReturn).toHaveBeenCalledTimes(2);
      expect(gateway.emitToUser).toHaveBeenCalledTimes(1);
    });

    it('CS-34: lỗi dữ liệu (khóa ngoại) không thử lại vô ích', async () => {
      service.retryDelaysMs = [0, 0];
      prisma.notification.createManyAndReturn.mockRejectedValue(Object.assign(new Error('fk'), { code: 'P2003' }));
      await expect(service.createMany(input)).resolves.toBe(0);
      expect(prisma.notification.createManyAndReturn).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateContent / retract (nội dung nguồn bị sửa / hủy)', () => {
    it('updateContent: chỉ sửa bản có nội dung khác, giữ trạng thái đọc, đếm chưa đọc cả lớp bằng 1 truy vấn', async () => {
      prisma.notification.findMany.mockResolvedValue([{ recipientId: 20n }, { recipientId: 21n }]);
      prisma.notification.updateMany.mockResolvedValue({ count: 2 });
      prisma.notification.groupBy.mockResolvedValue([{ recipientId: 20n, _count: { _all: 3 } }]);

      expect(await service.updateContent('k1', { title: 'Thông báo lớp: Mới', message: 'Nội dung mới' })).toBe(2);
      const where = {
        eventKey: 'k1',
        OR: [{ title: { not: 'Thông báo lớp: Mới' } }, { message: { not: 'Nội dung mới' } }],
      };
      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where,
        data: { title: 'Thông báo lớp: Mới', message: 'Nội dung mới' },
      });
      expect(prisma.notification.groupBy).toHaveBeenCalledTimes(1);
      expect(prisma.notification.count).not.toHaveBeenCalled();
      expect(gateway.emitToUser).toHaveBeenCalledWith(20n, NotificationSocketEvent.SYNC, { unreadCount: 3, changed: true });
      expect(gateway.emitToUser).toHaveBeenCalledWith(21n, NotificationSocketEvent.SYNC, { unreadCount: 0, changed: true });
    });

    it('updateContent: học viên đã bị gỡ khỏi khóa học không nhận nội dung mới', async () => {
      prisma.notification.findFirst.mockResolvedValue({ courseId: 5n });
      prisma.enrollment.findMany.mockResolvedValue([{ studentId: 21n }]);
      prisma.notification.findMany.mockResolvedValue([{ recipientId: 20n }]);
      prisma.notification.updateMany.mockResolvedValue({ count: 1 });
      prisma.notification.groupBy.mockResolvedValue([]);

      expect(await service.updateContent('k1', { title: 'Mới', message: 'Nội dung mới' })).toBe(1);
      expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
        where: { courseId: 5n, status: 'REMOVED' },
        select: { studentId: true },
      });
      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ eventKey: 'k1', recipientId: { notIn: [21n] } }),
        data: { title: 'Mới', message: 'Nội dung mới' },
      });
      expect(gateway.emitToUser).not.toHaveBeenCalledWith(21n, expect.anything(), expect.anything());
    });

    it('updateContent: nội dung không đổi → không ghi DB, không phát đồng bộ', async () => {
      prisma.notification.findMany.mockResolvedValue([]);
      expect(await service.updateContent('k1', { title: 't', message: 'm' })).toBe(0);
      expect(prisma.notification.updateMany).not.toHaveBeenCalled();
      expect(gateway.emitToUser).not.toHaveBeenCalled();
    });

    it('retract: xóa đúng thông báo điểm của một học viên cho một hoạt động', async () => {
      prisma.notification.findMany.mockResolvedValue([{ recipientId: 20n }]);
      prisma.notification.deleteMany.mockResolvedValue({ count: 2 });

      const n = await service.retract({ recipientId: 20n, type: NotificationType.GRADE_POSTED, targetType: 'ASSIGNMENT', targetId: 7n });

      expect(n).toBe(2);
      expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
        where: { recipientId: 20n, type: 'GRADE_POSTED', targetType: 'ASSIGNMENT', targetId: 7n },
      });
      expect(gateway.emitToUser).toHaveBeenCalledWith(20n, NotificationSocketEvent.SYNC, expect.objectContaining({ changed: true }));
    });

    it('retract theo khóa học: chỉ xóa thông báo của khóa cũ khi sự kiện chuyển khóa', async () => {
      prisma.notification.findMany.mockResolvedValue([{ recipientId: 20n }]);
      prisma.notification.deleteMany.mockResolvedValue({ count: 1 });
      await service.retract({ targetType: 'CALENDAR_EVENT', targetId: 9n, courseId: 1n });
      expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
        where: { courseId: 1n, targetType: 'CALENDAR_EVENT', targetId: 9n },
      });
    });

    it('disconnectUser ngắt mọi kết nối realtime của người dùng (đăng xuất)', () => {
      const withDisconnect = { ...gateway, disconnectUser: vi.fn() };
      const svc = new NotificationService(prisma as unknown as PrismaService, withDisconnect as unknown as NotificationGateway);
      svc.disconnectUser(20n);
      expect(withDisconnect.disconnectUser).toHaveBeenCalledWith(20n);
    });

    it('retract không có eventKey lẫn targetId → không xóa gì (chặn xóa diện rộng)', async () => {
      expect(await service.retract({ recipientId: 20n, type: NotificationType.GRADE_POSTED })).toBe(0);
      expect(prisma.notification.deleteMany).not.toHaveBeenCalled();
    });

    it('không có thông báo nào khớp → không ghi DB, không phát sự kiện', async () => {
      prisma.notification.findMany.mockResolvedValue([]);
      expect(await service.retractEvent('k-none')).toBe(0);
      expect(prisma.notification.deleteMany).not.toHaveBeenCalled();
      expect(gateway.emitToUser).not.toHaveBeenCalled();
    });

    it('lỗi DB không ném ra ngoài', async () => {
      prisma.notification.findMany.mockRejectedValue(new Error('db down'));
      await expect(service.retractEvent('k1')).resolves.toBe(0);
      await expect(service.updateContent('k1', { title: 't', message: 'm' })).resolves.toBe(0);
    });
  });

  it('notifyCourseStudents gửi cho mọi enrollment ACTIVE của khóa học', async () => {
    prisma.enrollment.findMany.mockResolvedValue([{ studentId: 20n }, { studentId: 21n }]);
    await service.notifyCourseStudents(1n, {
      eventKey: 'k',
      type: NotificationType.QUIZ_NEW,
      title: 't',
      message: 'm',
    });
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
      where: { courseId: 1n, status: 'ACTIVE' },
      select: { studentId: true },
    });
    const data = prisma.notification.createManyAndReturn.mock.calls[0][0].data;
    expect(data.map((d: { recipientId: bigint }) => d.recipientId)).toEqual([20n, 21n]);
    expect(data[0].courseId).toBe(1n);
  });

  describe('list', () => {
    it('chỉ lấy thông báo của chính người xem, lọc chưa đọc / loại / khóa học, phân trang theo con trỏ', async () => {
      prisma.notification.findMany.mockResolvedValue([row({ id: 30n }), row({ id: 29n }), row({ id: 28n })]);
      prisma.assignment.findMany.mockResolvedValue([{ id: 7n }]);
      prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n }]);

      const res = await service.list(student, {
        status: 'unread',
        type: NotificationType.ASSIGNMENT_NEW,
        courseId: '1',
        before: '31',
        limit: 2,
      });

      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { recipientId: 20n, readAt: null, type: 'ASSIGNMENT_NEW', courseId: 1n, id: { lt: 31n } },
          orderBy: { id: 'desc' },
          take: 3,
        }),
      );
      expect(res.items.map((i) => i.id)).toEqual(['30', '29']);
      // NC-A2: { items, meta } + con trỏ; tổng đếm theo bộ lọc (không theo con trỏ)
      expect(res.meta).toEqual({ total: 3, page: 2, limit: 2, totalPages: 2, nextCursor: '29' });
      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { recipientId: 20n, readAt: null, type: 'ASSIGNMENT_NEW', courseId: 1n },
      });
      expect(res.unreadCount).toBe(3);
      expect(res.items.every((i) => i.targetAvailable)).toBe(true);
    });

    it('BR-EDU-142: đích đã bị xóa / ẩn hoặc học viên rời khóa học → targetAvailable=false', async () => {
      prisma.notification.findMany.mockResolvedValue([
        row({ id: 3n, targetId: 7n }), // bài tập còn
        row({ id: 2n, targetId: 8n }), // bài tập đã xóa / về nháp
        row({ id: 1n, courseId: 2n, targetType: 'COURSE', targetId: 2n }), // đã rời khóa học 2
      ]);
      prisma.assignment.findMany.mockResolvedValue([{ id: 7n }]);
      prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n }]);

      const res = await service.list(student, {});

      expect(prisma.assignment.findMany).toHaveBeenCalledWith({
        // NC-A5: bài tập / chủ đề trong thùng rác coi như không còn
        where: { id: { in: [7n, 8n] }, deletedAt: null, module: { deletedAt: null }, status: { in: ['PUBLISHED', 'CLOSED'] } },
        select: { id: true },
      });
      expect(res.items.map((i) => [i.id, i.targetAvailable])).toEqual([
        ['3', true],
        ['2', false],
        ['1', false],
      ]);
    });

    it('sự kiện chuyển sang khóa khác / thành lịch cá nhân → thông báo của khóa cũ không còn mở được', async () => {
      prisma.notification.findMany.mockResolvedValue([
        row({ id: 6n, type: NotificationType.EVENT_NEW, targetType: 'CALENDAR_EVENT', targetId: 9n }),
        row({ id: 5n, type: NotificationType.EVENT_NEW, targetType: 'CALENDAR_EVENT', targetId: 10n }),
      ]);
      prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n }]);
      // #9 vẫn thuộc khóa 1; #10 đã chuyển sang khóa 2 (lịch cá nhân thì bị lọc bởi scope COURSE)
      prisma.calendarEvent.findMany.mockResolvedValue([
        { id: 9n, courseId: 1n },
        { id: 10n, courseId: 2n },
      ]);

      const res = await service.list(student, {});

      expect(prisma.calendarEvent.findMany).toHaveBeenCalledWith({
        where: { id: { in: [9n, 10n] }, scope: 'COURSE' },
        select: { id: true, courseId: true },
      });
      expect(res.items.map((i) => [i.id, i.targetAvailable])).toEqual([
        ['6', true],
        ['5', false],
      ]);
    });

    it('trùng số id giữa các bảng không làm nhầm: bài học #7 không được coi là bài tập #7', async () => {
      prisma.notification.findMany.mockResolvedValue([row({ id: 5n, targetType: 'LESSON', targetId: 7n })]);
      prisma.assignment.findMany.mockResolvedValue([{ id: 7n }]);
      prisma.lesson.findMany.mockResolvedValue([]);
      prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n }]);

      const res = await service.list(student, {});
      expect(res.items[0].targetAvailable).toBe(false);
    });

    it('CS-37: thông báo lớp trỏ tới đúng bài đăng; bài đã hủy → không còn mở được', async () => {
      prisma.announcement = { findMany: vi.fn().mockResolvedValue([{ id: 8n }]) };
      prisma.notification.findMany.mockResolvedValue([
        row({ id: 6n, type: NotificationType.ANNOUNCEMENT_NEW, targetType: 'ANNOUNCEMENT', targetId: 8n }),
        row({ id: 5n, type: NotificationType.ANNOUNCEMENT_NEW, targetType: 'ANNOUNCEMENT', targetId: 9n }),
      ]);
      prisma.enrollment.findMany.mockResolvedValue([{ courseId: 1n }]);

      const res = await service.list(student, {});
      expect(res.items.map((i) => i.targetAvailable)).toEqual([true, false]);
      expect(prisma.announcement.findMany).toHaveBeenCalledWith({
        where: { id: { in: [8n, 9n] }, status: 'ACTIVE' },
        select: { id: true },
      });
    });
  });

  it('NC-A2: phân trang theo số trang → skip theo trang, trang cuối không có con trỏ', async () => {
    prisma.notification.findMany.mockResolvedValue([row({ id: 5n })]);
    prisma.notification.count.mockResolvedValue(41);
    const res = await service.list(student, { page: 3 });
    expect(prisma.notification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { recipientId: 20n }, skip: 40, take: 21 }),
    );
    expect(res.meta).toEqual({ total: 41, page: 3, limit: 20, totalPages: 3, nextCursor: null });
  });

  describe('setRead / markAllRead / remove', () => {
    it('thông báo của người khác → 404 (BR-EDU-140)', async () => {
      prisma.notification.findFirst.mockResolvedValue(null);
      await expect(service.setRead(student, 100n, true)).rejects.toThrow(NotFoundException);
      expect(prisma.notification.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 100n, recipientId: 20n } }),
      );
    });

    it('đánh dấu đã đọc → cập nhật readAt và đồng bộ số chưa đọc sang tab khác', async () => {
      prisma.notification.findFirst.mockResolvedValue({ id: 100n, readAt: null });
      prisma.notification.update.mockResolvedValue(row({ readAt: new Date() }));
      prisma.notification.count.mockResolvedValue(2);

      const res = await service.setRead(student, 100n, true);

      expect(prisma.notification.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 100n }, data: { readAt: expect.any(Date) } }),
      );
      expect(res.isRead).toBe(true);
      expect(gateway.emitToUser).toHaveBeenCalledWith(20n, NotificationSocketEvent.SYNC, { unreadCount: 2 });
    });

    it('đã đọc rồi mà đánh dấu đọc lại → không ghi DB, không phát sự kiện', async () => {
      prisma.notification.findFirst.mockResolvedValue({ id: 100n, readAt: new Date() });
      prisma.notification.findUniqueOrThrow.mockResolvedValue(row({ readAt: new Date() }));

      await service.setRead(student, 100n, true);

      expect(prisma.notification.update).not.toHaveBeenCalled();
      expect(gateway.emitToUser).not.toHaveBeenCalled();
    });

    it('đánh dấu chưa đọc → readAt về null', async () => {
      prisma.notification.findFirst.mockResolvedValue({ id: 100n, readAt: new Date() });
      prisma.notification.update.mockResolvedValue(row());
      await service.setRead(student, 100n, false);
      expect(prisma.notification.update.mock.calls[0][0].data).toEqual({ readAt: null });
    });

    it('đọc tất cả: chỉ đổi readAt các bản chưa đọc của chính mình (BR-EDU-144)', async () => {
      prisma.notification.updateMany.mockResolvedValue({ count: 4 });
      prisma.notification.count.mockResolvedValue(0);

      expect(await service.markAllRead(student)).toEqual({ updated: 4, unreadCount: 0 });
      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { recipientId: 20n, readAt: null },
        data: { readAt: expect.any(Date) },
      });
      expect(gateway.emitToUser).toHaveBeenCalledWith(20n, NotificationSocketEvent.SYNC, { unreadCount: 0 });
    });

    it('gỡ thông báo không thuộc mình → 404', async () => {
      prisma.notification.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.remove(student, 5n)).rejects.toThrow(NotFoundException);
      expect(prisma.notification.deleteMany).toHaveBeenCalledWith({ where: { id: 5n, recipientId: 20n } });
    });
  });

  it('summary: gom theo loại và theo khóa học, khóa học mới nhất lên đầu', async () => {
    prisma.notification.count.mockResolvedValueOnce(5).mockResolvedValueOnce(2);
    prisma.notification.groupBy
      .mockResolvedValueOnce([{ type: 'ASSIGNMENT_NEW', _count: { _all: 3 } }])
      .mockResolvedValueOnce([{ type: 'ASSIGNMENT_NEW', _count: { _all: 2 } }])
      .mockResolvedValueOnce([
        { courseId: 1n, _count: { _all: 3 }, _max: { createdAt: new Date('2026-11-01') } },
        { courseId: 2n, _count: { _all: 2 }, _max: { createdAt: new Date('2026-11-04') } },
      ])
      .mockResolvedValueOnce([{ courseId: 1n, _count: { _all: 2 } }]);
    prisma.course.findMany.mockResolvedValue([course, { id: 2n, name: 'CSDL', courseCode: 'DB201' }]);

    const res = await service.summary(student);

    expect(res.total).toBe(5);
    expect(res.unreadCount).toBe(2);
    expect(res.byType).toEqual([{ type: 'ASSIGNMENT_NEW', count: 3, unreadCount: 2 }]);
    // CS-22: học viên không nhận mã khóa học, chỉ nhận tên
    expect(res.byCourse.map((c) => [c.course.name, c.course.courseCode, c.count, c.unreadCount])).toEqual([
      ['CSDL', null, 2, 0],
      ['Lập trình Web', null, 3, 2],
    ]);
  });

  it('summary: giáo viên phụ trách vẫn thấy mã khóa học (CS-22)', async () => {
    const teacher = { id: 99n, role: UserRole.TEACHER };
    prisma.notification.count.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    prisma.notification.groupBy
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ courseId: 1n, _count: { _all: 1 }, _max: { createdAt: new Date() } }])
      .mockResolvedValueOnce([]);
    prisma.course.findMany.mockResolvedValue([{ ...course, ownerId: 99n }]);

    const res = await service.summary(teacher);

    expect(res.byCourse[0].course.courseCode).toBe('WEB301');
  });
});

describe('buildNotificationEventKey', () => {
  it('tất định, đúng định dạng UUID và trùng khóa cũ của Announcement', () => {
    const key = buildNotificationEventKey('assignment:new:7');
    expect(key).toBe(buildNotificationEventKey('assignment:new:7'));
    expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(buildNotificationEventKey('assignment:new:8')).not.toBe(key);
    expect(buildAnnouncementEventKey(3n)).toBe(buildNotificationEventKey('announcement:new:3'));
  });
});
