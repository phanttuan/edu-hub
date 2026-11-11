import { IsNotEmpty, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
  PASSWORD_PATTERN_MESSAGE,
} from '../../modules/auth/dto/register.dto.js';

export class ChangePasswordDto {
  @IsString({ message: 'Mật khẩu hiện tại phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu hiện tại' })
  @MaxLength(128, { message: 'Mật khẩu hiện tại không hợp lệ' })
  currentPassword: string;

  // Áp dụng cùng chính sách mật khẩu với lúc đăng ký (độ dài + chữ hoa/thường/số)
  @IsString({ message: 'Mật khẩu mới phải là chuỗi' })
  @IsNotEmpty({ message: 'Vui lòng nhập mật khẩu mới' })
  @MinLength(PASSWORD_MIN_LENGTH, { message: 'Mật khẩu mới phải có tối thiểu 8 ký tự' })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: 'Mật khẩu mới không được vượt quá 64 ký tự' })
  @Matches(PASSWORD_PATTERN, { message: PASSWORD_PATTERN_MESSAGE })
  newPassword: string;
}
