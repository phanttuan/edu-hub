import {
  Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
  Max,
  ArrayMaxSize,
} from 'class-validator';
import { SCORE_MAX } from '../../../common/constants/score.js';
import { QuestionType } from '../../../generated/prisma/enums.js';
import { CreateQuestionChoiceDto } from './create-question.dto.js';

/**
 * PATCH câu hỏi trong ngân hàng.
 * - Chỉ đổi setId/điểm mặc định: cập nhật trực tiếp.
 * - Đổi nội dung/loại/đáp án: nếu câu hỏi chưa được quiz nào dùng thì cập nhật trực tiếp,
 *   nếu đã được dùng thì tạo phiên bản mới (version + 1) và giữ nguyên bản cũ ở trạng thái RETIRED.
 */
export class UpdateQuestionDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Nội dung câu hỏi phải là chuỗi' })
  @IsNotEmpty({ message: 'Nội dung câu hỏi không được để trống' })
  @MaxLength(5000, { message: 'Nội dung câu hỏi quá dài' })
  content?: string;

  @IsOptional()
  @IsEnum(QuestionType, {
    message: 'Loại câu hỏi phải là SINGLE hoặc MULTIPLE',
  })
  questionType?: QuestionType;

  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Điểm mặc định phải là số, tối đa 2 chữ số thập phân' },
  )
  @Max(SCORE_MAX, { message: `Điểm mặc định không được vượt quá ${SCORE_MAX}` })
  @Min(0.01, { message: 'Điểm mặc định phải lớn hơn hoặc bằng 0.01' })
  defaultScore?: number;

  /** null = chuyển câu hỏi về "Chưa phân bộ" */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Matches(/^[1-9]\d*$/, { message: 'Mã bộ câu hỏi (setId) không hợp lệ' })
  setId?: string | null;

  /** Giải thích vì sao đáp án đúng (không bắt buộc) */
  @IsOptional()
  @IsString({ message: 'Giải thích đáp án phải là chuỗi' })
  @MaxLength(1500, { message: 'Giải thích đáp án tối đa 1.500 ký tự' })
  explanation?: string;

  /** Mục tiêu học tập mà câu hỏi đo lường — null = bỏ gắn (không bắt buộc) */
  @IsOptional()
  @Matches(/^[1-9]\d{0,17}$/, { message: 'Mã mục tiêu học tập không hợp lệ' })
  objectiveId?: string | null;

  @IsOptional()
  @IsArray({ message: 'Danh sách lựa chọn phải là mảng' })
  @ArrayMinSize(2, { message: 'Câu hỏi phải có ít nhất 2 lựa chọn' })
  @ValidateNested({ each: true })
  @Type(() => CreateQuestionChoiceDto)
  @ArrayMaxSize(20, { message: 'Câu hỏi có tối đa 20 lựa chọn' })
  choices?: CreateQuestionChoiceDto[];
}
