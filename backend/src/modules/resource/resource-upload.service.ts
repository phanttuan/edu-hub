import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
  PayloadTooLargeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from '../../common/redis/cache.service.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname } from 'node:path';
import { diskStorage } from 'multer';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CloudinaryService } from './cloudinary.service.js';
import {
  CourseStatus,
  EnrollmentStatus,
  LessonType,
  ResourceParent,
  UserRole,
} from '../../generated/prisma/enums.js';
import type { ResourceUrlResponse, UserContext } from './resource.service.js';
import { detectFileSignature, verifyFileSignature } from './file-signature.js';
import { assertCourseStatusWritable } from '../../common/utils/course-writable.js';
import {
  BLOCKED_UPLOAD_EXTENSIONS,
  CONTENT_IMAGE_MAX_BYTES,
  CONTENT_IMAGE_MIME_TYPES,
  MIME_BY_EXTENSION,
  UPLOAD_HARD_LIMIT_BYTES,
  resolveUploadMaxBytes,
} from '../../common/files/upload-rules.js';
import { ACTIVE } from '../../common/soft-delete.js';
import { FileUploads } from '../../common/files/file-uploads.js';
import { courseCacheNamespace } from '../learning-content/learning-content.constants.js';

/** Đuôi tệp bị chặn (thực thi được / chạy script khi mở trên trình duyệt) — dùng chung với luồng tải thẳng (NC-A8) */
export const BLOCKED_EXTENSIONS = BLOCKED_UPLOAD_EXTENSIONS;

const CONTENT_IMAGE_TYPES = CONTENT_IMAGE_MIME_TYPES;
export { CONTENT_IMAGE_MAX_BYTES };
export const MAX_FILES_PER_FOLDER = 50;

/**
 * Tệp bài học được multer ghi tạm ra đĩa (thư mục tạm của hệ điều hành) thay vì giữ trong RAM,
 * sau đó stream lên Cloudinary và luôn bị xóa khi xử lý xong (thành công hay lỗi).
 */
export const LESSON_FILES_STORAGE = diskStorage({
  destination: tmpdir(),
  filename: (_req, _file, cb) =>
    cb(null, `classroom-hub-upload-${randomUUID()}`),
});

export async function removeTempFiles(
  files: Express.Multer.File[] | undefined,
) {
  await Promise.all(
    (files ?? []).map((f) =>
      f.path ? rm(f.path, { force: true }) : undefined,
    ),
  );
}

/**
 * CS-29: MIME lưu cho tệp — theo chữ ký đã dò (khi khớp đuôi tệp), sau đó theo đuôi tệp; không dùng MIME do
 * trình duyệt tự khai (giả được, vd. text/html cho tệp .txt).
 */
export function resolveStoredMime(fileName: string, detected: { ext: string; mime: string } | undefined): string {
  const ext = extname(fileName).slice(1).toLowerCase();
  const sameFamily = detected && (detected.ext === ext || (detected.ext === 'jpg' && ext === 'jpeg'));
  if (detected && sameFamily) return detected.mime;
  return MIME_BY_EXTENSION[ext] ?? detected?.mime ?? 'application/octet-stream';
}

/** Trần tuyệt đối cho multer — UPLOAD_MAX_FILE_MB không được vượt quá mức này */
export const MULTER_HARD_LIMIT_BYTES = UPLOAD_HARD_LIMIT_BYTES;

/** Dung lượng tối đa 1 tệp theo UPLOAD_MAX_FILE_MB (mặc định 20MB, tối đa MULTER_HARD_LIMIT_BYTES) */
export const resolveMaxFileBytes = (uploadMaxFileMb: string | undefined): number => resolveUploadMaxBytes(uploadMaxFileMb);

/**
 * Multer giải mã originalname theo latin1 → tên tiếng Việt bị lỗi font.
 * Chuyển lại sang UTF-8.
 */
export function decodeOriginalName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('�') ? name : decoded;
}

