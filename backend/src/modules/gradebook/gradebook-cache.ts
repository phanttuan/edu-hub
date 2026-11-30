import type { CacheService } from '../../common/redis/cache.service.js';

/**
 * Bộ đệm sổ điểm theo khóa học (NC-A2 / NC-A4): khóa đệm gắn số phiên bản của không gian `gradebook:<courseId>`.
 * Mọi thao tác làm đổi điểm / cột điểm / cấu hình điểm gọi `bumpGradebook` → bản đệm cũ tự hết hiệu lực trên mọi máy chủ.
 *
 * TTL ngắn vì ma trận còn phụ thuộc thời gian (ô "quá hạn" tự thành thiếu điểm / 0 điểm khi qua hạn nộp) và các
 * thay đổi nằm ngoài module sổ điểm (đổi tên / hạn / trạng thái hoạt động, thêm / gỡ học viên) — tối đa lệch bấy nhiêu.
 */
export const GRADEBOOK_CACHE_TTL_MS = 60_000;

export function gradebookNamespace(courseId: bigint | string): string {
  return `gradebook:${courseId.toString()}`;
}

/** Làm mới bộ đệm sổ điểm của khóa học — không bao giờ ném lỗi (đệm hỏng chỉ làm chậm, không làm hỏng thao tác ghi) */
export async function bumpGradebook(cache: CacheService | null | undefined, courseId: bigint | string): Promise<void> {
  if (!cache) return;
  try {
    await cache.bumpVersion(gradebookNamespace(courseId));
  } catch {
    // CacheService đã tự ghi log lỗi Redis
  }
}
