import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { UserRole } from '../../../generated/prisma/enums.js';

/** Các vai trò được phép tự đăng ký (ADMIN chỉ do hệ thống cấp, không tự đăng ký) */
export const SELF_REGISTER_ROLES = [UserRole.TEACHER, UserRole.STUDENT] as const;

/** Quy tắc mật khẩu dùng chung cho đăng ký và đổi mật khẩu */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/;
export const PASSWORD_PATTERN_MESSAGE =
  'Mật khẩu cần gồm chữ hoa, chữ thường và chữ số.';

export class RegisterDto {
  @IsNotEmpty({ message: 'Họ và tên không được để trống.' })
  @IsString({ message: 'Họ và tên phải là chuỗi ký tự.' })
  @MinLength(2, { message: 'Họ và tên phải có tối thiểu 2 ký tự.' })
  @MaxLength(100, { message: 'Họ và tên không được vượt quá 100 ký tự.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  fullName: string;

  @IsNotEmpty({ message: 'Địa chỉ email không được để trống.' })
  @IsEmail({}, { message: 'Email không đúng định dạng (vd: name@domain.com).' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsNotEmpty({ message: 'Mật khẩu không được để trống.' })
  @IsString({ message: 'Mật khẩu phải là chuỗi ký tự.' })
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'Mật khẩu phải có tối thiểu 8 ký tự.',
  })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Mật khẩu không được vượt quá 64 ký tự.' })
  @Matches(PASSWORD_PATTERN, {
    message: PASSWORD_PATTERN_MESSAGE,
  })
  password: string;

  // CS-43: mặc định Học viên; Giáo viên chỉ khi email thuộc TEACHER_SIGNUP_DOMAINS (hoặc biến này để trống)
  @IsOptional()
  @IsIn(SELF_REGISTER_ROLES, {
    message: 'Vai trò người dùng phải là TEACHER hoặc STUDENT.',
  })
  role: UserRole = UserRole.STUDENT;
}
