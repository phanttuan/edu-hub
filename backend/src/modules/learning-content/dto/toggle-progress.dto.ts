import { IsBoolean, IsOptional } from 'class-validator';

export class ToggleProgressDto {
  @IsBoolean({ message: 'Trạng thái hoàn thành không hợp lệ' })
  @IsOptional()
  isCompleted?: boolean;
}
