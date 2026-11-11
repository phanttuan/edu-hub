import { IsNumber, Min, Max } from 'class-validator';
import { SCORE_MAX } from '../../../common/constants/score.js';

export class UpdateQuizQuestionDto {
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm của câu hỏi phải là số, tối đa 2 chữ số thập phân' },
  )
  @Max(SCORE_MAX, {
    message: `Điểm của câu hỏi không được vượt quá ${SCORE_MAX}`,
  })
  @Min(0.01, { message: 'Điểm của câu hỏi phải lớn hơn hoặc bằng 0.01' })
  maxScore!: number;
}
