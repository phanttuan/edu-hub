import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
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

  @IsString()
  @Transform(trim)
  @MinLength(1)
  @MaxLength(1000)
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
}
