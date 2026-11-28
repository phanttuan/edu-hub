import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, ValidateNested } from 'class-validator';
import { LessonStatus } from '../../../generated/prisma/enums.js';
import { LessonSettingsDto } from './lesson-settings.dto.js';

/** Giống CreateLessonDto nhưng không có `type` — loại bài không đổi được sau khi tạo (như Moodle) */
export class UpdateLessonDto {
  /** Chuyển bài học sang chủ đề khác trong cùng khóa học (kéo thả trên trang khóa học) */
  @IsString({ message: 'Mã chủ đề không hợp lệ' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã chủ đề không hợp lệ' })
  @IsOptional()
  moduleId?: string;

  @IsString({ message: 'Tên bài học không hợp lệ' })
  @MaxLength(255, { message: 'Tên tối đa 255 ký tự' })
  @IsOptional()
  title?: string;

  @IsString({ message: 'Mô tả không hợp lệ' })
  @IsOptional()
  @MaxLength(50_000, { message: 'Mô tả tối đa 50.000 ký tự' })
  description?: string;

  @IsString({ message: 'Nội dung không hợp lệ' })
  @IsOptional()
  @MaxLength(200_000, { message: 'Nội dung tối đa 200.000 ký tự' })
  content?: string;

  @IsString({ message: 'Liên kết không hợp lệ' })
  @MaxLength(2048, { message: 'Liên kết tối đa 2048 ký tự' })
  @IsOptional()
  externalUrl?: string;

  @ValidateNested()
  @Type(() => LessonSettingsDto)
  @IsOptional()
  settings?: LessonSettingsDto;

  // CS-29: ARCHIVED không có ngữ nghĩa với bài học → chỉ nhận Nháp / Công bố
  @IsIn([LessonStatus.DRAFT, LessonStatus.PUBLISHED], { message: 'Trạng thái bài học không hợp lệ' })
  @IsOptional()
  status?: LessonStatus;
}
