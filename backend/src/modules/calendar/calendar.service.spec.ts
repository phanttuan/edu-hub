import { describe, it, expect, beforeEach, vi } from 'vitest';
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
    };
    service = new CalendarService(prisma);
  });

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
