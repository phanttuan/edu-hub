/**
 * Giới hạn độ dài nhận xét (HTML từ trình soạn thảo) — dùng chung cho chấm bài nộp
 * và sửa điểm trong sổ điểm để nhận xét viết ở trang chấm vẫn sửa được ở sổ điểm.
 */
export const FEEDBACK_MAX_LENGTH = 50_000;
export const FEEDBACK_TOO_LONG_MESSAGE = `Nhận xét tối đa ${FEEDBACK_MAX_LENGTH.toLocaleString('vi-VN')} ký tự`;

/** Giới hạn độ dài mô tả bài tập (HTML) — cùng mức với bài làm văn bản của sinh viên */
export const ASSIGNMENT_DESCRIPTION_MAX_LENGTH = 200_000;
