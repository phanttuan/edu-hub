import {
  Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsNotEmpty, Matches, ValidateNested,
  ArrayMaxSize,
} from 'class-validator';

export class ReorderItemDto {
  @IsIn(['LESSON', 'ASSIGNMENT', 'QUIZ'], { message: 'Loại mục phải là LESSON, ASSIGNMENT hoặc QUIZ' })
  type!: 'LESSON' | 'ASSIGNMENT' | 'QUIZ';

  @IsNotEmpty({ message: 'Mã mục không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã mục không hợp lệ' })
  id!: string;
}

/** Thứ tự mới của toàn bộ mục (bài học + bài tập + đề kiểm tra) trong một chủ đề (CS-25) */
export class ReorderItemsDto {
  @IsArray({ message: 'Danh sách mục phải là mảng' })
  @ArrayMinSize(1, { message: 'Danh sách mục không được rỗng' })
  @ValidateNested({ each: true })
  @Type(() => ReorderItemDto)
  @ArrayMaxSize(1000, { message: 'Danh sách mục quá dài' })
  items!: ReorderItemDto[];
}
