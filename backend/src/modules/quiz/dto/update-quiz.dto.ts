import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class UpdateQuizDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã chủ đề (moduleId) phải là chuỗi' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề (moduleId) không hợp lệ' })
  moduleId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề đề kiểm tra phải là chuỗi' })
  @IsNotEmpty({ message: 'Tiêu đề đề kiểm tra không được để trống' })
  @MaxLength(255, {
    message: 'Tiêu đề đề kiểm tra không được vượt quá 255 ký tự',
  })
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Hướng dẫn làm bài phải là chuỗi' })
  @MaxLength(200_000, { message: 'Hướng dẫn làm bài quá dài (tối đa 200.000 ký tự)' })
  instructions?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Thời gian mở (openAt) phải là chuỗi ngày hợp lệ (ISO 8601)' },
  )
  @IsNotEmpty({ message: 'Thời gian mở (openAt) không được để trống' })
  openAt?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Hạn đóng (dueAt) phải là chuỗi ngày hợp lệ (ISO 8601)' },
  )
  @IsNotEmpty({ message: 'Hạn đóng (dueAt) không được để trống' })
  dueAt?: string;

  @IsOptional()
  @IsInt({ message: 'Thời lượng làm bài phải là số nguyên (phút)' })
  @Min(1, { message: 'Thời lượng làm bài phải lớn hơn hoặc bằng 1 phút' })
  @Max(1440, { message: 'Thời lượng làm bài không được vượt quá 1440 phút' })
  durationMinutes?: number;

  @IsOptional()
  @IsInt({ message: 'Số lần làm bài tối đa phải là số nguyên' })
  @Min(1, { message: 'Số lần làm bài tối đa phải lớn hơn hoặc bằng 1' })
  @Max(100, { message: 'Số lần làm bài tối đa không được vượt quá 100' })
  maxAttempts?: number;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn chấm điểm phải là true/false' })
  scoringEnabled?: boolean;

  /** Thời điểm cho học viên xem đáp án đúng (CS-14) */
  @IsOptional()
  @IsIn(['NEVER', 'AFTER_LAST_ATTEMPT', 'AFTER_CLOSE'], {
    message: 'Chế độ xem đáp án (answerReview) phải là NEVER, AFTER_LAST_ATTEMPT hoặc AFTER_CLOSE',
  })
  answerReview?: 'NEVER' | 'AFTER_LAST_ATTEMPT' | 'AFTER_CLOSE';

  /** Cho học viên xem lại các lựa chọn mình đã chọn sau khi nộp (CS-14) */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn cho xem lại bài đã làm (allowResponseReview) phải là true/false' })
  allowResponseReview?: boolean;

  /**
   * CS-12: xác nhận vẫn tăng lượt / gia hạn dù đã có học viên được xem đáp án
   * (thiếu xác nhận → 409 kèm mã ANSWERS_EXPOSED).
   */
  @IsOptional()
  @IsBoolean({ message: 'Xác nhận (acknowledgeAnswerExposure) phải là true/false' })
  acknowledgeAnswerExposure?: boolean;

  /** Cách tính điểm vào sổ khi làm nhiều lượt — đổi được cả sau khi xuất bản (điểm được tính lại) */
  @IsOptional()
  @IsIn(['HIGHEST', 'LATEST', 'AVERAGE'], {
    message: 'Cách tính điểm phải là HIGHEST, LATEST hoặc AVERAGE',
  })
  attemptGrading?: 'HIGHEST' | 'LATEST' | 'AVERAGE';

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn trộn câu hỏi phải là true/false' })
  shuffleQuestions?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn trộn đáp án phải là true/false' })
  shuffleChoices?: boolean;
}
