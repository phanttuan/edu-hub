import { IsEmail, IsNotEmpty, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
  PASSWORD_PATTERN_MESSAGE,
} from './register.dto.js';

/** Bước 1 quên mật khẩu: gửi mã OTP đặt lại tới email */
export class ForgotPasswordDto {
  @IsNotEmpty({ message: 'Địa chỉ email không được để trống.' })
  @IsEmail({}, { message: 'Địa chỉ email không đúng định dạng.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  email: string;
}

/** Bước 2 quên mật khẩu: nhập OTP + mật khẩu mới */
export class ResetPasswordDto extends ForgotPasswordDto {
  @IsNotEmpty({ message: 'Mã xác thực OTP không được để trống.' })
  @IsString({ message: 'Mã OTP phải là chuỗi ký tự.' })
  @Length(6, 6, { message: 'Mã OTP gồm đúng 6 chữ số.' })
  @Matches(/^[0-9]{6}$/, { message: 'Mã OTP chỉ bao gồm các chữ số từ 0 đến 9.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  otp: string;

  @IsNotEmpty({ message: 'Mật khẩu mới không được để trống.' })
  @IsString({ message: 'Mật khẩu mới phải là chuỗi ký tự.' })
  @MinLength(PASSWORD_MIN_LENGTH, { message: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Mật khẩu mới không được vượt quá 64 ký tự.' })
  @Matches(PASSWORD_PATTERN, { message: PASSWORD_PATTERN_MESSAGE })
  newPassword: string;
}
