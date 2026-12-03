/**
 * Xóa mềm (NC-A5) cho chủ đề, học liệu, bài tập, đề kiểm tra.
 * - Xóa: đặt `deletedAt`, `deletedBy`; mục vào "thùng rác" của khóa học, mọi truy vấn nghiệp vụ phải lọc `ACTIVE`.
 * - Cột `orderIndex` có ràng buộc duy nhất → khi xóa mềm đổi thành `trashedOrderIndex(id)` (số âm, không trùng)
 *   để vị trí được giải phóng; khôi phục thì xếp xuống cuối danh sách.
 * - Quá `TRASH_RETENTION_DAYS` ngày thì tác vụ định kỳ xóa hẳn (khi không còn dữ liệu điểm / bài nộp / lượt làm bị ràng buộc).
 */
export const TRASH_RETENTION_DAYS = 30;

/** Điều kiện "chưa bị xóa mềm" dùng trong `where` của Prisma */
export const ACTIVE = { deletedAt: null } as const;

/** Điều kiện "đang nằm trong thùng rác" */
export const TRASHED = { deletedAt: { not: null } } as const;

/** Thứ tự tạm cho mục đã xóa mềm: âm và duy nhất theo id → không chiếm vị trí của mục đang hoạt động */
export function trashedOrderIndex(id: bigint | number): number {
  return -Number(id);
}

/** Mốc thời gian: mục xóa trước mốc này được phép xóa hẳn */
export function trashPurgeCutoff(now = new Date()): Date {
  return new Date(now.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}