/** "Bài giảng Chương 1.pdf" → "bai-giang-chuong-1" */
function slugify(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'file'
  );
}

/**
 * Upload / xóa tài liệu của bài học lên Cloudinary.
 * Quy ước đồng bộ với ResourceService:
 *  - storageKey = `<resource_type>:<public_id>`
 *  - Tài liệu bài học: delivery type `authenticated`, chỉ xem qua signed URL có hạn
 *  - public_id: `classroom-hub/lessons/<courseId>/<lessonId>/<thời gian>-<ngẫu nhiên>-<tên>` (raw kèm đuôi tệp)
 *  - Ảnh chèn trong nội dung (Page / Label): công khai, `classroom-hub/content-images/<courseId>/...`
 */
@Injectable()
export class ResourceUploadService {
  /** Dung lượng tối đa 1 tệp (UPLOAD_MAX_FILE_MB, mặc định 20MB) — áp dụng cho cả tệp bài nộp */
  readonly maxFileBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    configService: ConfigService,
    // Tài liệu nằm trong cây nội dung khóa học đã đệm → tăng phiên bản đệm khi thêm / xóa tệp (NC-A4)
    @Optional() private readonly cache?: CacheService,
    // Tệp tải thẳng lên kho lưu trữ (NC-A8) — BE-INFRA cung cấp toàn cục
    @Optional() private readonly fileUploads?: FileUploads,
  ) {
    this.maxFileBytes = resolveMaxFileBytes(
      configService.get<string>('UPLOAD_MAX_FILE_MB'),
    );
  }

  private assertCanManageCourse(
    user: UserContext,
    course: { ownerId: bigint; status: CourseStatus },
  ) {
    if (
      user.role !== UserRole.ADMIN &&
      !(user.role === UserRole.TEACHER && course.ownerId === user.id)
    ) {
      throw new ForbiddenException(
        'Bạn không phải giáo viên phụ trách khóa học này',
      );
    }
    // Quy tắc ghi thống nhất (CS-21): lưu trữ = chỉ đọc; đã kết thúc vẫn sửa tài liệu của bài sẵn có
    assertCourseStatusWritable(course.status);
  }

  /** Kiểm tra tệp tải lên: không rỗng, không vượt dung lượng, không thuộc loại bị chặn */
  validateFile(file: Express.Multer.File, fileName: string) {
    if (!file.size) throw new BadRequestException(`Tệp "${fileName}" rỗng`);
    if (file.size > this.maxFileBytes) {
      throw new PayloadTooLargeException(
        `Tệp "${fileName}" vượt quá dung lượng cho phép (${Math.round(this.maxFileBytes / 1024 / 1024)}MB)`,
      );
    }
    if (BLOCKED_EXTENSIONS.has(extname(fileName).toLowerCase())) {
      throw new BadRequestException(
        `Không cho phép tải lên loại tệp "${extname(fileName)}"`,
      );
    }
  }

  /**
   * Kiểm tra magic bytes: nội dung thật phải khớp đuôi tệp, không phải tệp thực thi đổi tên.
   * Gọi sau validateFile (đã chặn theo đuôi + dung lượng).
   */
  async assertSafeContent(file: Express.Multer.File, fileName: string) {
    return verifyFileSignature(
      { path: file.path, buffer: file.buffer },
      fileName,
    );
  }

  /** `<folder>/<thời gian>-<ngẫu nhiên>-<tên-slug>[.đuôi]` — tên tệp người dùng không bao giờ thành đường dẫn */
  buildPublicId(folder: string, fileName: string, keepExtension: boolean) {
    const ext = extname(fileName).toLowerCase();
    const base = slugify(ext ? fileName.slice(0, -ext.length) : fileName);
    const unique = `${Date.now()}-${randomBytes(3).toString('hex')}`;
    return `${folder}/${unique}-${base}${keepExtension ? ext : ''}`;
  }

  /**
   * Tải tệp lên bài học FILE (1 tệp — tệp mới THAY tệp cũ trong cùng giao dịch, CS-24: tải lỗi thì tệp cũ còn
   * nguyên, bài không bao giờ rơi vào trạng thái 0 tệp) hoặc FOLDER (nhiều tệp, thêm vào thư mục).
   * Tệp đến qua multipart (`files`) hoặc đã tải thẳng lên kho lưu trữ (`uploadIds`, NC-A8).
   */
  async uploadLessonFiles(
    user: UserContext,
    lessonId: bigint,
    files: Express.Multer.File[],
    uploadIds: string[] = [],
  ) {
    try {
      return await this.storeLessonFiles(user, lessonId, files ?? [], uploadIds);
    } finally {
      await removeTempFiles(files);
    }
  }

  /** Tăng phiên bản đệm nội dung của khóa học (NC-A4) */
  private async bumpCourseCache(courseId: bigint) {
    await this.cache?.bumpVersion(courseCacheNamespace(courseId));
  }

  async prepareLessonFiles(files: Express.Multer.File[], folder: string) {
    try {
      if (!files?.length || files.length > 20)
        throw new BadRequestException('Chọn từ 1 đến 20 tệp mỗi lần tải');
      const named = files.map((file) => ({
        file,
        fileName: decodeOriginalName(file.originalname),
      }));
      named.forEach(({ file, fileName }) => this.validateFile(file, fileName));
      // CS-29: loại tệp lưu theo chữ ký đã dò được (magic bytes), không tin MIME do trình duyệt gửi;
      // định dạng văn bản (txt, csv…) không có chữ ký → suy theo đuôi tệp
      const storedMimes: string[] = [];
      for (const { file, fileName } of named)
        storedMimes.push(resolveStoredMime(fileName, await this.assertSafeContent(file, fileName)));

      const uploaded: {
        storageKey: string;
        fileName: string;
        size: number;
        mimeType: string;
      }[] = [];
      try {
        for (const [index, { file, fileName }] of named.entries()) {
          const mimeType = storedMimes[index];
          const resourceType = CloudinaryService.resolveResourceType(mimeType);
          const result = await this.cloudinary.uploadFile(file.path, {
            publicId: this.buildPublicId(
              folder,
              fileName,
              resourceType === 'raw',
            ),
            resourceType,
            deliveryType: 'authenticated',
          });
          uploaded.push({
            storageKey: result.storageKey,
            fileName,
            size: file.size,
            mimeType,
          });
        }
      } catch (error) {
        // Upload dở dang → dọn các tệp đã lên Cloudinary
        await this.cloudinary.destroyMany(uploaded.map((u) => u.storageKey));
        throw error;
      }

      return uploaded;
    } finally {
      await removeTempFiles(files);
    }
  }

  private async storeLessonFiles(
    user: UserContext,
    lessonId: bigint,
    files: Express.Multer.File[],
    uploadIds: string[],
  ) {
    const incoming = files.length + uploadIds.length;
    if (!incoming) throw new BadRequestException('Chưa chọn tệp nào');
    if (uploadIds.length && !this.fileUploads) {
      throw new ConflictException('Chưa hỗ trợ tải tệp trực tiếp lên kho lưu trữ');
    }

    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      select: {
        id: true,
        type: true,
        module: {
          select: {
            course: { select: { id: true, ownerId: true, status: true } },
          },
        },
        _count: { select: { resources: true } },
      },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    const course = lesson.module.course;
    this.assertCanManageCourse(user, course);

    if (lesson.type !== LessonType.FILE && lesson.type !== LessonType.FOLDER) {
      throw new BadRequestException(
        'Chỉ tài nguyên Tệp hoặc Thư mục mới có tệp đính kèm',
      );
    }
    if (lesson.type === LessonType.FILE && incoming > 1) {
      throw new BadRequestException('Tài nguyên Tệp chỉ chứa 1 tệp');
    }
    if (
      lesson.type === LessonType.FOLDER &&
      lesson._count.resources + incoming > MAX_FILES_PER_FOLDER
    ) {
      throw new BadRequestException(
        `Thư mục chứa tối đa ${MAX_FILES_PER_FOLDER} tệp`,
      );
    }

    let previous: { id: bigint; storageKey: string }[] = [];
    const prepared = files.length
      ? await this.prepareLessonFiles(files, `classroom-hub/lessons/${course.id}/${lesson.id}`)
      : [];

    const created = await this.prisma
      .$transaction(async (tx) => {
        // NC-A8: xác nhận tệp tải thẳng TRONG giao dịch — lỗi thì tệp vẫn PENDING, tác vụ dọn tệp mồ côi xử lý
        const uploaded: { storageKey: string; fileName: string; size: bigint; mimeType: string }[] =
          prepared.map((u) => ({ ...u, size: BigInt(u.size) }));
        for (const uploadId of uploadIds) {
          const file = await this.fileUploads!.consume(uploadId, user.id, 'lesson-file', tx);
          uploaded.push({ storageKey: file.storageKey, fileName: file.fileName, size: file.fileSizeBytes, mimeType: file.mimeType });
        }
        if (lesson.type === LessonType.FILE) {
          previous = await tx.resource.findMany({
            where: { lessonId, parentType: ResourceParent.LESSON },
            select: { id: true, storageKey: true },
          });
        } else if (await tx.resource.count({ where: { lessonId } }) + uploaded.length > MAX_FILES_PER_FOLDER) {
          throw new BadRequestException(`Thư mục chứa tối đa ${MAX_FILES_PER_FOLDER} tệp`);
        }
        if (previous.length) {
          await tx.resource.deleteMany({
            where: { id: { in: previous.map((r) => r.id) } },
          });
        }
        // Chạy tuần tự: một kết nối trong transaction không nhận nhiều query song song
        // (pg cảnh báo "client is already executing a query")
        const rows = [];
        for (const u of uploaded) {
          rows.push(
            await tx.resource.create({
              data: {
                parentType: ResourceParent.LESSON,
                lessonId,
                uploadedBy: user.id,
                fileName: u.fileName,
                storageKey: u.storageKey,
                fileSizeBytes: u.size,
                mimeType: u.mimeType,
              },
              select: {
                id: true,
                parentType: true,
                lessonId: true,
                fileName: true,
                fileSizeBytes: true,
                mimeType: true,
                createdAt: true,
              },
            }),
          );
        }
        return rows;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
      .catch(async (error: unknown) => {
        // Lưu DB lỗi → tệp vừa tải lên Cloudinary qua máy chủ thành mồ côi, dọn ngay
        await this.cloudinary.destroyMany(prepared.map((u) => u.storageKey));
        throw error;
      });

    await this.cloudinary.destroyMany(previous.map((r) => r.storageKey));
    await this.bumpCourseCache(course.id);
    return created;
  }

  async deleteResource(user: UserContext, resourceId: bigint) {
    const resource = await this.prisma.$transaction(async (tx) => {
      const resource = await tx.resource.findUnique({
        where: { id: resourceId },
        select: {
          id: true,
          storageKey: true,
          parentType: true,
          lesson: {
            select: {
              id: true,
              type: true,
              status: true,
              deletedAt: true,
              _count: { select: { resources: true } },
              module: {
                select: {
                  course: { select: { id: true, ownerId: true, status: true } },
                },
              },
            },
          },
        },
      });
      if (
        !resource ||
        resource.parentType !== ResourceParent.LESSON ||
        !resource.lesson ||
        // Học liệu trong thùng rác (NC-A5): giữ nguyên tệp để khôi phục được
        resource.lesson.deletedAt
      ) {
        throw new NotFoundException('Tài liệu không tồn tại');
      }
      this.assertCanManageCourse(user, resource.lesson.module.course);
      // CS-23: bài đang công bố không được còn 0 tệp (học viên nhận thông báo "bài mới" rồi mở ra thấy trống)
      if (resource.lesson.status === 'PUBLISHED' && resource.lesson._count.resources <= 1) {
        throw new ConflictException(
          resource.lesson.type === LessonType.FILE
            ? 'Không thể xóa tệp duy nhất của bài đang hiện với học viên. Hãy tải tệp khác lên để thay thế, hoặc ẩn bài trước khi xóa tệp.'
            : 'Không thể xóa tệp cuối cùng của thư mục đang hiện với học viên. Hãy thêm tệp khác trước, hoặc ẩn thư mục trước khi xóa.',
        );
      }
      await tx.resource.delete({ where: { id: resourceId } });
      return { courseId: resource.lesson.module.course.id, storageKey: resource.storageKey };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await this.bumpCourseCache(resource.courseId);
    await this.cloudinary.destroy(resource.storageKey);
    return { message: 'Đã xóa tài liệu' };
  }

  /** Ảnh chèn trong trình soạn thảo — công khai để nhúng trực tiếp vào HTML */
  async uploadContentImage(
    user: UserContext,
    courseId: bigint,
    file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Chưa chọn ảnh');

    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, status: true },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    this.assertCanManageCourse(user, course);

    if (!CONTENT_IMAGE_TYPES.has(file.mimetype)) {
      throw new BadRequestException('Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WEBP');
    }
    if (file.size > CONTENT_IMAGE_MAX_BYTES) {
      throw new PayloadTooLargeException('Ảnh tối đa 5MB');
    }
    // Ảnh công khai nhúng thẳng vào HTML → nội dung thật phải đúng là ảnh (không tin MIME trình duyệt gửi)
    const detected = await detectFileSignature({ buffer: file.buffer });
    if (!detected || !CONTENT_IMAGE_TYPES.has(detected.mime)) {
      throw new BadRequestException(
        'Nội dung tệp không phải ảnh PNG, JPEG, GIF hoặc WEBP',
      );
    }

    const fileName = decodeOriginalName(file.originalname);
    const result = await this.cloudinary.uploadBuffer(file.buffer, {
      publicId: this.buildPublicId(
        `classroom-hub/content-images/${courseId}`,
        fileName,
        false,
      ),
      resourceType: 'image',
      deliveryType: 'upload',
    });
    return { url: result.secureUrl };
  }

  /**
   * Ảnh nội dung đã tải thẳng lên kho lưu trữ (NC-A8, purpose `content-image`): kiểm tra quyền trên khóa học như
   * luồng multipart rồi xác nhận tệp. Định dạng / dung lượng ảnh do bước ký và `consume` đối chiếu với kho.
   */
  async attachContentImage(user: UserContext, courseId: bigint, uploadId: string) {
    if (!this.fileUploads) throw new ConflictException('Chưa hỗ trợ tải ảnh trực tiếp lên kho lưu trữ');
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, status: true },
    });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    this.assertCanManageCourse(user, course);
    const file = await this.fileUploads.consume(uploadId, user.id, 'content-image');
    if (!CONTENT_IMAGE_TYPES.has(file.mimeType)) {
      throw new BadRequestException('Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WEBP');
    }
    return { url: file.url };
  }

  /** Tệp đính kèm trong trình soạn thảo (PDF, Word, Excel, ZIP...) — lưu riêng tư authenticated */
  async uploadContentAttachment(
    user: UserContext,
    courseId: bigint,
    file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('Chưa chọn tệp');
    try {
      const course = await this.prisma.course.findUnique({
        where: { id: courseId },
        select: { ownerId: true, status: true },
      });
      if (!course) throw new NotFoundException('Khóa học không tồn tại');
      this.assertCanManageCourse(user, course);

      const fileName = decodeOriginalName(file.originalname);
      this.validateFile(file, fileName);
      await this.assertSafeContent(file, fileName);

      const resourceType = CloudinaryService.resolveResourceType(file.mimetype);
      const publicId = this.buildPublicId(
        `classroom-hub/content-attachments/${courseId}`,
        fileName,
        resourceType === 'raw',
      );

      const result = await this.cloudinary.uploadFile(file.path, {
        publicId,
        resourceType,
        deliveryType: 'authenticated', // Lưu riêng tư, chỉ tải qua signed URL có hạn
      });

      const downloadPath = `/api/v1/courses/${courseId}/content-attachments/download?key=${encodeURIComponent(result.storageKey)}&fileName=${encodeURIComponent(fileName)}`;

      return {
        storageKey: result.storageKey,
        url: downloadPath,
        fileName,
        fileSizeBytes: result.bytes || file.size,
        mimeType: file.mimetype,
      };
    } finally {
      if (file.path) {
        await rm(file.path, { force: true }).catch(() => {});
      }
    }
  }

  /**
   * Sinh signed URL tải tệp đính kèm nội dung (thời hạn 10 phút) sau khi kiểm tra quyền.
   * Quyền truy cập: Admin, Giáo viên phụ trách khóa học, hoặc Học viên có Enrollment ACTIVE.
   */
  async generateContentAttachmentUrl(
    user: UserContext,
    courseId: bigint,
    storageKey: string,
    fileName?: string,
    isDownload: boolean = true,
  ): Promise<ResourceUrlResponse> {
    if (!storageKey || typeof storageKey !== 'string') {
      throw new BadRequestException('Mã lưu trữ tệp không hợp lệ');
    }

    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, ownerId: true, status: true },
    });
    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }

    // Kiểm tra quyền truy cập theo vai trò (CH-67)
    if (user.role === UserRole.ADMIN) {
      // Admin: toàn quyền
    } else if (user.role === UserRole.TEACHER) {
      if (course.ownerId !== user.id) {
        throw new ForbiddenException(
          'Bạn không phải giáo viên phụ trách khóa học này',
        );
      }
    } else if (user.role === UserRole.STUDENT) {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: {
          uk_enrollments_course_student: {
            courseId: course.id,
            studentId: user.id,
          },
        },
        select: { status: true },
      });
      if (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE) {
        throw new ForbiddenException(
          'Bạn không có quyền truy cập tài liệu của khóa học này',
        );
      }
    } else {
      throw new ForbiddenException(
        'Bạn không có quyền truy cập vào tài nguyên này',
      );
    }

    // Kiểm tra an toàn: publicId phải thuộc thư mục khóa học này
    const { resourceType, publicId } =
      this.cloudinary.parseStorageKey(storageKey);
    const expectedPrefix = `classroom-hub/content-attachments/${courseId}/`;
    // Chặn cả "..": key do người dùng gửi lên có thể bắt đầu đúng tiền tố rồi "nhảy" sang khóa học khác
    if (
      !publicId.startsWith(expectedPrefix) ||
      publicId.split('/').some((seg) => seg === '..' || seg === '.')
    ) {
      throw new ForbiddenException('Tài liệu không thuộc khóa học này');
    }

    const cleanFileName = fileName
      ? decodeOriginalName(fileName)
      : publicId.split('/').pop() || 'download';
    const ext = extname(cleanFileName).replace('.', '').toLowerCase();
    const mimeType = MIME_BY_EXTENSION[ext] || 'application/octet-stream';

    // Ký URL Cloudinary authenticated có thời hạn đúng 10 phút (600 giây) theo thiết kế CH-67
    const signed = this.cloudinary.generateSignedUrl(storageKey, {
      isDownload,
      expiresInSeconds: 600,
      format: resourceType === 'raw' ? '' : ext,
    });

    return {
      url: signed.url,
      expiresIn: signed.expiresIn,
      mimeType,
      fileName: cleanFileName,
    };
  }
}
