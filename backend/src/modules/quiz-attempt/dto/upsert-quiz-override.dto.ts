import { IsBoolean, IsDateString, IsInt, IsOptional, Max, Min, ValidateIf } from 'class-validator';

/** PUT …/quizzes/:quizId/overrides/:studentId — ngoại lệ riêng của một học viên (CS-15) */
export class UpsertQuizOverrideDto {
  /** Số lượt làm thêm ngoài số lượt của đề */
  @IsOptional()
  @IsInt({ message: 'Số lượt thêm phải là số nguyên' })
  @Min(0, { message: 'Số lượt thêm không được âm' })
  @Max(20, { message: 'Số lượt thêm tối đa là 20' })
  extraAttempts?: number;

  /** Số phút làm bài thêm (cộng vào thời lượng của mỗi lượt) */
  @IsOptional()
  @IsInt({ message: 'Số phút thêm phải là số nguyên' })
  @Min(0, { message: 'Số phút thêm không được âm' })
  @Max(1440, { message: 'Số phút thêm tối đa là 1440 phút' })
  extraMinutes?: number;

  /** Hạn đóng riêng (ISO 8601); null / bỏ trống = dùng hạn của đề */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsDateString({}, { message: 'Hạn riêng (dueAt) phải là chuỗi ngày hợp lệ (ISO 8601)' })
  dueAt?: string | null;

  /** CS-12: xác nhận vẫn cấp dù học viên đã được xem đáp án */
  @IsOptional()
  @IsBoolean({ message: 'Xác nhận (acknowledgeAnswerExposure) phải là true/false' })
  acknowledgeAnswerExposure?: boolean;
}
