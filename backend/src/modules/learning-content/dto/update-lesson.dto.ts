import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { LessonStatus } from '../../../generated/prisma/enums.js';
import { LessonSettingsDto } from './lesson-settings.dto.js';

/** Giống CreateLessonDto nhưng không có `type` — loại bài không đổi được sau khi tạo (như Moodle) */
export class UpdateLessonDto {
  /** Chuyển bài học sang chủ đề khác trong cùng khóa học (kéo thả trên trang khóa học) */
  @IsString({ message: 'Mã chủ đề phải là chuỗi' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề không hợp lệ' })
  @IsOptional()
  moduleId?: string;

  @IsString({ message: 'Tên phải là chuỗi ký tự' })
  @MaxLength(255, { message: 'Tên tối đa 255 ký tự' })
  @IsOptional()
  title?: string;

  @IsString({ message: 'Mô tả phải là chuỗi' })
  @IsOptional()
  @MaxLength(50_000, { message: 'Mô tả quá dài (tối đa 50.000 ký tự)' })
  description?: string;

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
