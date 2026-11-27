import {
  IsBoolean,
  IsDateString,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { SCORE_MAX } from '../../../common/constants/score.js';
import { Transform } from 'class-transformer';
import { ASSIGNMENT_DESCRIPTION_MAX_LENGTH } from '../../../common/constants/feedback.js';

export class CreateAssignmentDto {
  /** Cho phép học viên nộp sau hạn (bài nộp được đánh dấu "Nộp trễ") */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn cho phép nộp trễ phải là true/false' })
  allowLateSubmission?: boolean;

  /** Cho phép học viên trả lời bằng trình soạn thảo (bài làm văn bản) */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn bài làm văn bản phải là true/false' })
  allowTextSubmission?: boolean;

  /** Cho phép học viên đính kèm tệp */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn đính kèm tệp phải là true/false' })
  allowFileSubmission?: boolean;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã chủ đề (moduleId) phải là chuỗi' })
  @IsNotEmpty({ message: 'Mã chủ đề (moduleId) không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề (moduleId) không hợp lệ' })
  moduleId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề bài tập phải là chuỗi' })
  @IsNotEmpty({ message: 'Tiêu đề bài tập không được để trống' })
  @MaxLength(255, { message: 'Tiêu đề bài tập không được vượt quá 255 ký tự' })
  title!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Mô tả bài tập phải là chuỗi' })
  @MaxLength(ASSIGNMENT_DESCRIPTION_MAX_LENGTH, {
    message: 'Mô tả bài tập quá dài',
  })
  description?: string;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm tối đa phải là số, tối đa 2 chữ số thập phân' },
  )
  @Max(SCORE_MAX, { message: `Điểm tối đa không được vượt quá ${SCORE_MAX}` })
  @Min(0.01, { message: 'Điểm tối đa phải lớn hơn hoặc bằng 0.01' })
  maxScore!: number;

  @IsDateString(
    {},
    { message: 'Thời gian mở (openAt) phải là chuỗi ngày hợp lệ (ISO 8601)' },
  )
  @IsNotEmpty({ message: 'Thời gian mở (openAt) không được để trống' })
  openAt!: string;

  @IsDateString(
    {},
    { message: 'Hạn nộp (dueAt) phải là chuỗi ngày hợp lệ (ISO 8601)' },
  )
  @IsNotEmpty({ message: 'Hạn nộp (dueAt) không được để trống' })
  dueAt!: string;

  /**
   * CS-04: hạn chót nhận bài trễ (cut-off). Trống = nhận bài trễ tới khi giáo viên đóng.
   * Phải ≥ dueAt; chỉ có ý nghĩa khi allowLateSubmission = true.
   */
  @IsOptional()
  @IsDateString({}, { message: 'Hạn chót nhận bài trễ (cutoffAt) phải là chuỗi ngày hợp lệ (ISO 8601)' })
  cutoffAt?: string | null;

  /** CS-05: công bố điểm thủ công — học viên chỉ thấy điểm khi giáo viên bấm "Công bố điểm" */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn công bố điểm thủ công phải là true/false' })
  manualGradeRelease?: boolean;
}
