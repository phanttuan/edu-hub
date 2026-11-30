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
  @IsString({ message: 'Mã chủ đề không hợp lệ' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề không hợp lệ' })
  moduleId?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề đề kiểm tra không hợp lệ' })
  @IsNotEmpty({ message: 'Tiêu đề đề kiểm tra không được để trống' })
  @MaxLength(255, {
    message: 'Tiêu đề đề kiểm tra không được vượt quá 255 ký tự',
  })
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Hướng dẫn làm bài không hợp lệ' })
  @MaxLength(200_000, { message: 'Hướng dẫn làm bài quá dài (tối đa 200.000 ký tự)' })
  instructions?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Thời gian mở đề không hợp lệ' },
  )
  @IsNotEmpty({ message: 'Thời gian mở đề không được để trống' })
  openAt?: string;

  @IsOptional()
  @IsDateString(
    {},
    { message: 'Hạn đóng đề không hợp lệ' },
  )
  @IsNotEmpty({ message: 'Hạn đóng đề không được để trống' })
  dueAt?: string;

  @IsOptional()
  @IsInt({ message: 'Thời lượng làm bài phải là số phút nguyên' })
  @Min(1, { message: 'Thời lượng làm bài phải lớn hơn hoặc bằng 1 phút' })
  @Max(1440, { message: 'Thời lượng làm bài không được vượt quá 1440 phút' })
  durationMinutes?: number;

  @IsOptional()
  @IsInt({ message: 'Số lần làm bài tối đa phải là số nguyên' })
  @Min(1, { message: 'Số lần làm bài tối đa phải lớn hơn hoặc bằng 1' })
  @Max(100, { message: 'Số lần làm bài tối đa không được vượt quá 100' })
  maxAttempts?: number;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn chấm điểm không hợp lệ' })
  scoringEnabled?: boolean;

  /** Thời điểm cho học viên xem đáp án đúng (CS-14) */
  @IsOptional()
  @IsIn(['NEVER', 'AFTER_LAST_ATTEMPT', 'AFTER_CLOSE'], {
    message: 'Chế độ xem đáp án không hợp lệ',
  })
  answerReview?: 'NEVER' | 'AFTER_LAST_ATTEMPT' | 'AFTER_CLOSE';

  /** Cho học viên xem lại các lựa chọn mình đã chọn sau khi nộp (CS-14) */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn xem lại bài làm không hợp lệ' })
  allowResponseReview?: boolean;

  /**
   * CS-12: xác nhận vẫn tăng lượt / gia hạn dù đã có học viên được xem đáp án
   * (thiếu xác nhận → 409 kèm mã ANSWERS_EXPOSED).
   */
  @IsOptional()
  @IsBoolean({ message: 'Xác nhận lộ đáp án không hợp lệ' })
  acknowledgeAnswerExposure?: boolean;

  /** Cách tính điểm vào sổ khi làm nhiều lượt — đổi được cả sau khi xuất bản (điểm được tính lại) */
  @IsOptional()
  @IsIn(['HIGHEST', 'LATEST', 'AVERAGE'], {
    message: 'Cách tính điểm không hợp lệ',
  })
  attemptGrading?: 'HIGHEST' | 'LATEST' | 'AVERAGE';

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn trộn câu hỏi không hợp lệ' })
  shuffleQuestions?: boolean;

  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn trộn đáp án không hợp lệ' })
  shuffleChoices?: boolean;
}
