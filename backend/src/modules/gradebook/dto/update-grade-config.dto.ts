import { IsNotEmpty, IsNumber, Max, Min } from 'class-validator';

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
}
