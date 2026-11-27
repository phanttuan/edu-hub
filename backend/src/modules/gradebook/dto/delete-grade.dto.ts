import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Body của DELETE /courses/:courseId/gradebook/items/:gradeItemId/students/:studentId.
 * CS-10: lý do xóa điểm đi trong body (không qua query string — tránh lọt vào nhật ký truy cập).
 */
export class DeleteGradeDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Lý do phải là chuỗi ký tự' })
  @MaxLength(255, { message: 'Lý do tối đa 255 ký tự' })
  reason?: string;
}
