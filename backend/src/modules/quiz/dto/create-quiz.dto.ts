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

export class CreateQuizDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã chủ đề (moduleId) phải là chuỗi' })
  @IsNotEmpty({ message: 'Mã chủ đề (moduleId) không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề (moduleId) không hợp lệ' })
  moduleId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề đề kiểm tra phải là chuỗi' })
  @IsNotEmpty({ message: 'Tiêu đề đề kiểm tra không được để trống' })
  @MaxLength(255, {
    message: 'Tiêu đề đề kiểm tra không được vượt quá 255 ký tự',
  })
  title!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Hướng dẫn làm bài phải là chuỗi' })
  @MaxLength(200_000, { message: 'Hướng dẫn làm bài quá dài (tối đa 200.000 ký tự)' })
  instructions?: string;

  @IsDateString(
    {},
    { message: 'Thời gian mở (openAt) phải là chuỗi ngày hợp lệ (ISO 8601)' },
  )
  @IsNotEmpty({ message: 'Thời gian mở (openAt) không được để trống' })
  openAt!: string;

  @IsDateString(
    {},
    { message: 'Hạn đóng (dueAt) phải là chuỗi ngày hợp lệ (ISO 8601)' },
  )
  @IsNotEmpty({ message: 'Hạn đóng (dueAt) không được để trống' })
  dueAt!: string;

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

  /**
   * Thời điểm cho học viên xem đáp án đúng (CS-14): không bao giờ / sau lượt cuối của học viên / sau khi đề đóng.
   * Mặc định NEVER.
   */
  @IsOptional()
  @IsIn(['NEVER', 'AFTER_LAST_ATTEMPT', 'AFTER_CLOSE'], {
    message: 'Chế độ xem đáp án (answerReview) phải là NEVER, AFTER_LAST_ATTEMPT hoặc AFTER_CLOSE',
  })
  answerReview?: 'NEVER' | 'AFTER_LAST_ATTEMPT' | 'AFTER_CLOSE';

  /** Cho học viên xem lại các lựa chọn mình đã chọn (không kèm đáp án đúng) sau khi nộp (CS-14). Mặc định true. */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn cho xem lại bài đã làm (allowResponseReview) phải là true/false' })
  allowResponseReview?: boolean;

  /** Cách tính điểm vào sổ khi làm nhiều lượt (mặc định HIGHEST) */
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
