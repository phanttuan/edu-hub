import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ResourceUploadService } from './resource-upload.service.js';
import { ConfigService } from '@nestjs/config';
import { CloudinaryService } from './cloudinary.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { UserRole, EnrollmentStatus } from '../../generated/prisma/enums.js';

describe('ResourceUploadService - prepared lesson files', () => {
  it('validates every file before uploading and cleans uploaded objects on failure', async () => {
    const cloud: any = {
      uploadFile: vi
        .fn()
        .mockResolvedValueOnce({ storageKey: 'raw:first' })
        .mockRejectedValueOnce(new Error('upload failed')),
      destroyMany: vi.fn(),
    };
    const service = new ResourceUploadService(
      {} as PrismaService,
      cloud,
      new ConfigService({ UPLOAD_MAX_FILE_MB: '20' }),
    );
    const safe = vi
      .spyOn(service, 'assertSafeContent')
      .mockResolvedValue(undefined);
    const files = [
      {
        originalname: 'a.pdf',
        mimetype: 'application/pdf',
        size: 20,
        path: '',
        buffer: Buffer.from('%PDF'),
      },
      {
        originalname: 'b.pdf',
        mimetype: 'application/pdf',
        size: 20,
        path: '',
        buffer: Buffer.from('%PDF'),
      },
    ] as Express.Multer.File[];
    await expect(
      service.prepareLessonFiles(files, 'classroom-hub/teaching-plan/1/2'),
    ).rejects.toThrow('upload failed');
    expect(safe).toHaveBeenCalledTimes(2);
    expect(cloud.uploadFile).toHaveBeenCalledWith(
      '',
      expect.objectContaining({
        deliveryType: 'authenticated',
        resourceType: 'raw',
      }),
    );
    expect(cloud.destroyMany).toHaveBeenCalledWith(['raw:first']);
  });
  it('rejects empty, oversized or executable files before reaching storage', async () => {
    const cloud: any = { uploadFile: vi.fn(), destroyMany: vi.fn() };
    const service = new ResourceUploadService(
      {} as PrismaService,
      cloud,
      new ConfigService({ UPLOAD_MAX_FILE_MB: '1' }),
    );
    for (const patch of [
      { size: 0 },
      { size: 2 * 1024 * 1024 },
      { originalname: 'evil.exe' },
    ])
      await expect(
        service.prepareLessonFiles(
          [
            {
              originalname: 'a.pdf',
              mimetype: 'application/pdf',
              size: 20,
              path: '',
              ...patch,
            } as Express.Multer.File,
          ],
          'classroom-hub/teaching-plan/1/2',
        ),
      ).rejects.toThrow();
    expect(cloud.uploadFile).not.toHaveBeenCalled();
  });
});

