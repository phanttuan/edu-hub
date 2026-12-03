import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotificationService, NotifyJobType } from './notification.service.js';
import type { NotificationGateway } from './notification.gateway.js';
import type { PrismaService } from '../../database/prisma.service.js';
import { PermanentJobError, type JobContext, type JobHandler, type JobQueue } from '../../common/jobs/job-queue.js';
import { NotificationType } from '../../generated/prisma/enums.js';
import { buildNotificationEventKey, NotificationSocketEvent } from './notification.constants.js';

/** NC-A3: thông báo cho nhiều người đi qua hàng đợi `notify` (outbox khi có tx), việc nền idempotent khi thử lại */
describe('NotificationService — hàng đợi notify (NC-A3)', () => {
  let prisma: any;
  let gateway: { emitToUser: ReturnType<typeof vi.fn> };
  let handlers: Map<string, JobHandler>;
  let jobs: { enqueue: ReturnType<typeof vi.fn>; registerHandler: ReturnType<typeof vi.fn> };
  let service: NotificationService;
  const tx = { marker: 'tx' } as never;
  const content = {
    eventKey: buildNotificationEventKey('announcement:new:5'),
    type: NotificationType.ANNOUNCEMENT_NEW,
    title: 'Thông báo lớp: Lịch học',
    message: 'Thứ hai',
    targetType: 'ANNOUNCEMENT' as const,
    targetId: 5n,
  };

  const ctx = (type: string, payload: Record<string, unknown>, attempt = 1): JobContext =>
    ({
      id: 1n,
      type,
      payload,
      attempt,
      maxAttempts: 3,
      createdBy: null,
      reportProgress: vi.fn(),
      isCancelled: vi.fn().mockResolvedValue(false),
    }) as unknown as JobContext;

  const created = (recipientId: bigint, id = recipientId + 1000n) => ({
    id,
    recipientId,
    courseId: 1n,
    eventKey: content.eventKey,
    type: content.type,
    title: content.title,
    message: content.message,
    targetType: 'ANNOUNCEMENT',
    targetId: 5n,
    readAt: null,
    createdAt: new Date('2026-11-30T01:00:00.000Z'),
    course: { id: 1n, name: 'Web', courseCode: 'WEB', ownerId: 10n },
  });

  beforeEach(() => {
    prisma = {
      notification: { createManyAndReturn: vi.fn().mockResolvedValue([]) },
      enrollment: { findMany: vi.fn().mockResolvedValue([{ studentId: 20n }, { studentId: 21n }]) },
      course: { findUnique: vi.fn().mockResolvedValue({ ownerId: 10n }) },
      announcement: { count: vi.fn().mockResolvedValue(1) },
      calendarEvent: { count: vi.fn().mockResolvedValue(1) },
    };
    gateway = { emitToUser: vi.fn() };
    handlers = new Map();
    jobs = {
      enqueue: vi.fn().mockResolvedValue({ id: 9n, created: true }),
      registerHandler: vi.fn((type: string, h: JobHandler) => handlers.set(type, h)),
    };
    service = new NotificationService(
      prisma as unknown as PrismaService,
      gateway as unknown as NotificationGateway,
      undefined,
      jobs as unknown as JobQueue,
    );
    service.retryDelaysMs = [0, 0];
    service.onModuleInit();
  });

  it('đăng ký handler cho mọi loại việc notify.*', () => {
    expect([...handlers.keys()].sort()).toEqual(
      [NotifyJobType.COURSE_OWNER, NotifyJobType.COURSE_STUDENTS, NotifyJobType.DELIVER].sort(),
    );
  });

  it('notifyCourseStudents trong tx → ghi việc vào CÙNG giao dịch (outbox), khóa chống trùng theo sự kiện; không ghi thông báo ngay', async () => {
    await expect(service.notifyCourseStudents(1n, content, tx)).resolves.toBe(0);
    expect(jobs.enqueue).toHaveBeenCalledWith(
      {
        queue: 'notify',
        type: NotifyJobType.COURSE_STUDENTS,
        payload: {
          eventKey: content.eventKey,
          type: content.type,
          title: content.title,
          message: content.message,
          targetType: 'ANNOUNCEMENT',
          targetId: '5',
          courseId: '1',
        },
        dedupeKey: `${NotifyJobType.COURSE_STUDENTS}:1:${content.eventKey}`,
      },
      tx,
    );
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('trong tx mà xếp hàng lỗi → ném lỗi để giao dịch nghiệp vụ hủy', async () => {
    jobs.enqueue.mockRejectedValue(new Error('db down'));
    await expect(service.notifyCourseStudents(1n, content, tx)).rejects.toThrow('db down');
  });

  it('ngoài giao dịch: xếp hàng không kèm khóa chống trùng; xếp hàng lỗi → gửi đồng bộ thay thế', async () => {
    await service.notifyCourseStudents(1n, content);
    expect(jobs.enqueue.mock.calls[0][0].dedupeKey).toBeUndefined();
    expect(jobs.enqueue.mock.calls[0][1]).toBeUndefined();

    jobs.enqueue.mockRejectedValueOnce(new Error('db down'));
    prisma.notification.createManyAndReturn.mockResolvedValue([created(20n), created(21n)]);
    await expect(service.notifyCourseStudents(1n, content)).resolves.toBe(2);
  });

  it('createMany: nhiều người nhận → notify.deliver; MỘT người nhận không có tx → ghi ngay như trước', async () => {
    await expect(service.createMany({ ...content, courseId: 1n, recipientIds: [20n, 21n, 20n] })).resolves.toBe(0);
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        type: NotifyJobType.DELIVER,
        payload: expect.objectContaining({ recipientIds: ['20', '21'], courseId: '1' }),
      }),
    );

    jobs.enqueue.mockClear();
    prisma.notification.createManyAndReturn.mockResolvedValue([created(20n)]);
    await expect(service.createMany({ ...content, courseId: 1n, recipientIds: [20n] })).resolves.toBe(1);
    expect(jobs.enqueue).not.toHaveBeenCalled();
  });

  it('notifyCourseOwner: không có tx → ghi ngay (giữ giá trị trả về); có tx → notify.course-owner trong giao dịch', async () => {
    prisma.notification.createManyAndReturn.mockResolvedValue([created(10n)]);
    await expect(service.notifyCourseOwner(1n, content)).resolves.toBe(1);
    expect(jobs.enqueue).not.toHaveBeenCalled();

    await expect(service.notifyCourseOwner(1n, content, tx)).resolves.toBe(0);
    expect(jobs.enqueue).toHaveBeenCalledWith(expect.objectContaining({ type: NotifyJobType.COURSE_OWNER }), tx);
  });

  it('notifyScheduleChanged chuyển tiếp tx', async () => {
    await service.notifyScheduleChanged(
      { courseId: 1n, targetType: 'ASSIGNMENT', targetId: 7n, changeKey: 'due:x', title: 't', message: 'm' },
      tx,
    );
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ type: NotifyJobType.COURSE_STUDENTS, payload: expect.objectContaining({ type: 'ACTIVITY_UPDATED' }) }),
      tx,
    );
  });

  describe('handler', () => {
    const payload = {
      eventKey: content.eventKey,
      type: content.type,
      title: content.title,
      message: content.message,
      targetType: 'ANNOUNCEMENT',
      targetId: '5',
      courseId: '1',
    };

    it('notify.course-students: lấy học viên ACTIVE lúc chạy, ghi theo lô với skipDuplicates, đẩy realtime bản mới', async () => {
      prisma.notification.createManyAndReturn.mockResolvedValue([created(20n), created(21n)]);
      const result = await handlers.get(NotifyJobType.COURSE_STUDENTS)!(ctx(NotifyJobType.COURSE_STUDENTS, payload));
      expect(result).toEqual({ recipients: 2, created: 2 });
      expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
        where: { courseId: 1n, status: 'ACTIVE' },
        select: { studentId: true },
      });
      const args = prisma.notification.createManyAndReturn.mock.calls[0][0];
      expect(args.skipDuplicates).toBe(true);
      expect(args.data.map((d: { recipientId: bigint }) => d.recipientId)).toEqual([20n, 21n]);
      expect(args.data[0]).toMatchObject({ courseId: 1n, targetId: 5n, eventKey: content.eventKey });
      expect(gateway.emitToUser).toHaveBeenCalledWith(20n, NotificationSocketEvent.NEW, expect.objectContaining({ id: '1020' }));
    });

    it('thử lại sau khi đã phát một phần: chỉ tạo + đẩy phần còn thiếu (không trùng thông báo)', async () => {
      // Lần trước đã tạo cho học viên 20 → skipDuplicates chỉ trả bản mới của học viên 21
      prisma.notification.createManyAndReturn.mockResolvedValue([created(21n)]);
      const result = await handlers.get(NotifyJobType.COURSE_STUDENTS)!(ctx(NotifyJobType.COURSE_STUDENTS, payload, 2));
      expect(result).toEqual({ recipients: 2, created: 1 });
      expect(gateway.emitToUser).toHaveBeenCalledTimes(1);
      expect(gateway.emitToUser).toHaveBeenCalledWith(21n, NotificationSocketEvent.NEW, expect.anything());
    });

    it('lớp đông → chia lô 1.000 người nhận mỗi câu lệnh', async () => {
      prisma.enrollment.findMany.mockResolvedValue(Array.from({ length: 2_500 }, (_, i) => ({ studentId: BigInt(i + 1) })));
      await handlers.get(NotifyJobType.COURSE_STUDENTS)!(ctx(NotifyJobType.COURSE_STUDENTS, payload));
      expect(prisma.notification.createManyAndReturn.mock.calls.map((c: any[]) => c[0].data.length)).toEqual([1_000, 1_000, 500]);
    });

    it('lỗi DB thoáng qua → ném lỗi để hàng đợi thử lại; lỗi dữ liệu → PermanentJobError (không thử lại)', async () => {
      prisma.notification.createManyAndReturn.mockRejectedValueOnce(new Error('connection reset'));
      await expect(handlers.get(NotifyJobType.DELIVER)!(ctx(NotifyJobType.DELIVER, { ...payload, recipientIds: ['20'] }))).rejects.toThrow(
        'connection reset',
      );
      prisma.notification.createManyAndReturn.mockRejectedValueOnce(Object.assign(new Error('fk'), { code: 'P2003' }));
      await expect(
        handlers.get(NotifyJobType.DELIVER)!(ctx(NotifyJobType.DELIVER, { ...payload, recipientIds: ['20'] })),
      ).rejects.toBeInstanceOf(PermanentJobError);
    });

    it('đích đã bị hủy / xóa trong lúc chờ (thông báo đã thu hồi) → không phát thông báo "ma"', async () => {
      prisma.announcement.count.mockResolvedValue(0);
      await expect(handlers.get(NotifyJobType.COURSE_STUDENTS)!(ctx(NotifyJobType.COURSE_STUDENTS, payload))).resolves.toEqual({
        skipped: 'target-gone',
      });
      expect(prisma.announcement.count).toHaveBeenCalledWith({ where: { id: 5n, status: 'ACTIVE' } });
      expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();

      // Sự kiện lịch chuyển sang khóa khác → kiểm tra đúng khóa học của thông báo
      await handlers.get(NotifyJobType.COURSE_STUDENTS)!(
        ctx(NotifyJobType.COURSE_STUDENTS, { ...payload, targetType: 'CALENDAR_EVENT', targetId: '300' }),
      );
      expect(prisma.calendarEvent.count).toHaveBeenCalledWith({ where: { id: 300n, scope: 'COURSE', courseId: 1n } });

      // Thông báo không có đích ("Sự kiện đã hủy") luôn được phát
      prisma.notification.createManyAndReturn.mockResolvedValue([created(20n)]);
      await expect(
        handlers.get(NotifyJobType.COURSE_STUDENTS)!(ctx(NotifyJobType.COURSE_STUDENTS, { ...payload, targetType: null, targetId: null })),
      ).resolves.toMatchObject({ created: 1 });
    });

    it('notify.course-owner: khóa học đã bị xóa → kết thúc, không tạo gì', async () => {
      prisma.course.findUnique.mockResolvedValue(null);
      await expect(handlers.get(NotifyJobType.COURSE_OWNER)!(ctx(NotifyJobType.COURSE_OWNER, payload))).resolves.toEqual({ created: 0 });
      expect(prisma.notification.createManyAndReturn).not.toHaveBeenCalled();
    });
  });
});
