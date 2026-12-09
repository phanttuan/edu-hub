import { BadRequestException } from '@nestjs/common';

/** Số tệp tối đa mỗi lần gửi — bằng giới hạn của luồng multipart (FilesInterceptor 20 tệp) */
const MAX_UPLOAD_IDS = 20;

/**
 * Mã tệp đã tải thẳng lên kho lưu trữ qua `POST /uploads/sign` (NC-A8). Không bắt buộc; có thì phải là mảng chuỗi
 * ngắn, tối đa 20 phần tử. Trả về danh sách đã bỏ trùng.
 */
export function parseUploadIds(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  if (
    !Array.isArray(value) ||
    value.length > MAX_UPLOAD_IDS ||
    !value.every((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 100)
  ) {
    throw new BadRequestException('Danh sách tệp đã tải lên không hợp lệ');
  }
  return [...new Set(value.map((id: string) => id.trim()))];
}
