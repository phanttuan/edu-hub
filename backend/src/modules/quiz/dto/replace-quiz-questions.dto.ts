import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  ValidateNested,
} from 'class-validator';

export class ReplaceQuizQuestionItemDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã câu hỏi (questionId) phải là chuỗi' })
  @IsNotEmpty({ message: 'Mã câu hỏi (questionId) không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã câu hỏi (questionId) không hợp lệ' })
  questionId!: string;

  /** Không truyền → dùng QuestionBank.defaultScore */
  @IsOptional()
  @IsNumber({}, { message: 'Điểm của câu hỏi phải là số' })
  @Min(0.01, { message: 'Điểm của câu hỏi phải lớn hơn hoặc bằng 0.01' })
  maxScore?: number;

  /** Không truyền → theo thứ tự trong mảng */
  @IsOptional()
  @IsInt({ message: 'Thứ tự câu hỏi (orderIndex) phải là số nguyên' })
  @Min(1, { message: 'Thứ tự câu hỏi (orderIndex) phải lớn hơn hoặc bằng 1' })
  orderIndex?: number;
}

/** PUT /courses/:courseId/quizzes/:quizId/questions — thay toàn bộ danh sách câu hỏi của đề (chỉ DRAFT) */
export class ReplaceQuizQuestionsDto {
  @IsArray({ message: 'Danh sách câu hỏi phải là mảng' })
  @ArrayMaxSize(500, { message: 'Số câu hỏi trong đề vượt quá giới hạn' })
  @ValidateNested({ each: true })
  @Type(() => ReplaceQuizQuestionItemDto)
  questions!: ReplaceQuizQuestionItemDto[];
}
