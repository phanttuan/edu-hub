import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class UpdateProfileDto {
  @IsString({ message: 'Họ và tên không hợp lệ' })
  @IsNotEmpty({ message: 'Vui lòng nhập họ và tên' })
  @Length(2, 100, { message: 'Họ và tên cần từ 2 đến 100 ký tự' })
  fullName: string;

  // Chuỗi rỗng / null = xóa avatar; nếu có giá trị thì phải là URL http(s) hợp lệ, tối đa 500 ký tự (cột DB VarChar(500))
  @IsOptional()
  @ValidateIf((o) => typeof o.avatarUrl !== 'string' || o.avatarUrl.trim() !== '')
  @IsString({ message: 'Ảnh đại diện không hợp lệ' })
  @MaxLength(500, { message: 'Liên kết ảnh đại diện tối đa 500 ký tự' })
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Liên kết ảnh đại diện phải bắt đầu bằng http:// hoặc https://' },
  )
  avatarUrl?: string | null;
}
