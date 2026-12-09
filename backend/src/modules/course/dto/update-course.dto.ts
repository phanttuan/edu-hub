import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateCourseDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tên khóa học không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập tên khóa học' })
  @MaxLength(255, { message: 'Tên khóa học tối đa 255 ký tự' })
  name?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Mô tả khóa học không hợp lệ' })
  @MaxLength(2000, { message: 'Mô tả khóa học tối đa 2000 ký tự' })
  description?: string;

  /** CS-21: nhận học viên mới bằng mã khóa học (tách khỏi trạng thái "Đã kết thúc") */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn nhận học viên không hợp lệ' })
  joinEnabled?: boolean;
}

