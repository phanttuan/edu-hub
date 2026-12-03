import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { UploadPurpose } from './file-uploads.js';

/**
 * Quy tắc tệp tải lên dùng chung (NC-A8) — gom từ luồng tải qua máy chủ hiện có
 * (`resource/resource-upload.service.ts`, `submission`, `course/teaching-plan`) để luồng tải thẳng lên kho
 * áp đúng cùng giới hạn. Đổi quy tắc ở đây thì luồng cũ cũng nên dùng lại hằng số này.
 */

export const UPLOAD_PURPOSES: readonly UploadPurpose[] = ['lesson-file', 'submission-file', 'teaching-plan-source', 'content-image'];

/** Đuôi tệp bị chặn (thực thi được / chạy script khi mở trên trình duyệt) — đồng bộ với BLOCKED_EXTENSIONS của resource */
export const BLOCKED_UPLOAD_EXTENSIONS: ReadonlySet<string> = new Set([
  '.exe', '.msi', '.bat', '.cmd', '.com', '.scr', '.ps1', '.vbs', '.sh', '.jar', '.apk', '.js', '.mjs',
  '.html', '.htm', '.xhtml', '.svg', '.php', '.hta', '.wsf', '.wsh', '.wsc', '.vbe', '.jse', '.cpl', '.msc',
  '.msp', '.pif', '.scf', '.reg', '.lnk', '.inf', '.dll', '.shtml', '.xht', '.mht', '.mhtml', '.svgz', '.xsl',
  '.appx', '.msix', '.ps2', '.psm1',
]);

/** Ảnh chèn trong nội dung: công khai, nhúng thẳng vào HTML */
export const CONTENT_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/** Định dạng Cloudinary trả về cho ảnh hợp lệ (đối chiếu khi xác nhận tệp) */
export const CONTENT_IMAGE_FORMATS: ReadonlySet<string> = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
export const CONTENT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** Trần tuyệt đối — UPLOAD_MAX_FILE_MB không được vượt quá mức này */
export const UPLOAD_HARD_LIMIT_BYTES = 100 * 1024 * 1024;

/** Dung lượng tối đa một tệp theo UPLOAD_MAX_FILE_MB (mặc định 20MB, tối đa 100MB) — như resolveMaxFileBytes cũ */
export function resolveUploadMaxBytes(uploadMaxFileMb: string | number | undefined): number {
  const mb = Number(uploadMaxFileMb) || 20;
  return Math.min(mb * 1024 * 1024, UPLOAD_HARD_LIMIT_BYTES);
}

/** MIME theo đuôi tệp — không tin MIME trình duyệt tự khai (giả được, vd. text/html cho tệp .txt) */
export const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
  rar: 'application/x-rar-compressed',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  gz: 'application/gzip',
  txt: 'text/plain',
  csv: 'text/csv',
  md: 'text/markdown',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function fileExtension(fileName: string): string {
  const match = /\.([^./\\]+)$/.exec(fileName.trim());
  return match ? match[1].toLowerCase() : '';
}

export type StorageResourceType = 'image' | 'video' | 'raw';
export type StorageDeliveryType = 'authenticated' | 'upload';

/** Như CloudinaryService.resolveResourceType: PDF / văn phòng → raw; SVG để raw (tránh XSS qua SVG) */
export function storageResourceType(mimeType: string): StorageResourceType {
  if (mimeType.startsWith('image/') && mimeType !== 'image/svg+xml') return 'image';
  if (mimeType.startsWith('video/') || mimeType.startsWith('audio/')) return 'video';
  return 'raw';
}

export interface ResolvedUpload {
  /** MIME lưu lại: theo đuôi tệp, không có thì theo MIME khai báo đã chuẩn hóa */
  mimeType: string;
  resourceType: StorageResourceType;
  /** authenticated: riêng tư, chỉ xem qua URL ký có hạn; upload: công khai (ảnh nội dung) */
  deliveryType: StorageDeliveryType;
  maxBytes: number;
}

