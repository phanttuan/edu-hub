import {
  IsDateString,
  IsEnum,
  IsNumberString,
  IsOptional,
} from 'class-validator';
import {
  CalendarEventScope,
  CalendarItemType,
} from '../../../generated/prisma/enums.js';

export class QueryCalendarEventsDto {
  @IsOptional()
  @IsDateString({}, { message: 'Tham số from phải là chuỗi ngày ISO hợp lệ' })
  from?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Tham số to phải là chuỗi ngày ISO hợp lệ' })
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
  @IsNumberString({}, { message: 'Tham số courseId không hợp lệ' })
  courseId?: string;
}
