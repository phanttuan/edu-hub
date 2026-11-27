import { IsBoolean, IsEnum, IsNotEmpty, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { GradeAggregation } from '../../../generated/prisma/enums.js';

export class UpdateGradeConfigDto {
  @IsNotEmpty({ message: 'Trọng số bài tập (assignmentWeight) không được để trống' })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Trọng số bài tập phải là số hợp lệ (tối đa 2 chữ số thập phân)' },
  )
  @Min(0, { message: 'Trọng số bài tập không được nhỏ hơn 0%' })
  @Max(100, { message: 'Trọng số bài tập không được lớn hơn 100%' })
  assignmentWeight!: number;

  @IsNotEmpty({ message: 'Trọng số đề kiểm tra (quizWeight) không được để trống' })
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Trọng số đề kiểm tra phải là số hợp lệ (tối đa 2 chữ số thập phân)' },
  )
  @Min(0, { message: 'Trọng số đề kiểm tra không được nhỏ hơn 0%' })
  @Max(100, { message: 'Trọng số đề kiểm tra không được lớn hơn 100%' })
  quizWeight!: number;

  /** CS-01: hoạt động đã quá hạn / đã đóng mà chưa có điểm tính là 0 trong điểm chính thức */
  @IsOptional()
  @IsBoolean({ message: 'Tùy chọn tính bài thiếu là 0 (missingAsZero) phải là true/false' })
  missingAsZero?: boolean;

  /** CS-07: cách gộp đầu điểm trong nhóm — MEAN_OF_PERCENT (trung bình tỉ lệ) | TOTAL_POINTS (theo tổng điểm) */
  @IsOptional()
  @IsEnum(GradeAggregation, { message: 'Cách tính điểm nhóm (aggregation) phải là MEAN_OF_PERCENT hoặc TOTAL_POINTS' })
  aggregation?: GradeAggregation;
}