describe('ResourceUploadService - generateContentAttachmentUrl', () => {
  let service: ResourceUploadService;
  let mockPrisma: any;
  let mockCloudinary: any;
  let mockConfigService: any;

  beforeEach(() => {
    mockPrisma = {
      course: { findUnique: vi.fn() },
      enrollment: { findUnique: vi.fn() },
    };
    mockCloudinary = {
      parseStorageKey: vi.fn(),
      generateSignedUrl: vi.fn(),
    };
    mockConfigService = {
      get: vi.fn().mockReturnValue('50'),
    };
    service = new ResourceUploadService(
      mockPrisma as unknown as PrismaService,
      mockCloudinary as unknown as CloudinaryService,
      mockConfigService,
    );
  });

  const courseId = 10n;
  const storageKey =
    'raw:classroom-hub/content-attachments/10/assignment-spec.pdf';

  it('báo lỗi BadRequestException khi storageKey rỗng', async () => {
    await expect(
      service.generateContentAttachmentUrl(
        { id: 1n, role: UserRole.ADMIN },
        courseId,
        '',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('báo lỗi NotFoundException khi khóa học không tồn tại', async () => {
    mockPrisma.course.findUnique.mockResolvedValue(null);

    await expect(
      service.generateContentAttachmentUrl(
        { id: 1n, role: UserRole.ADMIN },
        courseId,
        storageKey,
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it('cho phép ADMIN tải tệp đính kèm', async () => {
    mockPrisma.course.findUnique.mockResolvedValue({
      id: 10n,
      ownerId: 200n,
      status: 'PUBLISHED',
    });
    mockCloudinary.parseStorageKey.mockReturnValue({
      resourceType: 'raw',
      publicId: 'classroom-hub/content-attachments/10/assignment-spec.pdf',
    });
    mockCloudinary.generateSignedUrl.mockReturnValue({
      url: 'https://res.cloudinary.com/demo/signed-download',
      expiresIn: 600,
    });

    const result = await service.generateContentAttachmentUrl(
      { id: 1n, role: UserRole.ADMIN },
      courseId,
      storageKey,
      'assignment-spec.pdf',
    );

    expect(result.url).toBe('https://res.cloudinary.com/demo/signed-download');
    expect(result.expiresIn).toBe(600);
    expect(result.fileName).toBe('assignment-spec.pdf');
    expect(result.mimeType).toBe('application/pdf');
  });

  it('cho phép TEACHER sở hữu khóa học tải tệp đính kèm', async () => {
    mockPrisma.course.findUnique.mockResolvedValue({
      id: 10n,
      ownerId: 100n,
      status: 'PUBLISHED',
    });
    mockCloudinary.parseStorageKey.mockReturnValue({
      resourceType: 'raw',
      publicId: 'classroom-hub/content-attachments/10/assignment-spec.pdf',
    });
    mockCloudinary.generateSignedUrl.mockReturnValue({
      url: 'https://res.cloudinary.com/demo/signed-download',
      expiresIn: 600,
    });

    const result = await service.generateContentAttachmentUrl(
      { id: 100n, role: UserRole.TEACHER },
      courseId,
      storageKey,
      'assignment-spec.pdf',
    );

    expect(result.url).toBe('https://res.cloudinary.com/demo/signed-download');
  });

  it('báo lỗi ForbiddenException khi TEACHER không phải owner', async () => {
    mockPrisma.course.findUnique.mockResolvedValue({
      id: 10n,
      ownerId: 200n,
      status: 'PUBLISHED',
    });

    await expect(
      service.generateContentAttachmentUrl(
        { id: 100n, role: UserRole.TEACHER },
        courseId,
        storageKey,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('cho phép STUDENT có Enrollment ACTIVE tải tệp đính kèm', async () => {
    mockPrisma.course.findUnique.mockResolvedValue({
      id: 10n,
      ownerId: 200n,
      status: 'PUBLISHED',
    });
    mockPrisma.enrollment.findUnique.mockResolvedValue({
      status: EnrollmentStatus.ACTIVE,
    });
    mockCloudinary.parseStorageKey.mockReturnValue({
      resourceType: 'raw',
      publicId: 'classroom-hub/content-attachments/10/assignment-spec.pdf',
    });
    mockCloudinary.generateSignedUrl.mockReturnValue({
      url: 'https://res.cloudinary.com/demo/signed-student',
      expiresIn: 600,
    });

    const result = await service.generateContentAttachmentUrl(
      { id: 300n, role: UserRole.STUDENT },
      courseId,
      storageKey,
    );

    expect(result.url).toBe('https://res.cloudinary.com/demo/signed-student');
    expect(result.expiresIn).toBe(600);
  });

  it('báo lỗi ForbiddenException khi STUDENT chưa đăng ký khóa học', async () => {
    mockPrisma.course.findUnique.mockResolvedValue({
      id: 10n,
      ownerId: 200n,
      status: 'PUBLISHED',
    });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);

    await expect(
      service.generateContentAttachmentUrl(
        { id: 300n, role: UserRole.STUDENT },
        courseId,
        storageKey,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('báo lỗi ForbiddenException khi storageKey không thuộc thư mục khóa học', async () => {
    mockPrisma.course.findUnique.mockResolvedValue({
      id: 10n,
      ownerId: 100n,
      status: 'PUBLISHED',
    });
    mockCloudinary.parseStorageKey.mockReturnValue({
      resourceType: 'raw',
      publicId: 'classroom-hub/content-attachments/999/malicious.pdf',
    });

    await expect(
      service.generateContentAttachmentUrl(
        { id: 100n, role: UserRole.TEACHER },
        courseId,
        'raw:classroom-hub/content-attachments/999/malicious.pdf',
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});

describe('ResourceUploadService - tệp bài học (CS-23, CS-29)', () => {
  const teacher = { id: 10n, role: UserRole.TEACHER };
  const resourceOf = (status: string, count: number) => ({
    id: 1n,
    storageKey: 'raw:x',
    parentType: 'LESSON',
    lesson: {
      id: 5n,
      type: 'FILE',
      status,
      _count: { resources: count },
      module: { course: { id: 2n, ownerId: 10n, status: 'ACTIVE' } },
    },
  });

  it('chặn xóa tệp duy nhất của bài đang công bố; bài nháp thì xóa được', async () => {
    const prisma: any = {
      resource: { findUnique: vi.fn().mockResolvedValue(resourceOf('PUBLISHED', 1)), delete: vi.fn() },
      $transaction: async (run: (tx: unknown) => Promise<unknown>) => run(prisma),
    };
    const cloud: any = { destroy: vi.fn() };
    const service = new ResourceUploadService(prisma, cloud, new ConfigService({}));

    await expect(service.deleteResource(teacher, 1n)).rejects.toThrow(/tệp duy nhất/);
    expect(prisma.resource.delete).not.toHaveBeenCalled();

    prisma.resource.findUnique.mockResolvedValue(resourceOf('DRAFT', 1));
    await service.deleteResource(teacher, 1n);
    expect(prisma.resource.delete).toHaveBeenCalledWith({ where: { id: 1n } });
  });

  it('MIME lưu theo chữ ký tệp / đuôi tệp, không theo MIME trình duyệt tự khai', async () => {
    const { resolveStoredMime } = await import('./resource-upload.service.js');
    expect(resolveStoredMime('bai.pdf', { ext: 'pdf', mime: 'application/pdf' })).toBe('application/pdf');
    expect(resolveStoredMime('ghi-chu.txt', undefined)).toBe('text/plain');
    expect(resolveStoredMime('la.xyz', undefined)).toBe('application/octet-stream');
  });
});
