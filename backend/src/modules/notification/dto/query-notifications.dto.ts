import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { NotificationType } from '../../../generated/prisma/enums.js';

export class QueryNotificationsDto {
  /** all: tất cả, unread: chỉ chưa đọc */
  @IsOptional()
  @IsIn(['all', 'unread'], { message: 'Bộ lọc trạng thái không hợp lệ' })
  status?: 'all' | 'unread';

  @IsOptional()
  @IsEnum(NotificationType, { message: 'Loại thông báo không hợp lệ' })
  type?: NotificationType;

  @IsOptional()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'Mã khóa học không hợp lệ' })
  courseId?: string;

  /** Phân trang theo con trỏ ("Tải thêm"): lấy các thông báo có id nhỏ hơn giá trị này (`meta.nextCursor`) */
  @IsOptional()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'Vị trí phân trang không hợp lệ' })
  before?: string;

  /** Phân trang theo số trang (NC-A2), bắt đầu từ 1; bỏ qua khi có `before` */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Số trang phải là số nguyên' })
  @Min(1, { message: 'Số trang phải từ 1 trở lên' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Số lượng thông báo không hợp lệ' })
  @Min(1, { message: 'Số lượng thông báo tối thiểu là 1' })
  @Max(50, { message: 'Số lượng thông báo tối đa là 50' })
  limit?: number;
}
