import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import {
  CalendarEventScope,
  CalendarItemType,
  CourseStatus,
  EnrollmentStatus,
  EventSource,
  UserRole,
} from '../../generated/prisma/enums.js';
import { CalendarService } from './calendar.service.js';
import type { NotificationService } from '../notification/notification.service.js';

describe('CalendarService (Jira 135 Course Events & Jira 138 Personal Events)', () => {
  let service: CalendarService;
  let prisma: any;

  const teacherOwner = { id: 10n, role: UserRole.TEACHER };
  const otherTeacher = { id: 99n, role: UserRole.TEACHER };
  const studentMember = { id: 50n, role: UserRole.STUDENT };
  const otherStudent = { id: 51n, role: UserRole.STUDENT };

  beforeEach(() => {
    prisma = {
      course: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
      },
      enrollment: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
      },
      calendarEvent: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      // Giao dịch giả: tx chính là prisma giả
      $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    service = new CalendarService(prisma);
    // Mốc "hiện tại" cố định trước các sự kiện trong test (chỉ giả Date, không giả bộ hẹn giờ)
    vi.useFakeTimers({ toFake: ['Date'] }).setSystemTime(new Date('2026-10-01T00:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());

  describe('Jira 135: Course Event Creation & Duration Rules', () => {
    it('creates a COURSE event when teacher owns an ACTIVE course and sets endAt = startAt when withoutDuration is true', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Lập trình Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      const start = new Date('2026-10-28T09:00:00.000Z');
      prisma.calendarEvent.create.mockImplementation(async ({ data }: any) => ({
        id: 100n,
        ...data,
        course: { id: 1n, name: 'Lập trình Web', courseCode: 'WEB301' },
        tagCourse: null,
        createdAt: start,
        updatedAt: start,
      }));

      const res = await service.createEvent(teacherOwner, {
        title: 'Họp lớp đầu kỳ',
        scope: CalendarEventScope.COURSE,
        courseId: '1',
        startAt: '2026-10-28T09:00:00.000Z',
        withoutDuration: true,
        location: 'Phòng A101',
      });

      expect(prisma.calendarEvent.create).toHaveBeenCalledOnce();
      expect(res.scope).toBe(CalendarEventScope.COURSE);
      expect(res.courseId).toBe('1');
      expect(res.tagCourseId).toBeNull();
      expect(res.startAt.toISOString()).toBe('2026-10-28T09:00:00.000Z');
      expect(res.endAt.toISOString()).toBe('2026-10-28T09:00:00.000Z');
    });

    it('sự kiện khóa học → báo EVENT_NEW cho học viên; sự kiện cá nhân thì không', async () => {
      const notifications = { notifyCourseStudents: vi.fn().mockResolvedValue(2) };
      const withNotifications = new CalendarService(prisma, notifications as unknown as NotificationService);
      prisma.course.findUnique.mockResolvedValue({ id: 1n, ownerId: 10n, status: CourseStatus.ACTIVE });
      prisma.calendarEvent.create.mockImplementation(async ({ data }: any) => ({
        id: 100n,
        ...data,
        course: { id: 1n, name: 'Lập trình Web', courseCode: 'WEB301' },
        tagCourse: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      await withNotifications.createEvent(teacherOwner, {
        title: 'Họp lớp đầu kỳ',
        scope: CalendarEventScope.COURSE,
        courseId: '1',
        startAt: '2026-10-28T09:00:00.000Z',
        withoutDuration: true,
        location: 'Phòng A101',
      });
      expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(
        1n,
        expect.objectContaining({
          type: 'EVENT_NEW',
          title: 'Sự kiện mới: Họp lớp đầu kỳ',
          message: 'Thứ Tư 28/10/2026 · 16:00 (GMT+7) · Địa điểm: Phòng A101',
          targetType: 'CALENDAR_EVENT',
          targetId: 100n,
        }),
        prisma, // NC-A3: xếp hàng trong CÙNG giao dịch tạo sự kiện (outbox)
      );
      expect(prisma.$transaction).toHaveBeenCalledOnce();

      notifications.notifyCourseStudents.mockClear();
      await withNotifications.createEvent(teacherOwner, {
        title: 'Việc riêng',
        scope: CalendarEventScope.PERSONAL,
        startAt: '2026-10-28T09:00:00.000Z',
        withoutDuration: true,
      });
      expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    });

    it('CS-37: tạo sự kiện khóa học đã kết thúc (ghi bù) → không gửi "Sự kiện mới"', async () => {
      vi.setSystemTime(new Date('2026-11-01T00:00:00.000Z'));
      const notifications = { notifyCourseStudents: vi.fn().mockResolvedValue(2) };
      const withNotifications = new CalendarService(prisma, notifications as unknown as NotificationService);
      prisma.course.findUnique.mockResolvedValue({ id: 1n, ownerId: 10n, status: CourseStatus.ACTIVE });
      prisma.calendarEvent.create.mockImplementation(async ({ data }: any) => ({
        id: 101n,
        ...data,
        course: { id: 1n, name: 'Lập trình Web', courseCode: 'WEB301' },
        tagCourse: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));
      await withNotifications.createEvent(teacherOwner, {
        title: 'Buổi học bù đã dạy',
        scope: CalendarEventScope.COURSE,
        courseId: '1',
        startAt: '2026-10-28T09:00:00.000Z',
        durationMinutes: 90,
      });
      expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    });

    it('NC-B23: tạo / sửa lịch → làm mới đệm trang tổng quan của chính người thao tác', async () => {
      const cache = { bumpVersion: vi.fn() };
      const withCache = new CalendarService(prisma, undefined, undefined, cache as never);
      prisma.calendarEvent.create.mockImplementation(async ({ data }: any) => ({ id: 5n, ...data, course: null, tagCourse: null }));
      await withCache.createEvent(studentMember, {
        title: 'Tự học',
        scope: CalendarEventScope.PERSONAL,
        startAt: '2026-10-28T09:00:00.000Z',
        withoutDuration: true,
      });
      expect(cache.bumpVersion).toHaveBeenCalledWith('dashboard:user:50');
      // Lịch cá nhân không có thông báo → không mở giao dịch
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('CS-37: quá trần số sự kiện → báo lỗi rõ ràng thay vì cắt im lặng', async () => {
      prisma.course.findMany.mockResolvedValue([]);
      prisma.calendarEvent.findMany.mockResolvedValue(Array.from({ length: 2001 }, (_, i) => ({ id: BigInt(i + 1) })));
      await expect(
        service.listEvents(teacherOwner, { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' }),
      ).rejects.toThrow(/sự kiện/);
    });

    it('getEvent: học viên đang học xem được sự kiện khóa học; người ngoài / lịch cá nhân người khác → 404', async () => {
      const base = {
        id: 100n,
        courseId: 1n,
        tagCourseId: null,
        createdBy: 10n,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: 'Seminar',
        description: null,
        location: null,
        isCompleted: false,
        startAt: new Date('2026-11-07T01:00:00.000Z'),
        endAt: new Date('2026-11-07T03:00:00.000Z'),
        sourceType: EventSource.MANUAL,
        sourceId: null,
        linkedLessonId: null,
        linkedAssignmentId: null,
        linkedQuizId: null,
        course: { id: 1n, name: 'Web', courseCode: 'WEB301', ownerId: 10n, status: CourseStatus.ACTIVE },
        tagCourse: null,
        linkedLesson: null,
        linkedAssignment: null,
        linkedQuiz: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      prisma.calendarEvent.findUnique.mockResolvedValue(base);

      prisma.enrollment.findUnique.mockResolvedValueOnce({ status: EnrollmentStatus.ACTIVE });
      expect((await service.getEvent(studentMember, 100n)).title).toBe('Seminar');

      prisma.enrollment.findUnique.mockResolvedValueOnce(null);
      await expect(service.getEvent(otherStudent, 100n)).rejects.toThrow(NotFoundException);
      await expect(service.getEvent(otherTeacher, 100n)).rejects.toThrow(NotFoundException);
      expect((await service.getEvent(teacherOwner, 100n)).id).toBe('100');

      prisma.calendarEvent.findUnique.mockResolvedValue({ ...base, scope: CalendarEventScope.PERSONAL, courseId: null, course: null, createdBy: 50n });
      await expect(service.getEvent(otherStudent, 100n)).rejects.toThrow(NotFoundException);

      // Khóa đã lưu trữ: lịch học viên không hiện sự kiện → mở theo id cũng 404 cho khớp; giáo viên vẫn xem được
      prisma.calendarEvent.findUnique.mockResolvedValue({ ...base, course: { ...base.course, status: CourseStatus.ARCHIVED } });
      prisma.enrollment.findUnique.mockResolvedValue({ status: EnrollmentStatus.ACTIVE });
      await expect(service.getEvent(studentMember, 100n)).rejects.toThrow(NotFoundException);
      expect((await service.getEvent(teacherOwner, 100n)).id).toBe('100');
    });

    describe('updateEvent: đổi phạm vi / khóa học → đồng bộ thông báo', () => {
      const base = {
        id: 300n,
        courseId: 1n,
        tagCourseId: null,
        createdBy: 10n,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: 'Seminar',
        description: null,
        location: null,
        isCompleted: false,
        startAt: new Date('2026-11-20T02:00:00.000Z'),
        endAt: new Date('2026-11-20T04:00:00.000Z'),
        sourceType: EventSource.MANUAL,
        sourceId: null,
        linkedLessonId: null,
        linkedAssignmentId: null,
        linkedQuizId: null,
        course: { id: 1n, ownerId: 10n, name: 'Web', courseCode: 'WEB301', status: CourseStatus.ACTIVE },
      };
      let notifications: {
        notifyCourseStudents: ReturnType<typeof vi.fn>;
        notifyScheduleChanged: ReturnType<typeof vi.fn>;
        retract: ReturnType<typeof vi.fn>;
        updateContent: ReturnType<typeof vi.fn>;
      };
      let svc: CalendarService;

      beforeEach(() => {
        notifications = {
          notifyCourseStudents: vi.fn().mockResolvedValue(1),
          notifyScheduleChanged: vi.fn().mockResolvedValue(1),
          retract: vi.fn().mockResolvedValue(1),
          updateContent: vi.fn().mockResolvedValue(0),
        };
        svc = new CalendarService(prisma, notifications as unknown as NotificationService);
        prisma.course.findUnique.mockImplementation(async ({ where }: any) => ({ id: where.id, ownerId: 10n, status: CourseStatus.ACTIVE }));
        // Giống Prisma: trường không truyền (undefined) thì giữ giá trị cũ
        prisma.calendarEvent.update.mockImplementation(async ({ data }: any) => ({
          ...base,
          ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
          course: data.courseId ? { ...base.course, id: data.courseId } : null,
          tagCourse: null,
          linkedLesson: null,
          linkedAssignment: null,
          linkedQuiz: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }));
      });

      it('CS-31: đổi giờ trong cùng khóa → thông báo MỚI "đã thay đổi" + cập nhật nội dung thông báo cũ', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.updateEvent(teacherOwner, 300n, { startAt: '2026-11-21T02:00:00.000Z', durationMinutes: 60 });
        expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
        expect(notifications.retract).not.toHaveBeenCalled();
        expect(notifications.updateContent).toHaveBeenCalledWith(expect.any(String), {
          title: 'Sự kiện mới: Seminar',
          message: 'Thứ Bảy 21/11/2026 · 09:00 – 10:00 (GMT+7)',
        });
        expect(notifications.notifyScheduleChanged).toHaveBeenCalledWith({
          courseId: 1n,
          targetType: 'CALENDAR_EVENT',
          targetId: 300n,
          changeKey: '2026-11-21T02:00:00.000Z|2026-11-21T03:00:00.000Z|',
          title: 'Sự kiện đã thay đổi: Seminar',
          message: expect.stringContaining('Thời gian mới: Thứ Bảy 21/11/2026 · 09:00 – 10:00 (GMT+7)'),
        });
      });

      it('CS-31: chỉ đổi tiêu đề / mô tả → sửa ngầm, không gửi thông báo mới', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.updateEvent(teacherOwner, 300n, { title: 'Seminar khoa học', description: '<p>Mới</p>' });
        expect(notifications.updateContent).toHaveBeenCalled();
        expect(notifications.notifyScheduleChanged).not.toHaveBeenCalled();
        expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
      });

      it('CS-31: đổi địa điểm → thông báo "đã thay đổi" ghi địa điểm mới', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.updateEvent(teacherOwner, 300n, { location: 'B2-201' });
        expect(notifications.notifyScheduleChanged).toHaveBeenCalledWith(
          expect.objectContaining({ message: expect.stringContaining('Địa điểm mới: B2-201') }),
        );
      });

      it('lịch cá nhân → sự kiện khóa học: báo cho học viên khóa đó', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue({ ...base, scope: CalendarEventScope.PERSONAL, courseId: null, course: null });
        await svc.updateEvent(teacherOwner, 300n, { scope: CalendarEventScope.COURSE, courseId: '1' });
        expect(notifications.retract).not.toHaveBeenCalled();
        expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(1n, expect.objectContaining({ type: 'EVENT_NEW', targetId: 300n }));
      });

      it('chuyển sang khóa khác: thu hồi thông báo khóa cũ, báo cho khóa mới', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.updateEvent(teacherOwner, 300n, { courseId: '2' });
        expect(notifications.retract).toHaveBeenCalledWith({ targetType: 'CALENDAR_EVENT', targetId: 300n, courseId: 1n });
        expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(2n, expect.objectContaining({ type: 'EVENT_NEW' }));
      });

      it('sự kiện khóa học chưa diễn ra → lịch cá nhân: thu hồi, học viên khóa cũ nhận "đã hủy"', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.updateEvent(teacherOwner, 300n, { scope: CalendarEventScope.PERSONAL });
        expect(notifications.retract).toHaveBeenCalledWith({ targetType: 'CALENDAR_EVENT', targetId: 300n, courseId: 1n });
        expect(notifications.notifyCourseStudents).toHaveBeenCalledTimes(1);
        expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(1n, expect.objectContaining({ type: 'EVENT_CANCELLED' }));
      });

      it('CS-31: xóa sự kiện chưa diễn ra → thu hồi thông báo cũ và gửi "Sự kiện đã bị hủy"', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.deleteEvent(teacherOwner, 300n);
        expect(prisma.calendarEvent.delete).toHaveBeenCalledWith({ where: { id: 300n } });
        expect(notifications.retract).toHaveBeenCalledWith({ targetType: 'CALENDAR_EVENT', targetId: 300n, courseId: 1n });
        expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(
          1n,
          expect.objectContaining({ type: 'EVENT_CANCELLED', title: 'Sự kiện đã bị hủy: Seminar', targetType: null }),
        );
      });

      it('xóa sự kiện đã diễn ra → chỉ thu hồi, không báo hủy', async () => {
        vi.setSystemTime(new Date('2026-12-01T00:00:00.000Z'));
        prisma.calendarEvent.findUnique.mockResolvedValue(base);
        await svc.deleteEvent(teacherOwner, 300n);
        expect(notifications.retract).toHaveBeenCalled();
        expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
      });

      it('sự kiện khóa học do người khác tạo: chủ khóa học vẫn xóa được, admin thì không', async () => {
        prisma.calendarEvent.findUnique.mockResolvedValue({ ...base, createdBy: 1n });
        await expect(svc.deleteEvent(teacherOwner, 300n)).resolves.toMatchObject({ deleted: true });
        // Quản trị viên chỉ được xem
        await expect(svc.deleteEvent({ id: 1n, role: UserRole.ADMIN }, 300n)).rejects.toThrow(/chỉ có quyền xem/);
        await expect(svc.deleteEvent(otherTeacher, 300n)).rejects.toThrow(/không có quyền/);
      });
    });

    it('computes endAt from durationMinutes when provided', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Lập trình Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });
      prisma.calendarEvent.create.mockImplementation(async ({ data }: any) => ({
        id: 101n,
        ...data,
        course: { id: 1n, name: 'Lập trình Web', courseCode: 'WEB301' },
        tagCourse: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const res = await service.createEvent(teacherOwner, {
        title: 'Phụ đạo 90 phút',
        scope: CalendarEventScope.COURSE,
        courseId: '1',
        startAt: '2026-10-28T09:00:00.000Z',
        durationMinutes: 90,
      });

      expect(res.endAt.toISOString()).toBe('2026-10-28T10:30:00.000Z');
    });

    it('rejects when endAt is earlier than startAt (BR-EDU-149)', async () => {
      await expect(
        service.createEvent(teacherOwner, {
          title: 'Sự kiện lỗi giờ',
          scope: CalendarEventScope.PERSONAL,
          startAt: '2026-10-28T10:00:00.000Z',
          endAt: '2026-10-28T09:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('forbids STUDENT or non-owner TEACHER from creating a COURSE event', async () => {
      await expect(
        service.createEvent(studentMember, {
          title: 'SV cố tạo event khóa học',
          scope: CalendarEventScope.COURSE,
          courseId: '1',
          startAt: '2026-10-28T09:00:00.000Z',
        }),
      ).rejects.toThrow(ForbiddenException);

      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Lập trình Web',
        courseCode: 'WEB301',
        status: CourseStatus.ACTIVE,
      });

      await expect(
        service.createEvent(otherTeacher, {
          title: 'GV khác cố tạo event khóa học',
          scope: CalendarEventScope.COURSE,
          courseId: '1',
          startAt: '2026-10-28T09:00:00.000Z',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects COURSE event creation on ARCHIVED course with 409 Conflict', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Lập trình Web',
        courseCode: 'WEB301',
        status: CourseStatus.ARCHIVED,
      });

      await expect(
        service.createEvent(teacherOwner, {
          title: 'Sự kiện trên khóa lưu trữ',
          scope: CalendarEventScope.COURSE,
          courseId: '1',
          startAt: '2026-10-28T09:00:00.000Z',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('CS-21: chặn tạo sự kiện mới trên khóa học CLOSED, nhưng vẫn cho chỉnh sửa sự kiện đã có của khóa đó', async () => {
      prisma.course.findUnique.mockResolvedValue({
        id: 1n,
        ownerId: 10n,
        name: 'Lập trình Web',
        courseCode: 'WEB301',
        status: CourseStatus.CLOSED,
      });

      await expect(
        service.createEvent(teacherOwner, {
          title: 'Sự kiện mới trên khóa đã kết thúc',
          scope: CalendarEventScope.COURSE,
          courseId: '1',
          startAt: '2026-10-28T09:00:00.000Z',
        }),
      ).rejects.toThrow(BadRequestException);

      prisma.calendarEvent.findUnique.mockResolvedValue({
        id: 300n,
        courseId: 1n,
        tagCourseId: null,
        createdBy: 10n,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: 'Buổi tổng kết',
        description: null,
        location: 'A101',
        isCompleted: false,
        startAt: new Date('2026-10-28T09:00:00.000Z'),
        endAt: new Date('2026-10-28T10:30:00.000Z'),
        sourceType: EventSource.MANUAL,
        sourceId: null,
        linkedLessonId: null,
        linkedAssignmentId: null,
        linkedQuizId: null,
        course: { id: 1n, ownerId: 10n, name: 'Lập trình Web', courseCode: 'WEB301', status: CourseStatus.CLOSED },
      });
      prisma.calendarEvent.update.mockImplementation(async ({ data }: any) => ({
        id: 300n,
        courseId: 1n,
        tagCourseId: null,
        createdBy: 10n,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: data.title ?? 'Buổi tổng kết',
        description: null,
        location: 'A101',
        isCompleted: false,
        startAt: new Date('2026-10-28T09:00:00.000Z'),
        endAt: new Date('2026-10-28T10:30:00.000Z'),
        sourceType: EventSource.MANUAL,
        sourceId: null,
        linkedLessonId: null,
        linkedAssignmentId: null,
        linkedQuizId: null,
        course: { id: 1n, ownerId: 10n, name: 'Lập trình Web', courseCode: 'WEB301', status: CourseStatus.CLOSED },
        tagCourse: null,
        linkedLesson: null,
        linkedAssignment: null,
        linkedQuiz: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const updated = await service.updateEvent(teacherOwner, 300n, { title: 'Buổi tổng kết (đổi phòng)' });
      expect(updated.title).toBe('Buổi tổng kết (đổi phòng)');

      // Chuyển lịch cá nhân sang khóa học đã kết thúc cũng tính là tạo mới sự kiện khóa học → bị chặn
      prisma.calendarEvent.findUnique.mockResolvedValueOnce({
        id: 301n,
        courseId: null,
        tagCourseId: null,
        createdBy: 10n,
        scope: CalendarEventScope.PERSONAL,
        itemType: CalendarItemType.EVENT,
        title: 'Việc riêng',
        description: null,
        location: null,
        isCompleted: false,
        startAt: new Date('2026-10-28T09:00:00.000Z'),
        endAt: new Date('2026-10-28T10:00:00.000Z'),
        sourceType: EventSource.MANUAL,
        sourceId: null,
        linkedLessonId: null,
        linkedAssignmentId: null,
        linkedQuizId: null,
        course: null,
      });
      await expect(
        service.updateEvent(teacherOwner, 301n, { scope: CalendarEventScope.COURSE, courseId: '1' }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Jira 138: Personal Event / Task Creation & Isolation', () => {
    it('creates a PERSONAL task for STUDENT with courseId = null and validated tagCourseId', async () => {
      prisma.enrollment.findUnique.mockResolvedValue({
        id: 5n,
        courseId: 1n,
        studentId: 50n,
        status: EnrollmentStatus.ACTIVE,
      });
      prisma.calendarEvent.create.mockImplementation(async ({ data }: any) => ({
        id: 200n,
        ...data,
        course: null,
        tagCourse: { id: 1n, name: 'Lập trình Web', courseCode: 'WEB301' },
        createdAt: new Date(),
        updatedAt: new Date(),
      }));

      const res = await service.createEvent(studentMember, {
        title: 'Ôn tập React Hooks',
        scope: CalendarEventScope.PERSONAL,
        itemType: CalendarItemType.TASK,
        courseId: '1', // Even if passed accidentally, must be forced to null!
        tagCourseId: '1',
        startAt: '2026-10-29T19:00:00.000Z',
        withoutDuration: true,
      });

      expect(res.scope).toBe(CalendarEventScope.PERSONAL);
      expect(res.courseId).toBeNull();
      expect(res.tagCourseId).toBe('1');
      expect(res.itemType).toBe(CalendarItemType.TASK);
    });

    it('throws 404 Not Found when another user tries to update or delete someone else PERSONAL event', async () => {
      prisma.calendarEvent.findUnique.mockResolvedValue({
        id: 200n,
        courseId: null,
        tagCourseId: 1n,
        createdBy: 50n,
        scope: CalendarEventScope.PERSONAL,
        itemType: CalendarItemType.TASK,
        title: 'Ôn tập riêng',
        startAt: new Date('2026-10-29T19:00:00.000Z'),
        endAt: new Date('2026-10-29T19:00:00.000Z'),
        sourceType: EventSource.MANUAL,
        course: null,
      });

      await expect(
        service.updateEvent(otherStudent, 200n, { title: 'Hack' }),
      ).rejects.toThrow(NotFoundException);

      await expect(
        service.deleteEvent(otherStudent, 200n),
      ).rejects.toThrow(NotFoundException);
    });

    it('prevents editing or deleting automatic ASSIGNMENT_DEADLINE / QUIZ_DEADLINE events', async () => {
      prisma.calendarEvent.findUnique.mockResolvedValue({
        id: 300n,
        courseId: 1n,
        tagCourseId: null,
        createdBy: 10n,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: 'Hạn nộp BT 1',
        startAt: new Date('2026-10-30T23:59:00.000Z'),
        endAt: new Date('2026-10-30T23:59:00.000Z'),
        sourceType: EventSource.ASSIGNMENT_DEADLINE,
        course: {
          id: 1n,
          ownerId: 10n,
          name: 'Web',
          courseCode: 'WEB301',
          status: CourseStatus.ACTIVE,
        },
      });

      await expect(
        service.deleteEvent(teacherOwner, 300n),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
