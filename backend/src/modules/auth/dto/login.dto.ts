import { IsBoolean, IsEmail, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';

export class LoginDto {
  @IsNotEmpty({ message: 'Địa chỉ email không được để trống.' })
  @IsEmail({}, { message: 'Địa chỉ email không đúng định dạng.' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsNotEmpty({ message: 'Mật khẩu không được để trống.' })
  @IsString({ message: 'Mật khẩu phải là chuỗi ký tự.' })
  @MaxLength(128, { message: 'Mật khẩu không hợp lệ.' })
  password: string;

  /**
   * Ghi nhớ đăng nhập (mặc định: có). `false` → cookie phiên, đóng trình duyệt là phải đăng nhập lại.
   * Chuỗi "true"/"false" (form) được đổi đúng thay vì để implicit conversion biến "false" thành true.
   */
  @IsOptional()
  @Transform(({ obj }) => (obj.rememberMe === 'false' ? false : obj.rememberMe === 'true' ? true : obj.rememberMe))
  @IsBoolean({ message: 'Tùy chọn ghi nhớ đăng nhập phải là true/false.' })
  rememberMe?: boolean;
}
