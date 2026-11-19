import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { CreateQuestionDto } from '../dto/create-question.dto.js';
import { GENERATE_MAX, type GenerationMode } from './generate-questions.operation.js';

/** Body của POST /lessons/:lessonId/ai-questions */
export class GenerateAiQuestionsDto {
  @Type(() => Number)
  @IsInt({ message: 'Số câu phải là số nguyên' })
  @Min(1, { message: 'Cần sinh ít nhất 1 câu' })
  @Max(GENERATE_MAX, { message: `Mỗi lần sinh tối đa ${GENERATE_MAX} câu` })
  count!: number;

  @IsIn(['SINGLE', 'MULTIPLE', 'MIXED'], { message: 'Loại câu hỏi phải là SINGLE, MULTIPLE hoặc MIXED' })
  mode!: GenerationMode;
}

/**
 * Body của POST /ai-questions/:id/accept — bản câu hỏi giáo viên chấp nhận (có thể đã sửa),
 * kiểm tra theo đúng quy tắc của câu hỏi nhập tay trong ngân hàng.
 */
/** `objectiveId` (kế thừa) ở đây phải là mục tiêu của chủ đề chứa bài nguồn — service kiểm tra thêm */
export class AcceptAiQuestionDto extends CreateQuestionDto {}

export class ListAiQuestionsQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'ACCEPTED', 'REJECTED'], { message: 'Trạng thái không hợp lệ' })
  status?: 'PENDING' | 'ACCEPTED' | 'REJECTED';
}
