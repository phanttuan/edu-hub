import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

/** Phân trang bảng tin thông báo lớp (CS-37) */
export class QueryAnnouncementsDto {
  /** Lấy các bài có id nhỏ hơn giá trị này (id bài cuối của trang trước) */
  @IsOptional()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'before không hợp lệ' })
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(50, { message: 'limit tối đa là 50' })
  limit?: number;

  /** Tìm theo tiêu đề / nội dung */
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'Từ khóa tìm kiếm tối đa 200 ký tự' })
  q?: string;
}