/**
 * Kiểm tra tên / loại / dung lượng tệp theo mục đích, trả cách lưu trên kho. Ném 400 / 413 với thông báo tiếng Việt.
 * - Tệp bài học, bài nộp, tệp nguồn kế hoạch giảng dạy: chặn đuôi thực thi, tối đa UPLOAD_MAX_FILE_MB, lưu riêng tư.
 * - Ảnh nội dung: chỉ PNG / JPEG / GIF / WEBP, tối đa 5MB, công khai.
 */
export function resolveUploadRule(
  purpose: UploadPurpose,
  input: { fileName: string; mimeType?: string | null; fileSize: number },
  maxFileBytes: number,
): ResolvedUpload {
  const fileName = input.fileName?.trim() ?? '';
  if (!fileName || fileName.length > 255 || /[\\/\0]/.test(fileName)) {
    throw new BadRequestException('Tên tệp không hợp lệ');
  }
  if (!Number.isFinite(input.fileSize) || input.fileSize <= 0) {
    throw new BadRequestException(`Tệp "${fileName}" rỗng`);
  }
  const ext = fileExtension(fileName);
  const declared = (input.mimeType ?? '').toLowerCase().split(';')[0].trim();

  if (purpose === 'content-image') {
    const mimeType = MIME_BY_EXTENSION[ext] ?? declared;
    if (!CONTENT_IMAGE_MIME_TYPES.has(mimeType)) {
      throw new BadRequestException('Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WEBP');
    }
    if (input.fileSize > CONTENT_IMAGE_MAX_BYTES) throw new PayloadTooLargeException('Ảnh tối đa 5MB');
    return { mimeType, resourceType: 'image', deliveryType: 'upload', maxBytes: CONTENT_IMAGE_MAX_BYTES };
  }

  if (ext && BLOCKED_UPLOAD_EXTENSIONS.has(`.${ext}`)) {
    throw new BadRequestException(`Không cho phép tải lên loại tệp ".${ext}"`);
  }
  if (input.fileSize > maxFileBytes) {
    throw new PayloadTooLargeException(
      `Tệp "${fileName}" vượt quá dung lượng cho phép (${Math.round(maxFileBytes / 1024 / 1024)}MB)`,
    );
  }
  // Đuôi lạ: không dùng MIME khai báo (vd. text/html) — lưu dạng tệp thô, tải về chứ không hiển thị trực tiếp
  const mimeType = MIME_BY_EXTENSION[ext] ?? 'application/octet-stream';
  return { mimeType, resourceType: storageResourceType(mimeType), deliveryType: 'authenticated', maxBytes: maxFileBytes };
}

/** "Bài giảng Chương 1.pdf" → "bai-giang-chuong-1" (như luồng tải cũ) */
export function slugifyFileName(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'file'
  );
}

/**
 * `<folder>/<thời gian>-<ngẫu nhiên>-<tên-slug>[.đuôi]` — máy chủ tự đặt, tên tệp người dùng không bao giờ thành
 * đường dẫn. Tệp raw phải giữ đuôi trong public_id (Cloudinary không lưu định dạng cho raw).
 */
export function buildStoragePublicId(folder: string, fileName: string, keepExtension: boolean, random: string): string {
  const ext = fileExtension(fileName);
  const base = slugifyFileName(ext ? fileName.slice(0, -(ext.length + 1)) : fileName);
  return `${folder}/${Date.now()}-${random}-${base}${keepExtension && ext ? `.${ext}` : ''}`;
}

/** Thư mục trên kho theo mục đích (tách khỏi thư mục của luồng tải qua máy chủ, phân theo người tải) */
export function uploadFolder(purpose: UploadPurpose, ownerId: bigint): string {
  switch (purpose) {
    case 'lesson-file':
      return `classroom-hub/lessons/direct/${ownerId}`;
    case 'submission-file':
      return `classroom-hub/submissions/direct/${ownerId}`;
    case 'teaching-plan-source':
      return `classroom-hub/teaching-plan/direct/${ownerId}`;
    case 'content-image':
      // Nằm dưới CONTENT_IMAGE_PREFIX để trình soạn thảo / bộ trích ảnh nội dung nhận ra như ảnh tải qua máy chủ
      return `classroom-hub/content-images/u${ownerId}`;
  }
}
