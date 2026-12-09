import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.js';

/**
 * Bộ lọc danh sách thành viên khóa học (NC-A2 — phân trang ở máy chủ):
 * - status=ACTIVE (mặc định): học viên đang tham gia
 * - status=REMOVED: học viên đã bị gỡ / đã rời — chỉ chủ khóa học / quản trị viên
 */
export const MEMBER_STATUS_FILTERS = ['ACTIVE', 'REMOVED'] as const;
export type MemberStatusFilter = (typeof MEMBER_STATUS_FILTERS)[number];

export class CourseMembersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsIn(MEMBER_STATUS_FILTERS, { message: 'Trạng thái thành viên không hợp lệ' })
  status?: MemberStatusFilter;

  /** Tìm theo họ tên (chủ khóa học / quản trị viên tìm được cả theo email) */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Từ khóa tìm kiếm không hợp lệ' })
  @MaxLength(100, { message: 'Từ khóa tìm kiếm tối đa 100 ký tự' })
  search?: string;
}
