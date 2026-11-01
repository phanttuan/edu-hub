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
  @IsString({ message: 'Họ và tên phải là chuỗi' })
  @IsNotEmpty({ message: 'Họ và tên không được để trống' })
  @Length(2, 100, { message: 'Họ và tên phải từ 2 đến 100 ký tự' })
  fullName: string;

  // Chuỗi rỗng / null = xóa avatar; nếu có giá trị thì phải là URL http(s) hợp lệ, tối đa 500 ký tự (cột DB VarChar(500))
  @IsOptional()
  @ValidateIf((o) => typeof o.avatarUrl !== 'string' || o.avatarUrl.trim() !== '')
  @IsString({ message: 'Đường dẫn avatar phải là chuỗi' })
  @MaxLength(500, { message: 'Đường dẫn avatar không được vượt quá 500 ký tự' })
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'Đường dẫn avatar phải là URL hợp lệ bắt đầu bằng http:// hoặc https://' },
  )
  avatarUrl?: string | null;
}
