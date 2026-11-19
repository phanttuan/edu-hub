import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { BloomLevel } from '../../../generated/prisma/enums.js';
import { BLOOM_LEVELS, OBJECTIVE_MAX_LENGTH, OBJECTIVE_MIN_LENGTH } from './learning-objective.operation.js';

/** Số mục tiêu tối đa của một chủ đề */
export const MAX_OBJECTIVES_PER_MODULE = 10;

export class LearningObjectiveItemDto {
  /** Mã mục tiêu đang có (bỏ trống với mục tiêu mới) — giữ mã để liên kết câu hỏi ↔ mục tiêu không bị mất */
  @IsOptional()
  @Matches(/^[1-9]\d{0,17}$/, { message: 'Mã mục tiêu không hợp lệ' })
  id?: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.normalize('NFC').trim().replace(/\s+/g, ' ') : value))
  @IsString({ message: 'Nội dung mục tiêu phải là chuỗi' })
  @MinLength(OBJECTIVE_MIN_LENGTH, { message: `Mỗi mục tiêu cần ít nhất ${OBJECTIVE_MIN_LENGTH} ký tự` })
  @MaxLength(OBJECTIVE_MAX_LENGTH, { message: `Mỗi mục tiêu tối đa ${OBJECTIVE_MAX_LENGTH} ký tự` })
  content!: string;

  @IsIn(BLOOM_LEVELS, { message: 'Mức nhận thức không hợp lệ' })
  bloomLevel!: BloomLevel;

  /** Mã lần gọi AI đã gợi ý mục tiêu này (bỏ trống nếu giáo viên tự viết) */
  @IsOptional()
  @Matches(/^[1-9]\d{0,17}$/, { message: 'Mã gợi ý AI không hợp lệ' })
  aiRequestId?: string;
}

/** Lưu toàn bộ danh sách mục tiêu của một chủ đề: mục có mã được cập nhật, mục mới được thêm, mục vắng mặt bị xóa */
export class SaveLearningObjectivesDto {
  @IsArray({ message: 'Danh sách mục tiêu phải là mảng' })
  @ArrayMaxSize(MAX_OBJECTIVES_PER_MODULE, { message: `Mỗi chủ đề có tối đa ${MAX_OBJECTIVES_PER_MODULE} mục tiêu` })
  @ValidateNested({ each: true })
  @Type(() => LearningObjectiveItemDto)
  objectives!: LearningObjectiveItemDto[];
}
