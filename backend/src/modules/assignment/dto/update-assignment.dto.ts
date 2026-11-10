import {
  IsBoolean,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SCORE_MAX } from '../../../common/constants/score.js';
import { ASSIGNMENT_DESCRIPTION_MAX_LENGTH } from '../../../common/constants/feedback.js';

export class UpdateAssignmentDto {
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn cho phép nộp trễ phải là true/false' })
  allowLateSubmission?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn bài làm văn bản phải là true/false' })
  allowTextSubmission?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn đính kèm tệp phải là true/false' })
  allowFileSubmission?: boolean;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : String(value ?? '')))
  @IsString({ message: 'Mã chủ đề (moduleId) phải là chuỗi' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề (moduleId) không hợp lệ' })
  moduleId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề bài tập phải là chuỗi' })
  @IsNotEmpty({ message: 'Tiêu đề bài tập không được để trống' })
  @MaxLength(255, { message: 'Tiêu đề bài tập không được vượt quá 255 ký tự' })
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Mô tả bài tập phải là chuỗi' })
  @MaxLength(ASSIGNMENT_DESCRIPTION_MAX_LENGTH, { message: 'Mô tả bài tập quá dài' })
  description?: string;

  // Cùng giới hạn với lúc tạo: cột Decimal(10,2) — giá trị quá lớn làm tràn số ở DB (500)
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Điểm tối đa phải là số, tối đa 2 chữ số thập phân' })
  @Min(0.01, { message: 'Điểm tối đa phải lớn hơn hoặc bằng 0.01' })
  @Max(SCORE_MAX, { message: `Điểm tối đa không được vượt quá ${SCORE_MAX}` })
  maxScore?: number;

  @IsOptional()
  @IsDateString({}, { message: 'Thời gian mở (openAt) phải là chuỗi ngày hợp lệ (ISO 8601)' })
  @IsNotEmpty({ message: 'Thời gian mở (openAt) không được để trống' })
  openAt?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Hạn nộp (dueAt) phải là chuỗi ngày hợp lệ (ISO 8601)' })
  @IsNotEmpty({ message: 'Hạn nộp (dueAt) không được để trống' })
  dueAt?: string;
}

