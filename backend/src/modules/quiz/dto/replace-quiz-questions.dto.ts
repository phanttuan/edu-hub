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
  Max,
} from 'class-validator';
import { SCORE_MAX } from '../../../common/constants/score.js';

export class ReplaceQuizQuestionItemDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã câu hỏi không hợp lệ' })
  @IsNotEmpty({ message: 'Mã câu hỏi không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã câu hỏi không hợp lệ' })
  questionId!: string;

  /** Không truyền → dùng QuestionBank.defaultScore */
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm của câu hỏi phải là số, tối đa 2 chữ số thập phân' },
  )
  @Max(SCORE_MAX, {
    message: `Điểm của câu hỏi không được vượt quá ${SCORE_MAX}`,
  })
  @Min(0.01, { message: 'Điểm của câu hỏi phải lớn hơn hoặc bằng 0.01' })
  maxScore?: number;

  /** Không truyền → theo thứ tự trong mảng */
  @IsOptional()
  @IsInt({ message: 'Thứ tự câu hỏi phải là số nguyên' })
  @Min(1, { message: 'Thứ tự câu hỏi phải từ 1 trở lên' })
  orderIndex?: number;
}

/** PUT /courses/:courseId/quizzes/:quizId/questions — thay toàn bộ danh sách câu hỏi của đề (chỉ DRAFT) */
export class ReplaceQuizQuestionsDto {
  @IsArray({ message: 'Danh sách câu hỏi không hợp lệ' })
  @ArrayMaxSize(500, { message: 'Số câu hỏi trong đề vượt quá giới hạn' })
  @ValidateNested({ each: true })
  @Type(() => ReplaceQuizQuestionItemDto)
  questions!: ReplaceQuizQuestionItemDto[];
}
