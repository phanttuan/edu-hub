/**
 * Điểm tối đa cho một bài tập / câu hỏi. Cột điểm là Decimal(10, 2) — không chặn ở DTO thì
 * giá trị quá lớn làm Postgres báo tràn số và API trả 500 thay vì 400.
 */
export const SCORE_MAX = 1000;
