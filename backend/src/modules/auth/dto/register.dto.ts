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
  @IsNotEmpty({ message: 'Vui lòng nhập họ và tên.' })
  @IsString({ message: 'Họ và tên không hợp lệ.' })
  @MinLength(2, { message: 'Họ và tên cần ít nhất 2 ký tự.' })
  @MaxLength(100, { message: 'Họ và tên tối đa 100 ký tự.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  fullName: string;

  @IsNotEmpty({ message: 'Vui lòng nhập email.' })
  @IsEmail({}, { message: 'Email không đúng định dạng.' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  email: string;

  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu.' })
  @IsString({ message: 'Mật khẩu không hợp lệ.' })
  @MinLength(PASSWORD_MIN_LENGTH, {
    message: 'Mật khẩu cần ít nhất 8 ký tự.',
  })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Mật khẩu tối đa 64 ký tự.' })
  @Matches(PASSWORD_PATTERN, {
    message: PASSWORD_PATTERN_MESSAGE,
  })
  password: string;

  // Mặc định Học viên. Người dùng có thể chọn Giáo viên khi tự đăng ký.
  @IsOptional()
  @IsIn(SELF_REGISTER_ROLES, {
    message: 'Vai trò đăng ký không hợp lệ.',
  })
  role: UserRole = UserRole.STUDENT;

  @IsOptional()
  @IsString({ message: 'Mã xác minh bảo mật không hợp lệ.' })
  @MaxLength(4096, { message: 'Mã xác minh bảo mật không hợp lệ.' })
  turnstileToken?: string;
}
