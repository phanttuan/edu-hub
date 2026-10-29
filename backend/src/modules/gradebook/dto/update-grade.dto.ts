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

/**
 * PATCH /courses/:courseId/gradebook/items/:gradeItemId/students/:studentId
 * Giáo viên chủ khóa học sửa / nhập điểm thủ công cho một ô trong sổ điểm.
 */
export class UpdateGradeDto {
  @IsNotEmpty({ message: 'Điểm (score) không được để trống' })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm phải là số hợp lệ (tối đa 2 chữ số thập phân)' },
  )
  @Min(0, { message: 'Điểm không được nhỏ hơn 0' })
  score!: number;

  /** Không gửi → giữ nhận xét cũ; null hoặc chuỗi rỗng → xóa nhận xét */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsString({ message: 'Nhận xét phải là chuỗi ký tự' })
  @MaxLength(5000, { message: 'Nhận xét tối đa 5000 ký tự' })
  feedback?: string | null;

  /** Lý do sửa điểm — lưu vào lịch sử điểm để tra cứu */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Lý do phải là chuỗi ký tự' })
  @MaxLength(255, { message: 'Lý do tối đa 255 ký tự' })
  reason?: string;
}
