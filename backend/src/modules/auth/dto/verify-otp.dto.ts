import { IsEmail, IsNotEmpty, IsString, Length, Matches } from 'class-validator';
import { Transform } from 'class-transformer';

export class VerifyOtpDto {
  @IsNotEmpty({ message: 'Vui lòng nhập email.' })
  @IsEmail({}, { message: 'Email không đúng định dạng.' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsNotEmpty({ message: 'Vui lòng nhập mã OTP.' })
  @IsString({ message: 'Mã OTP không hợp lệ.' })
  @Length(6, 6, { message: 'Mã OTP gồm đúng 6 chữ số.' })
  @Matches(/^[0-9]{6}$/, { message: 'Mã OTP chỉ gồm 6 chữ số.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  otp: string;
}
