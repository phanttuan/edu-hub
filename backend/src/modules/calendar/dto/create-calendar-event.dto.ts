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

/** Loại hoạt động có thể gắn vào sự kiện khóa học */
export const LINKED_ACTIVITY_TYPES = ['LESSON', 'ASSIGNMENT', 'QUIZ'] as const;
export type LinkedActivityType = (typeof LINKED_ACTIVITY_TYPES)[number];

export class CreateCalendarEventDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề sự kiện không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề sự kiện' })
  @MaxLength(255, { message: 'Tiêu đề sự kiện tối đa 255 ký tự' })
  title!: string;

  @IsEnum(CalendarEventScope, {
    message: 'Phạm vi sự kiện không hợp lệ',
  })
  scope!: CalendarEventScope;

  @IsOptional()
  @IsEnum(CalendarItemType, {
    message: 'Loại mục lịch không hợp lệ',
  })
  itemType?: CalendarItemType;

  @IsOptional()
  // Chỉ nhận số nguyên dương (IsNumberString cũ nhận cả "1.5" / "-1" → BigInt() ném lỗi 500)
  @Matches(/^[1-9]\d*$/, { message: 'Mã khóa học không hợp lệ' })
  courseId?: string | null;

  @IsOptional()
  @Matches(/^[1-9]\d*$/, { message: 'Mã thẻ khóa học không hợp lệ' })
  tagCourseId?: string | null;

  @IsDateString(
    {},
    { message: 'Thời gian bắt đầu không hợp lệ' },
  )
  startAt!: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Thời gian kết thúc không hợp lệ' },
  )
  endAt?: string | null;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn thời lượng không hợp lệ' })
  withoutDuration?: boolean;

  @IsOptional()
  @IsInt({ message: 'Thời lượng phải là số nguyên' })
  @Min(1, { message: 'Thời lượng tối thiểu là 1 phút' })
  @Max(10080, { message: 'Thời lượng tối đa là 7 ngày' })
  durationMinutes?: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Địa điểm không hợp lệ' })
  @MaxLength(500, { message: 'Địa điểm tối đa 500 ký tự' })
  location?: string | null;

  @IsOptional()
  @IsString({ message: 'Mô tả không hợp lệ' })
  @MaxLength(5000, { message: 'Mô tả tối đa 5000 ký tự' })
  description?: string | null;

  /** Hoạt động liên quan (chỉ sự kiện khóa học): null hoặc bỏ trống = không gắn */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(LINKED_ACTIVITY_TYPES, { message: 'Loại hoạt động liên quan không hợp lệ' })
  linkedType?: LinkedActivityType | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(/^[1-9]\d*$/, { message: 'Mã hoạt động liên quan không hợp lệ' })
  linkedId?: string | null;
}

