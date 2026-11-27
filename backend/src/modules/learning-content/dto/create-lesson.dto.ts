import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { LessonStatus, LessonType } from '../../../generated/prisma/enums.js';
import { LessonSettingsDto } from './lesson-settings.dto.js';

export class CreateLessonDto {
  @IsEnum(LessonType, { message: 'Loại hoạt động / tài nguyên không hợp lệ' })
  type: LessonType;

  /** Bắt buộc với mọi loại trừ LABEL (tự sinh từ nội dung) — kiểm tra trong service */
  @IsString({ message: 'Tên phải là chuỗi ký tự' })
  @MaxLength(255, { message: 'Tên tối đa 255 ký tự' })
  @IsOptional()
  title?: string;

  @IsString({ message: 'Mô tả phải là chuỗi' })
  @IsOptional()
  @MaxLength(50_000, { message: 'Mô tả quá dài (tối đa 50.000 ký tự)' })
  description?: string;

  /** Nội dung HTML của PAGE / LABEL */
  @IsString({ message: 'Nội dung phải là chuỗi' })
  @IsOptional()
  @MaxLength(200_000, { message: 'Nội dung quá dài (tối đa 200.000 ký tự)' })
  content?: string;

  @IsString({ message: 'URL phải là chuỗi' })
  @MaxLength(2048, { message: 'URL tối đa 2048 ký tự' })
  @IsOptional()
  externalUrl?: string;

  @ValidateNested()
  @Type(() => LessonSettingsDto)
  @IsOptional()
  settings?: LessonSettingsDto;

  // CS-29: ARCHIVED không có ngữ nghĩa với bài học → chỉ nhận Nháp / Công bố
  @IsIn([LessonStatus.DRAFT, LessonStatus.PUBLISHED], { message: 'Trạng thái chỉ được là DRAFT (ẩn) hoặc PUBLISHED (hiện)' })
  @IsOptional()
  status?: LessonStatus;
}
