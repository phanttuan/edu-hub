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
  @IsString({ message: 'Mã chủ đề không hợp lệ' })
  @IsNotEmpty({ message: 'Mã chủ đề không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề không hợp lệ' })
  moduleId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tiêu đề đề kiểm tra không hợp lệ' })
  @IsNotEmpty({ message: 'Tiêu đề đề kiểm tra không được để trống' })
  @MaxLength(255, {
    message: 'Tiêu đề đề kiểm tra không được vượt quá 255 ký tự',
  })
  title!: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Hướng dẫn làm bài không hợp lệ' })
  @MaxLength(200_000, { message: 'Hướng dẫn làm bài quá dài (tối đa 200.000 ký tự)' })
  instructions?: string;

  @IsDateString(
    {},
    { message: 'Thời gian mở đề không hợp lệ' },
  )
  @IsNotEmpty({ message: 'Thời gian mở đề không được để trống' })
  openAt!: string;

  @IsDateString(
    {},
    { message: 'Hạn đóng đề không hợp lệ' },
  )
  @IsNotEmpty({ message: 'Hạn đóng đề không được để trống' })
  dueAt!: string;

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

  /**
   * Thời điểm cho học viên xem đáp án đúng (CS-14): không bao giờ / sau lượt cuối của học viên / sau khi đề đóng.
   * Mặc định NEVER.
   */
  @IsOptional()
  @IsIn(['NEVER', 'AFTER_LAST_ATTEMPT', 'AFTER_CLOSE'], {
    message: 'Chế độ xem đáp án không hợp lệ',
  })
  answerReview?: 'NEVER' | 'AFTER_LAST_ATTEMPT' | 'AFTER_CLOSE';

  /** Cho học viên xem lại các lựa chọn mình đã chọn (không kèm đáp án đúng) sau khi nộp (CS-14). Mặc định true. */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn xem lại bài làm không hợp lệ' })
  allowResponseReview?: boolean;

  /** Cách tính điểm vào sổ khi làm nhiều lượt (mặc định HIGHEST) */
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
