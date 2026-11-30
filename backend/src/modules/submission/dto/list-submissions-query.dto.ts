import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.js';

/**
 * Bộ lọc bảng bài nộp của giáo viên (NC-A2 — lọc ở máy chủ thay vì tải cả lớp rồi lọc trên trình duyệt):
 * - all: mọi học viên đang tham gia
 * - submitted: đã nộp (dùng cho trang chấm bài: chuyển bài trước / sau)
 * - ungraded: đã nộp, chưa có điểm
 * - graded: đã có điểm (kể cả điểm nhập thẳng trong sổ điểm khi chưa nộp)
 * - late: nộp trễ
 * - missing: chưa nộp
 */
export const SUBMISSION_LIST_FILTERS = ['all', 'submitted', 'ungraded', 'graded', 'late', 'missing'] as const;
export type SubmissionListFilter = (typeof SUBMISSION_LIST_FILTERS)[number];

export class ListSubmissionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(SUBMISSION_LIST_FILTERS, { message: 'Bộ lọc bài nộp không hợp lệ' })
  filter?: SubmissionListFilter;

  /** Tìm theo họ tên hoặc email học viên */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Từ khóa tìm kiếm không hợp lệ' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  search?: string;
}
