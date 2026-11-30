import { IsNotEmpty, IsString, Length, Matches } from 'class-validator';
import { Transform } from 'class-transformer';

export class JoinCourseDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString({ message: 'Mã khóa học không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập mã khóa học' })
  @Length(6, 12, { message: 'Mã khóa học cần từ 6 đến 12 ký tự' })
  @Matches(/^[A-Z0-9]+$/, { message: 'Mã khóa học chỉ gồm chữ in hoa và chữ số' })
  courseCode: string;
}

