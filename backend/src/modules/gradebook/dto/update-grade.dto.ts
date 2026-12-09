import { toStrictNumber } from '../../../common/utils/strict-number.js';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  FEEDBACK_MAX_LENGTH,
  FEEDBACK_TOO_LONG_MESSAGE,
} from '../../../common/constants/feedback.js';

/**
 * PATCH /courses/:courseId/gradebook/items/:gradeItemId/students/:studentId
 * Giáo viên chủ khóa học sửa / nhập điểm thủ công cho một ô trong sổ điểm.
 */
export class UpdateGradeDto {
  @Transform(toStrictNumber)
  @IsNotEmpty({ message: 'Vui lòng nhập điểm' })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm chỉ nhận tối đa 2 chữ số thập phân' },
  )
  @Min(0, { message: 'Điểm không được nhỏ hơn 0' })
  score!: number;

  /** Không gửi → giữ nhận xét cũ; null hoặc chuỗi rỗng → xóa nhận xét */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString({ message: 'Nhận xét không hợp lệ' })
  @MaxLength(FEEDBACK_MAX_LENGTH, { message: FEEDBACK_TOO_LONG_MESSAGE })
  feedback?: string | null;

  /** Lý do sửa điểm — lưu vào lịch sử điểm để tra cứu */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Lý do không hợp lệ' })
  @MaxLength(255, { message: 'Lý do tối đa 255 ký tự' })
  reason?: string;
}
