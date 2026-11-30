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
  @IsBoolean({ message: 'Tùy chọn nộp trễ không hợp lệ' })
  allowLateSubmission?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn bài làm văn bản không hợp lệ' })
  allowTextSubmission?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn đính kèm tệp không hợp lệ' })
  allowFileSubmission?: boolean;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : String(value ?? '')))
  @IsString({ message: 'Mã chủ đề không hợp lệ' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề không hợp lệ' })
  moduleId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề bài tập không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập tiêu đề bài tập' })
  @MaxLength(255, { message: 'Tiêu đề bài tập tối đa 255 ký tự' })
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Mô tả bài tập không hợp lệ' })
  @MaxLength(ASSIGNMENT_DESCRIPTION_MAX_LENGTH, { message: 'Mô tả bài tập quá dài' })
  description?: string;

  // Cùng giới hạn với lúc tạo: cột Decimal(10,2) — giá trị quá lớn làm tràn số ở DB (500)
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Điểm tối đa chỉ nhận tối đa 2 chữ số thập phân' })
  @Min(0.01, { message: 'Điểm tối đa từ 0.01 trở lên' })
  @Max(SCORE_MAX, { message: `Điểm tối đa không vượt quá ${SCORE_MAX}` })
  maxScore?: number;

  @IsOptional()
  @IsDateString({}, { message: 'Thời gian mở không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng chọn thời gian mở' })
  openAt?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Hạn nộp không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng chọn hạn nộp' })
  dueAt?: string;

  /**
   * CS-04: hạn chót nhận bài trễ (cut-off). null = bỏ hạn chót (nhận bài trễ tới khi đóng).
   * Phải ≥ dueAt; chỉ có ý nghĩa khi allowLateSubmission = true.
   */
  @IsOptional()
  @IsDateString({}, { message: 'Hạn chót nhận bài trễ không hợp lệ' })
  cutoffAt?: string | null;

  /** CS-05: công bố điểm thủ công — học viên chỉ thấy điểm khi giáo viên bấm "Công bố điểm" */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn công bố điểm thủ công không hợp lệ' })
  manualGradeRelease?: boolean;

  /**
   * CS-02: khi đổi thang điểm mà đã có điểm — true: quy đổi điểm cũ theo tỉ lệ (ghi lịch sử);
   * false/không gửi: chặn (409) để giáo viên chọn rõ ràng.
   */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn quy đổi điểm không hợp lệ' })
  rescale?: boolean;
}

