import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  Matches,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  AiFeature,
  AiRequestStatus,
  CourseStatus,
  UserRole,
  UserStatus,
} from '../../../generated/prisma/enums.js';
import { UpdateCourseStatusDto } from '../../course/dto/update-course-status.dto.js';

const trim = ({ obj, key }: { obj: Record<string, unknown>; key: string }) => {
  const value = obj[key];
  return typeof value === 'string' ? value.trim() : value;
};

export class AdminListQueryDto {
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(255)
  search?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  page: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 20;
}

export class AdminUsersQueryDto extends AdminListQueryDto {
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;
}

export class AdminCoursesQueryDto extends AdminListQueryDto {
  @IsOptional()
  @IsEnum(CourseStatus)
  status?: CourseStatus;
}

export class AdminUserStatusDto {
  @IsEnum(UserStatus)
  status: UserStatus;

  // Lý do khóa được hiển thị cho chính người dùng ở màn đăng nhập (CS-48) → giới hạn theo cột lock_reason (500)
  @IsString({ message: 'Lý do không hợp lệ' })
  @Transform(trim)
  @MinLength(1, { message: 'Vui lòng nhập lý do' })
  @MaxLength(500, { message: 'Lý do tối đa 500 ký tự' })
  reason: string;
}

/** Mời / tạo người dùng (CS-48): hệ thống sinh mật khẩu tạm, gửi email, bắt đổi mật khẩu ở lần đăng nhập đầu */
export class AdminCreateUserDto {
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @MaxLength(255, { message: 'Email tối đa 255 ký tự' })
  email: string;

  @IsString({ message: 'Họ và tên không hợp lệ' })
  @Transform(trim)
  @MinLength(2, { message: 'Họ và tên cần ít nhất 2 ký tự' })
  @MaxLength(100, { message: 'Họ và tên tối đa 100 ký tự' })
  fullName: string;

  @IsEnum(UserRole, { message: 'Vai trò người dùng không hợp lệ' })
  role: UserRole;
}

/** Đổi vai trò người dùng (CS-48) */
export class AdminUserRoleDto {
  @IsIn(Object.values(UserRole), { message: 'Vai trò người dùng không hợp lệ' })
  role: UserRole;

  @IsString({ message: 'Lý do không hợp lệ' })
  @Transform(trim)
  @MinLength(1, { message: 'Vui lòng nhập lý do' })
  @MaxLength(1000, { message: 'Lý do tối đa 1000 ký tự' })
  reason: string;
}

/** Thao tác cần lý do: buộc đặt lại mật khẩu, buộc đăng xuất (CS-48) */
export class AdminReasonDto {
  @IsString({ message: 'Lý do không hợp lệ' })
  @Transform(trim)
  @MinLength(1, { message: 'Vui lòng nhập lý do' })
  @MaxLength(1000, { message: 'Lý do tối đa 1000 ký tự' })
  reason: string;
}

export class AdminCourseStatusDto extends UpdateCourseStatusDto {
  @IsString()
  @Transform(trim)
  @MinLength(1)
  @MaxLength(1000)
  reason: string;
}

export class AdminAuditLogsQueryDto extends AdminListQueryDto {
  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(100)
  action?: string;

  @IsOptional()
  @IsString()
  @Transform(trim)
  @MaxLength(100)
  entityType?: string;

  @IsOptional()
  @IsString()
  @Transform(trim)
  @Matches(/^\d+$/)
  @MaxLength(19)
  actorId?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  from?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  to?: string;

  // Mã đối tượng (vd. id người dùng / khóa học bị tác động)
  @IsOptional()
  @IsString()
  @Transform(trim)
  @Matches(/^\d+$/)
  @MaxLength(19)
  entityId?: string;
}

export class AdminAiUsageQueryDto extends AdminListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([7, 30, 90])
  days: number = 30;

  @IsOptional()
  @IsEnum(AiFeature)
  feature?: AiFeature;

  @IsOptional()
  @IsEnum(AiRequestStatus)
  status?: AiRequestStatus;
}
