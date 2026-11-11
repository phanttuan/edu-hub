import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { UserRole } from '../../generated/prisma/enums.js';
import {
  AnnouncementService,
  buildAnnouncementEventKey,
} from './announcement.service.js';
import type { AnnouncementNotificationService } from './announcement-notification.js';

describe('AnnouncementService', () => {
  const owner = { id: 10n, role: UserRole.TEACHER };
  const student = { id: 20n, role: UserRole.STUDENT };
  const dto = {
    title: '  Lịch học  ',
    content: '<p>Thứ hai</p><script>alert(1)</script>',
  };
  const record = {
    id: 100n,
    courseId: 1n,
    authorId: 10n,
    status: 'ACTIVE',
    title: 'Lịch học',
    content: '<p>Thứ hai</p>',
  };
  let prisma: ReturnType<typeof makePrisma>;
  let notifications: AnnouncementNotificationService;
  let service: AnnouncementService;

  function makePrisma() {
    return {
      course: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: 1n, ownerId: 10n, status: 'ACTIVE' }),
      },
      enrollment: {
        findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }),
        findMany: vi.fn().mockResolvedValue([{ studentId: 20n }]),
      },
      announcement: {
        create: vi.fn().mockResolvedValue(record),
        findMany: vi.fn().mockResolvedValue([record]),
        findFirst: vi.fn().mockResolvedValue(record),
        update: vi.fn().mockResolvedValue(record),
      },
    };
  }

  beforeEach(() => {
    prisma = makePrisma();
    notifications = {
      createMany: vi.fn().mockResolvedValue(undefined),
      updateContent: vi.fn().mockResolvedValue(1),
      retractEvent: vi.fn().mockResolvedValue(1),
    };
    service = new AnnouncementService(
      prisma as unknown as PrismaService,
      notifications,
    );
  });

  it('sanitizes content, trims title and emits a deterministic event to active students', async () => {
    await service.create(owner, 1n, dto);
    expect(prisma.announcement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          title: 'Lịch học',
          content: '<p>Thứ hai</p>',
          courseId: 1n,
          authorId: 10n,
          status: 'ACTIVE',
        },
      }),
    );
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith({
      where: { courseId: 1n, status: 'ACTIVE' },
      select: { studentId: true },
    });
    expect(notifications.createMany).toHaveBeenCalledWith({
      recipientIds: [20n],
      eventKey: buildAnnouncementEventKey(100n),
      type: 'ANNOUNCEMENT_NEW',
      title: 'Thông báo lớp: Lịch học',
      message: 'Thứ hai',
      targetType: 'COURSE',
      targetId: 1n,
    });
    expect(buildAnnouncementEventKey(100n)).toBe(
      buildAnnouncementEventKey(100n),
    );
    expect(buildAnnouncementEventKey(100n)).not.toBe(
      buildAnnouncementEventKey(101n),
    );
    expect(buildAnnouncementEventKey(100n)).toMatch(
      /^[a-f\d]{8}-[a-f\d]{4}-5[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/,
    );
  });

  it('can create while CH-147 provider is unavailable', async () => {
    service = new AnnouncementService(prisma as unknown as PrismaService);
    await expect(service.create(owner, 1n, dto)).resolves.toEqual(record);
  });

  it.each([
    '',
    '<p><br></p>',
    '<script>alert(1)</script>',
    '<img src="javascript:alert(1)">',
    '<img>',
  ])('rejects content without text or a valid image: %s', async (content) => {
    await expect(
      service.create(owner, 1n, { ...dto, content }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.announcement.create).not.toHaveBeenCalled();
  });

  it('accepts a valid image without text', async () => {
    await expect(
      service.create(owner, 1n, {
        ...dto,
        content: '<img src="https://example.com/image.png">',
      }),
    ).resolves.toBeDefined();
  });

  it.each([' ', 'a'.repeat(256)])('rejects invalid title', async (title) => {
    await expect(service.create(owner, 1n, { ...dto, title })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('lists only ACTIVE announcements with deterministic newest-first ordering and author', async () => {
    await service.findAll(student, 1n);
    expect(prisma.announcement.findMany).toHaveBeenCalledWith({
      where: { courseId: 1n, status: 'ACTIVE' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        author: { select: { id: true, fullName: true, avatarUrl: true } },
      },
      take: 300,
    });
  });

  it('updates content and soft cancels without sending new notifications', async () => {
    await service.update(owner, 1n, 100n, {
      content: '<p onclick="bad()">Mới</p>',
    });
    expect(prisma.announcement.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { content: '<p>Mới</p>' } }),
    );
    await service.cancel(owner, 1n, 100n);
    expect(prisma.announcement.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { status: 'CANCELLED' } }),
    );
    expect(notifications.createMany).not.toHaveBeenCalled();
  });

  it('sửa nội dung → cập nhật thông báo đã gửi (không gửi mới); sửa y nguyên → không đụng thông báo', async () => {
    prisma.announcement.update.mockResolvedValueOnce({ ...record, content: '<p>Chuyển sang thứ ba</p>' });
    await service.update(owner, 1n, 100n, { content: '<p>Chuyển sang thứ ba</p>' });
    expect(notifications.updateContent).toHaveBeenCalledWith(buildAnnouncementEventKey(100n), {
      title: 'Thông báo lớp: Lịch học',
      message: 'Chuyển sang thứ ba',
    });

    vi.mocked(notifications.updateContent!).mockClear();
    await service.update(owner, 1n, 100n, { title: 'Lịch học' });
    expect(notifications.updateContent).not.toHaveBeenCalled();
    expect(notifications.createMany).not.toHaveBeenCalled();
  });

  it('hủy thông báo lớp → thu hồi thông báo đã gửi cho sinh viên', async () => {
    await service.cancel(owner, 1n, 100n);
    expect(notifications.retractEvent).toHaveBeenCalledWith(buildAnnouncementEventKey(100n));
  });

  it('rejects edits by a course owner who did not author the announcement', async () => {
    prisma.announcement.findFirst.mockResolvedValue({
      ...record,
      authorId: 99n,
    });
    await expect(service.update(owner, 1n, 100n, dto)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.cancel(owner, 1n, 100n)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('rejects changes to cancelled announcements', async () => {
    prisma.announcement.findFirst.mockResolvedValue({
      ...record,
      status: 'CANCELLED',
    });
    await expect(service.update(owner, 1n, 100n, dto)).rejects.toThrow(
      ConflictException,
    );
    await expect(service.cancel(owner, 1n, 100n)).rejects.toThrow(
      ConflictException,
    );
  });

  it('keeps archived courses read-only', async () => {
    prisma.course.findUnique.mockResolvedValue({
      id: 1n,
      ownerId: 10n,
      status: 'ARCHIVED',
    });
    await expect(service.create(owner, 1n, dto)).rejects.toThrow(
      ConflictException,
    );
    await expect(service.update(owner, 1n, 100n, dto)).rejects.toThrow(
      ConflictException,
    );
    await expect(service.cancel(owner, 1n, 100n)).rejects.toThrow(
      ConflictException,
    );
    await expect(service.findAll(student, 1n)).resolves.toBeDefined();
  });

  it.each([
    { id: 99n, role: UserRole.TEACHER },
    { id: 10n, role: UserRole.ADMIN },
  ])('blocks outsiders from every operation and admin from writes: %s', async (viewer) => {
    // Quản trị viên chỉ được xem; giáo viên ngoài khóa thì không đọc được
    if (viewer.role === UserRole.ADMIN) {
      await expect(service.findAll(viewer, 1n)).resolves.toBeDefined();
    } else {
      await expect(service.findAll(viewer, 1n)).rejects.toThrow(ForbiddenException);
    }
    await expect(service.create(viewer, 1n, dto)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.update(viewer, 1n, 100n, dto)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.cancel(viewer, 1n, 100n)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('blocks student writes and non-active membership reads', async () => {
    await expect(service.create(student, 1n, dto)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.update(student, 1n, 100n, dto)).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.cancel(student, 1n, 100n)).rejects.toThrow(
      ForbiddenException,
    );
    prisma.enrollment.findUnique.mockResolvedValue({ status: 'REMOVED' });
    await expect(service.findAll(student, 1n)).rejects.toThrow(
      ForbiddenException,
    );
    prisma.enrollment.findUnique.mockResolvedValue(null);
    await expect(service.findAll(student, 1n)).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('returns 404 for missing course or announcement in this course', async () => {
    prisma.announcement.findFirst.mockResolvedValue(null);
    await expect(service.update(owner, 1n, 100n, dto)).rejects.toThrow(
      NotFoundException,
    );
    expect(prisma.announcement.findFirst).toHaveBeenCalledWith({
      where: { id: 100n, courseId: 1n },
    });
    prisma.course.findUnique.mockResolvedValue(null);
    await expect(service.findAll(owner, 1n)).rejects.toThrow(NotFoundException);
  });
});
