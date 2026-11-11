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
  @IsDateString({ strict: true }, { message: 'Tham số from phải là chuỗi ngày ISO hợp lệ' })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true }, { message: 'Tham số to phải là chuỗi ngày ISO hợp lệ' })
  to?: string;

  @IsOptional()
  @IsEnum(CalendarEventScope, {
    message: 'Tham số scope phải là PERSONAL hoặc COURSE',
  })
  scope?: CalendarEventScope;

  @IsOptional()
  @IsEnum(CalendarItemType, {
    message: 'Tham số itemType phải là EVENT hoặc TASK',
  })
  itemType?: CalendarItemType;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, { message: 'Tham số courseId không hợp lệ' })
  courseId?: string;
}
