import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class LoginDto {
  @IsNotEmpty({ message: 'Vui lòng nhập email.' })
  @IsEmail({}, { message: 'Email không đúng định dạng.' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu.' })
  @IsString({ message: 'Mật khẩu không hợp lệ.' })
  @MaxLength(128, { message: 'Mật khẩu không hợp lệ.' })
  password: string;

  /**
   * Ghi nhớ đăng nhập (mặc định: có). `false` → cookie phiên, đóng trình duyệt là phải đăng nhập lại.
   * Chuỗi "true"/"false" (form) được đổi đúng thay vì để implicit conversion biến "false" thành true.
   */
  @IsOptional()
  @Transform(({ obj }) => (obj.rememberMe === 'false' ? false : obj.rememberMe === 'true' ? true : obj.rememberMe))
  @IsBoolean({ message: 'Tùy chọn ghi nhớ đăng nhập không hợp lệ.' })
  rememberMe?: boolean;

  @IsOptional()
  @IsString({ message: 'Mã xác minh bảo mật không hợp lệ.' })
  @MaxLength(4096, { message: 'Mã xác minh bảo mật không hợp lệ.' })
  turnstileToken?: string;
}
