import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  CalendarEventScope,
  CalendarItemType,
} from '../../../generated/prisma/enums.js';
import { LINKED_ACTIVITY_TYPES, type LinkedActivityType } from './create-calendar-event.dto.js';

export class UpdateCalendarEventDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề sự kiện phải là chuỗi ký tự' })
  @IsNotEmpty({ message: 'Tiêu đề sự kiện không được để trống' })
  @MaxLength(255, { message: 'Tiêu đề sự kiện tối đa 255 ký tự' })
  title?: string;

  @IsOptional()
  @IsEnum(CalendarEventScope, {
    message: 'Phạm vi sự kiện (scope) phải là PERSONAL hoặc COURSE',
  })
  scope?: CalendarEventScope;

  @IsOptional()
  @IsEnum(CalendarItemType, {
    message: 'Loại mục lịch (itemType) phải là EVENT hoặc TASK',
  })
  itemType?: CalendarItemType;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, { message: 'Mã khóa học (courseId) không hợp lệ' })
  courseId?: string | null;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, { message: 'Mã thẻ khóa học (tagCourseId) không hợp lệ' })
  tagCourseId?: string | null;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Thời gian bắt đầu (startAt) phải đúng định dạng ISO 8601' },
  )
  startAt?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Thời gian kết thúc (endAt) phải đúng định dạng ISO 8601' },
  )
  endAt?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'withoutDuration phải là kiểu boolean' })
  withoutDuration?: boolean;

  @IsOptional()
  @IsInt({ message: 'Thời lượng (durationMinutes) phải là số nguyên' })
  @Min(1, { message: 'Thời lượng tối thiểu là 1 phút' })
  @Max(10080, { message: 'Thời lượng tối đa là 10080 phút (7 ngày)' })
  durationMinutes?: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Địa điểm phải là chuỗi ký tự' })
  @MaxLength(500, { message: 'Địa điểm tối đa 500 ký tự' })
  location?: string | null;

  @IsOptional()
  @IsString({ message: 'Mô tả phải là chuỗi ký tự' })
  @MaxLength(5000, { message: 'Mô tả tối đa 5000 ký tự' })
  description?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'Trạng thái hoàn thành (isCompleted) phải là boolean' })
  isCompleted?: boolean;

  /** Hoạt động liên quan: không gửi → giữ nguyên; null → bỏ liên kết */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(LINKED_ACTIVITY_TYPES, { message: 'Loại hoạt động liên quan phải là LESSON, ASSIGNMENT hoặc QUIZ' })
  linkedType?: LinkedActivityType | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^[1-9]\d*$/, { message: 'Mã hoạt động liên quan không hợp lệ' })
  linkedId?: string | null;
}
