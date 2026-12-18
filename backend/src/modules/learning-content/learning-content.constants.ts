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

/** Cột của chủ đề cần đọc để xét bài học bên trong có còn mở cho học viên không */
export const MODULE_VISIBILITY_SELECT = { hiddenFromCourse: true, deletedAt: true } as const;

/**
 * Chủ đề chứa bài học còn mở cho học viên: không bị giáo viên ẩn khỏi khóa học, không nằm trong thùng rác.
 * Danh sách nội dung đã lọc chủ đề ẩn; hàm này chặn thêm đường vào trực tiếp bằng mã bài học / tài liệu
 * (link cũ, đoán mã) — bài học trong chủ đề ẩn không được xem, tải tệp hay đánh dấu hoàn thành.
 */
export function isModuleOpenToStudents(
  module: { hiddenFromCourse?: boolean | null; deletedAt?: Date | null } | null | undefined,
): boolean {
  return module?.hiddenFromCourse !== true && !module?.deletedAt;
}

export const HIDDEN_MODULE_LESSON_MESSAGE = 'Bài học này hiện không mở cho học viên';

/**
 * Không gian khóa đệm của một khóa học (NC-A4): khóa đệm nhúng số phiên bản của không gian này,
 * thao tác ghi gọi `cache.bumpVersion(courseCacheNamespace(id))` thay cho quét `delByPrefix`.
 */
export const courseCacheNamespace = (courseId: bigint) => `course:${courseId}`;
