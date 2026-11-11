import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Min,
  Max,
} from 'class-validator';
import { SCORE_MAX } from '../../../common/constants/score.js';

export class AddQuizQuestionDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() : String(value ?? ''),
  )
  @IsString({ message: 'Mã câu hỏi (questionId) phải là chuỗi' })
  @IsNotEmpty({ message: 'Mã câu hỏi (questionId) không được để trống' })
  @Matches(/^[1-9]\d*$/, { message: 'Mã câu hỏi (questionId) không hợp lệ' })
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
}
