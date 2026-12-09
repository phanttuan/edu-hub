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
import type { AuditLogService } from '../../common/audit/audit-log.service.js';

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
  let audit: { record: ReturnType<typeof vi.fn> };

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
        count: vi.fn().mockResolvedValue(1),
        findFirst: vi.fn().mockResolvedValue(record),
        update: vi.fn().mockResolvedValue(record),
      },
      // Giao dịch giả: chạy callback với chính đối tượng prisma giả (tx === prisma)
      $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
  }

  beforeEach(() => {
    prisma = makePrisma();
    notifications = {
      notifyCourseStudents: vi.fn().mockResolvedValue(0),
      updateContent: vi.fn().mockResolvedValue(1),
      retractEvent: vi.fn().mockResolvedValue(1),
    };
    audit = { record: vi.fn().mockResolvedValue(undefined) };
    service = new AnnouncementService(
      prisma as unknown as PrismaService,
      notifications,
      audit as unknown as AuditLogService,
    );
  });

  it('NC-A3: lưu bài đăng và xếp việc phát thông báo cho cả lớp trong CÙNG giao dịch (outbox)', async () => {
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
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    // Danh sách học viên lấy lúc việc nền chạy, không đọc ở đây
    expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
    expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(
      1n,
      {
        eventKey: buildAnnouncementEventKey(100n),
        type: 'ANNOUNCEMENT_NEW',
        title: 'Thông báo lớp: Lịch học',
        message: 'Thứ hai',
        targetType: 'ANNOUNCEMENT',
        targetId: 100n,
      },
      prisma, // tx của giao dịch tạo bài đăng
    );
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

  it('NC-A3: xếp hàng lỗi → giao dịch hủy, không có bài đăng thiếu thông báo', async () => {
    vi.mocked(notifications.notifyCourseStudents).mockRejectedValueOnce(new Error('db down'));
    await expect(service.create(owner, 1n, dto)).rejects.toThrow('db down');
  });

  it('CS-37: phân trang phía máy chủ — chỉ ACTIVE, mới nhất trước, con trỏ theo id', async () => {
    prisma.announcement.findMany.mockResolvedValue([
      { ...record, id: 105n },
      { ...record, id: 104n },
      { ...record, id: 103n },
    ]);
    prisma.announcement.count.mockResolvedValueOnce(7).mockResolvedValueOnce(2);
    const page = await service.findAll(student, 1n, { limit: 2, before: '106' });
    expect(prisma.announcement.findMany).toHaveBeenCalledWith({
      where: { courseId: 1n, status: 'ACTIVE', id: { lt: 106n } },
      orderBy: [{ id: 'desc' }],
      include: {
        author: { select: { id: true, fullName: true, avatarUrl: true } },
      },
      take: 3,
    });
    expect(page.items.map((a) => a.id)).toEqual([105n, 104n]);
    // NC-A2: hợp đồng chung { items, meta }; 2 bài đứng trước con trỏ → đang ở trang 2
    expect(page.meta).toEqual({ total: 7, page: 2, limit: 2, totalPages: 4, nextCursor: '104' });
    expect(prisma.announcement.count).toHaveBeenLastCalledWith({ where: { courseId: 1n, status: 'ACTIVE', id: { gte: 106n } } });
  });

  it('NC-A2: phân trang theo số trang → skip theo trang, meta đầy đủ', async () => {
    prisma.announcement.findMany.mockResolvedValue([{ ...record, id: 103n }]);
    prisma.announcement.count.mockResolvedValue(7);
    const page = await service.findAll(student, 1n, { limit: 2, page: 4 });
    expect(prisma.announcement.findMany.mock.calls[0][0]).toMatchObject({ skip: 6, take: 3 });
    expect(page.meta).toEqual({ total: 7, page: 4, limit: 2, totalPages: 4, nextCursor: null });
  });

  it('CS-37: tìm kiếm phía máy chủ theo tiêu đề / nội dung; trang cuối không có con trỏ', async () => {
    const page = await service.findAll(student, 1n, { q: '  lịch ' });
    expect(prisma.announcement.findMany.mock.calls[0][0].where.OR).toEqual([
      { title: { contains: 'lịch', mode: 'insensitive' } },
      { content: { contains: 'lịch', mode: 'insensitive' } },
    ]);
    expect(page.meta.nextCursor).toBeNull();
  });

  it('CS-37: mở một bài đăng (đích của thông báo); bài đã hủy → 404', async () => {
    await expect(service.findOne(student, 1n, 100n)).resolves.toEqual(record);
    expect(prisma.announcement.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 100n, courseId: 1n, status: 'ACTIVE' } }),
    );
    prisma.announcement.findFirst.mockResolvedValue(null);
    await expect(service.findOne(student, 1n, 100n)).rejects.toThrow(NotFoundException);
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
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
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
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
  });

  it('hủy thông báo lớp → thu hồi thông báo đã gửi cho học viên và ghi nhật ký (CS-47)', async () => {
    await service.cancel(owner, 1n, 100n);
    expect(notifications.retractEvent).toHaveBeenCalledWith(buildAnnouncementEventKey(100n));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 10n, action: 'ANNOUNCEMENT_CANCELLED', entityType: 'Announcement', entityId: 100n }),
    );
  });

  it('CS-36: giáo viên phụ trách sửa / hủy được cả thông báo do người khác đăng', async () => {
    prisma.announcement.findFirst.mockResolvedValue({
      ...record,
      authorId: 99n,
    });
    await expect(service.update(owner, 1n, 100n, dto)).resolves.toBeDefined();
    await expect(service.cancel(owner, 1n, 100n)).resolves.toBeDefined();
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
