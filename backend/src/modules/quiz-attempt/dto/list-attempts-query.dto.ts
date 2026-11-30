import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.js';

/**
 * Bộ lọc bảng lượt làm bài của giáo viên (NC-A2 — lọc ở máy chủ):
 * all: mọi học viên đang tham gia · attempted: đã làm ít nhất một lượt · inProgress: đang làm · missing: chưa làm
 */
export const ATTEMPT_LIST_FILTERS = ['all', 'attempted', 'inProgress', 'missing'] as const;
export type AttemptListFilter = (typeof ATTEMPT_LIST_FILTERS)[number];

export class ListAttemptsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(ATTEMPT_LIST_FILTERS, { message: 'Bộ lọc lượt làm bài không hợp lệ' })
  filter?: AttemptListFilter;

  /** Tìm theo họ tên hoặc email học viên */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Từ khóa tìm kiếm không hợp lệ' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  search?: string;
}
