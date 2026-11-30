/** Tên module mặc định được tạo cùng mỗi môn học (Module.isDefault = true) */
export const DEFAULT_MODULE_TITLE = 'Chung';
/**
 * Hoạt động (bài tập / đề kiểm tra) học viên thấy trong danh sách: không ẩn, không nằm trong thùng rác (NC-A5),
 * chủ đề chứa nó cũng không ẩn / không bị xóa.
 */
export const LISTED_ACTIVITY = {
  hiddenFromCourse: false,
  deletedAt: null,
  module: { hiddenFromCourse: false, deletedAt: null },
} as const;

/**
 * Không gian khóa đệm của một khóa học (NC-A4): khóa đệm nhúng số phiên bản của không gian này,
 * thao tác ghi gọi `cache.bumpVersion(courseCacheNamespace(id))` thay cho quét `delByPrefix`.
 */
export const courseCacheNamespace = (courseId: bigint) => `course:${courseId}`;
