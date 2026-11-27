import { IsNotEmpty, IsString, IsIn, IsOptional, MaxLength } from 'class-validator';
import { UserRole } from '../../../generated/prisma/enums.js';
import { SELF_REGISTER_ROLES } from './register.dto.js';

export class GoogleRegisterDto {
  @IsNotEmpty({ message: 'Google ID Token không được để trống.' })
  @IsString({ message: 'Google ID Token phải là chuỗi ký tự.' })
  @MaxLength(4096, { message: 'Google ID Token không hợp lệ.' })
  idToken: string;

  // CS-43: mặc định Học viên
  @IsOptional()
  @IsIn(SELF_REGISTER_ROLES, {
    message: 'Vai trò người dùng phải là TEACHER hoặc STUDENT.',
  })
  role: UserRole = UserRole.STUDENT;
}
