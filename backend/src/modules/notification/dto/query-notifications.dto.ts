import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import { NotificationType } from '../../../generated/prisma/enums.js';

export class QueryNotificationsDto {
  /** all: tất cả, unread: chỉ chưa đọc */
  @IsOptional()
  @IsIn(['all', 'unread'], { message: 'status chỉ nhận all hoặc unread' })
  status?: 'all' | 'unread';

  @IsOptional()
  @IsEnum(NotificationType, { message: 'Loại thông báo không hợp lệ' })
  type?: NotificationType;

  @IsOptional()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'courseId không hợp lệ' })
  courseId?: string;

  /** Phân trang theo con trỏ: lấy các thông báo có id nhỏ hơn giá trị này */
  @IsOptional()
  @Matches(/^[1-9]\d{0,18}$/, { message: 'before không hợp lệ' })
  before?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên' })
  @Min(1, { message: 'limit tối thiểu là 1' })
  @Max(50, { message: 'limit tối đa là 50' })
  limit?: number;
}
