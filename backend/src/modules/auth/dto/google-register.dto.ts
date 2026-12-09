import { IsNotEmpty, IsString, IsIn, IsOptional, MaxLength } from 'class-validator';
import { UserRole } from '../../../generated/prisma/enums.js';
import { SELF_REGISTER_ROLES } from './register.dto.js';

export class GoogleRegisterDto {
  @IsNotEmpty({ message: 'Thiếu mã xác thực Google.' })
  @IsString({ message: 'Mã xác thực Google không hợp lệ.' })
  @MaxLength(4096, { message: 'Mã xác thực Google không hợp lệ.' })
  idToken: string;

  // CS-43: mặc định Học viên
  @IsOptional()
  @IsIn(SELF_REGISTER_ROLES, {
    message: 'Vai trò đăng ký không hợp lệ.',
  })
  role: UserRole = UserRole.STUDENT;
}
