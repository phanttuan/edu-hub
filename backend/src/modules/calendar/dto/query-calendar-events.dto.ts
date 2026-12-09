import {
  IsDateString,
  IsEnum,
  IsOptional,
  Matches,
} from 'class-validator';
import {
  CalendarEventScope,
  CalendarItemType,
} from '../../../generated/prisma/enums.js';

export class QueryCalendarEventsDto {
  // strict: chỉ nhận ngày ISO mà `new Date()` phân tích được — dạng tuần / ngày-trong-năm ("2026-W05",
  // "2026-123") qua được kiểm tra thường nhưng ra Invalid Date và làm truy vấn lỗi 500
  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Ngày bắt đầu lọc không hợp lệ' })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Ngày kết thúc lọc không hợp lệ' })
  to?: string;

  @IsOptional()
  @IsEnum(CalendarEventScope, {
    message: 'Phạm vi lọc không hợp lệ',
  })
  scope?: CalendarEventScope;

  @IsOptional()
  @IsEnum(CalendarItemType, {
    message: 'Loại mục lọc không hợp lệ',
  })
  itemType?: CalendarItemType;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, { message: 'Mã khóa học lọc không hợp lệ' })
  courseId?: string;
}
