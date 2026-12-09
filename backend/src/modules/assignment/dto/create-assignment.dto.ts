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
  @IsBoolean({ message: 'Tùy chọn nộp trễ không hợp lệ' })
  allowLateSubmission?: boolean;

  /** Cho phép học viên trả lời bằng trình soạn thảo (bài làm văn bản) */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn bài làm văn bản không hợp lệ' })
  allowTextSubmission?: boolean;

  /** Cho phép học viên đính kèm tệp */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn đính kèm tệp không hợp lệ' })
  allowFileSubmission?: boolean;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã chủ đề không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng chọn chủ đề' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề không hợp lệ' })
  moduleId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề bài tập không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề bài tập' })
  @MaxLength(255, { message: 'Tiêu đề bài tập tối đa 255 ký tự' })
  title!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Mô tả bài tập không hợp lệ' })
  @MaxLength(ASSIGNMENT_DESCRIPTION_MAX_LENGTH, {
    message: 'Mô tả bài tập quá dài',
  })
  description?: string;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm tối đa chỉ nhận tối đa 2 chữ số thập phân' },
  )
  @Max(SCORE_MAX, { message: `Điểm tối đa không vượt quá ${SCORE_MAX}` })
  @Min(0.01, { message: 'Điểm tối đa từ 0.01 trở lên' })
  maxScore!: number;

  @IsDateString(
    {},
    { message: 'Thời gian mở không hợp lệ' },
  )
  @IsNotEmpty({ message: 'Vui lòng chọn thời gian mở' })
  openAt!: string;

  @IsDateString(
    {},
    { message: 'Hạn nộp không hợp lệ' },
  )
  @IsNotEmpty({ message: 'Vui lòng chọn hạn nộp' })
  dueAt!: string;

  /**
   * CS-04: hạn chót nhận bài trễ (cut-off). Trống = nhận bài trễ tới khi giáo viên đóng.
   * Phải ≥ dueAt; chỉ có ý nghĩa khi allowLateSubmission = true.
   */
  @IsOptional()
  @IsDateString({}, { message: 'Hạn chót nhận bài trễ không hợp lệ' })
  cutoffAt?: string | null;

  /** CS-05: công bố điểm thủ công — học viên chỉ thấy điểm khi giáo viên bấm "Công bố điểm" */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn công bố điểm thủ công không hợp lệ' })
  manualGradeRelease?: boolean;
}
