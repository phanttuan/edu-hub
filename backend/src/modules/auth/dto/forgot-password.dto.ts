import { IsEmail, IsNotEmpty, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
  PASSWORD_PATTERN_MESSAGE,
} from './register.dto.js';

/** Bước 1 quên mật khẩu: gửi mã OTP đặt lại tới email */
export class ForgotPasswordDto {
  @IsNotEmpty({ message: 'Vui lòng nhập email.' })
  @IsEmail({}, { message: 'Email không đúng định dạng.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  email: string;

  @IsOptional()
  @IsString({ message: 'Mã xác minh bảo mật không hợp lệ.' })
  @MaxLength(4096, { message: 'Mã xác minh bảo mật không hợp lệ.' })
  turnstileToken?: string;
}

/** Bước 2 quên mật khẩu: nhập OTP + mật khẩu mới */
export class ResetPasswordDto extends ForgotPasswordDto {
  @IsNotEmpty({ message: 'Vui lòng nhập mã OTP.' })
  @IsString({ message: 'Mã OTP không hợp lệ.' })
  @Length(6, 6, { message: 'Mã OTP gồm đúng 6 chữ số.' })
  @Matches(/^[0-9]{6}$/, { message: 'Mã OTP chỉ gồm 6 chữ số.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  otp: string;

  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu mới.' })
  @IsString({ message: 'Mật khẩu mới không hợp lệ.' })
  @MinLength(PASSWORD_MIN_LENGTH, { message: 'Mật khẩu mới cần ít nhất 8 ký tự.' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Mật khẩu mới tối đa 64 ký tự.' })
  @Matches(PASSWORD_PATTERN, { message: PASSWORD_PATTERN_MESSAGE })
  newPassword: string;
}
