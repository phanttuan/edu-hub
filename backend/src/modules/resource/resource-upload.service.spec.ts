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

describe('ResourceUploadService - tải thẳng lên kho lưu trữ (NC-A8) và thùng rác (NC-A5)', () => {
  const teacher = { id: 10n, role: UserRole.TEACHER };
  const lessonRow = (type: 'FILE' | 'FOLDER') => ({
    id: 5n,
    type,
    module: { course: { id: 2n, ownerId: 10n, status: 'ACTIVE' } },
    _count: { resources: 0 },
  });
  const consumed = {
    storageKey: 'raw:classroom-hub/uploads/10/a.pdf',
    fileName: 'a.pdf',
    mimeType: 'application/pdf',
    fileSizeBytes: 1234n,
    url: 'https://example.invalid/a.pdf',
  };

  function setup(type: 'FILE' | 'FOLDER' = 'FOLDER') {
    const prisma: any = {
      lesson: { findUnique: vi.fn().mockResolvedValue(lessonRow(type)) },
      resource: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
        deleteMany: vi.fn(),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 9n, ...data })),
      },
      course: { findUnique: vi.fn().mockResolvedValue({ ownerId: 10n, status: 'ACTIVE' }) },
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(async (run: (tx: unknown) => Promise<unknown>) => run(prisma));
    const cloud: any = { uploadFile: vi.fn(), destroyMany: vi.fn(), destroy: vi.fn() };
    const cache: any = { bumpVersion: vi.fn(), delByPrefix: vi.fn() };
    const uploads: any = { consume: vi.fn().mockResolvedValue(consumed) };
    const service = new ResourceUploadService(prisma, cloud, new ConfigService({}), cache, uploads);
    return { prisma, cloud, cache, uploads, service };
  }

  it('uploadIds: kiểm tra quyền như cũ rồi consume TRONG giao dịch, tạo Resource từ thông tin trả về', async () => {
    const { prisma, cloud, cache, uploads, service } = setup();

    const rows = await service.uploadLessonFiles(teacher, 5n, [], ['up-1']);

    expect(prisma.lesson.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 5n, deletedAt: null } }));
    expect(uploads.consume).toHaveBeenCalledWith('up-1', 10n, 'lesson-file', prisma);
    expect(prisma.resource.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          lessonId: 5n,
          storageKey: consumed.storageKey,
          fileName: 'a.pdf',
          fileSizeBytes: 1234n,
          mimeType: 'application/pdf',
        }),
      }),
    );
    expect(rows).toHaveLength(1);
    // Không đi qua máy chủ → không tải lên Cloudinary từ đây
    expect(cloud.uploadFile).not.toHaveBeenCalled();
    // NC-A4: tăng phiên bản đệm thay cho quét khóa
    expect(cache.bumpVersion).toHaveBeenCalledWith('course:2');
    expect(cache.delByPrefix).not.toHaveBeenCalled();
  });

  it('người ngoài khóa học bị chặn trước khi consume; bài Tệp chỉ nhận 1 tệp', async () => {
    const { prisma, uploads, service } = setup('FILE');
    await expect(service.uploadLessonFiles({ id: 99n, role: UserRole.TEACHER }, 5n, [], ['up-1'])).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.uploadLessonFiles(teacher, 5n, [], ['up-1', 'up-2'])).rejects.toThrow(/1 tệp/);
    expect(uploads.consume).not.toHaveBeenCalled();

    prisma.lesson.findUnique.mockResolvedValue(null);
    await expect(service.uploadLessonFiles(teacher, 5n, [], ['up-1'])).rejects.toThrow(NotFoundException);
  });

  it('ảnh nội dung qua uploadId: consume với purpose content-image và trả URL', async () => {
    const { uploads, service } = setup();
    uploads.consume.mockResolvedValue({ ...consumed, mimeType: 'image/png', url: 'https://img/x.png' });
    await expect(service.attachContentImage(teacher, 2n, 'img-1')).resolves.toEqual({ url: 'https://img/x.png' });
    expect(uploads.consume).toHaveBeenCalledWith('img-1', 10n, 'content-image');
  });

  it('không xóa được tệp của học liệu đang ở thùng rác (giữ để khôi phục)', async () => {
    const { prisma, cloud, service } = setup();
    prisma.resource.findUnique = vi.fn().mockResolvedValue({
      id: 1n,
      storageKey: 'raw:x',
      parentType: 'LESSON',
      lesson: {
        id: 5n,
        type: 'FOLDER',
        status: 'DRAFT',
        deletedAt: new Date(),
        _count: { resources: 2 },
        module: { course: { id: 2n, ownerId: 10n, status: 'ACTIVE' } },
      },
    });
    prisma.resource.delete = vi.fn();
    await expect(service.deleteResource(teacher, 1n)).rejects.toThrow(NotFoundException);
    expect(prisma.resource.delete).not.toHaveBeenCalled();
    expect(cloud.destroy).not.toHaveBeenCalled();
  });
});
