import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Tải tệp thẳng từ trình duyệt lên kho lưu trữ (NC-A8) — HỢP ĐỒNG dùng chung.
 * Luồng:
 *   1. Trình duyệt gọi `POST /api/uploads/sign` { purpose, fileName, mimeType, fileSize } → nhận chữ ký Cloudinary
 *      và `uploadId` (dòng `file_uploads` trạng thái PENDING).
 *   2. Trình duyệt tải thẳng lên Cloudinary (chia khối 6 MB, có tiến độ, tiếp tục khi đứt).
 *   3. Trình duyệt gửi `uploadId` cho API nghiệp vụ (thêm tệp bài học, nộp bài…). API nghiệp vụ kiểm tra quyền
 *      trên đối tượng đích rồi gọi `FileUploads.consume(...)` TRONG giao dịch của mình → PENDING thành ATTACHED.
 *   4. Dòng PENDING quá 24 giờ: tác vụ định kỳ xóa tệp trên Cloudinary và đánh dấu DISCARDED (dọn tệp mồ côi).
 * Khi không cấu hình Cloudinary (môi trường phát triển / kiểm thử), `sign` trả `mode: 'multipart'` → giao diện dùng
 * luồng tải qua máy chủ như cũ.
 */
export type UploadPurpose = 'lesson-file' | 'submission-file' | 'teaching-plan-source' | 'content-image';

export interface SignUploadInput {
  purpose: UploadPurpose;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export type SignedUpload =
  | {
      mode: 'direct';
      uploadId: string;
      /** URL POST của Cloudinary, vd. https://api.cloudinary.com/v1_1/<cloud>/raw/upload */
      uploadUrl: string;
      /** Trường form gửi kèm (api_key, timestamp, signature, public_id, folder, …) — gửi nguyên văn */
      fields: Record<string, string>;
      /** Kích thước khối khi tải chia khối (byte) */
      chunkSize: number;
      expiresAt: string;
    }
  | { mode: 'multipart' };

export interface ConsumedFile {
  storageKey: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: bigint;
  /** URL công khai / đã ký để hiển thị (ảnh nội dung) */
  url: string;
}

export abstract class FileUploads {
  abstract sign(ownerId: bigint, input: SignUploadInput): Promise<SignedUpload>;
  /**
   * Xác nhận tệp đã lên kho (đối chiếu kích thước / định dạng thật với Cloudinary), đánh dấu ATTACHED.
   * Ném 400 khi `uploadId` không thuộc `ownerId`, sai `purpose`, đã dùng, hoặc tệp chưa tải xong.
   */
  abstract consume(
    uploadId: string,
    ownerId: bigint,
    purpose: UploadPurpose,
    tx?: Prisma.TransactionClient,
  ): Promise<ConsumedFile>;
}
