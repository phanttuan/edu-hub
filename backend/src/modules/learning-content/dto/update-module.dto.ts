import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateModuleDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Tên chủ đề không hợp lệ' })
  @IsNotEmpty({ message: 'Tên chủ đề không được để trống' })
  @MaxLength(255, { message: 'Tên chủ đề tối đa 255 ký tự' })
  title: string;
}
