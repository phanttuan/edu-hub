import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** POST …/quizzes/:quizId/questions/:quizQuestionId/regrade — chấm lại một câu (CS-11) */
export class RegradeQuestionDto {
  /** CHANGE_ANSWER: đổi đáp án đúng · CREDIT_ALL: cho điểm tất cả · DROP: loại câu (điểm tối đa = 0) */
  @IsIn(['CHANGE_ANSWER', 'CREDIT_ALL', 'DROP'], {
    message: 'Kiểu chấm lại (mode) phải là CHANGE_ANSWER, CREDIT_ALL hoặc DROP',
  })
  mode!: 'CHANGE_ANSWER' | 'CREDIT_ALL' | 'DROP';

  /** Bắt buộc với CHANGE_ANSWER: mã các lựa chọn đúng mới (theo bản chụp câu hỏi của đề) */
  @IsOptional()
  @IsArray({ message: 'Danh sách đáp án đúng mới phải là mảng' })
  @ArrayMaxSize(50, { message: 'Danh sách đáp án đúng mới vượt quá giới hạn' })
  @Matches(/^[1-9]\d*$/, { each: true, message: 'Mã đáp án không hợp lệ' })
  correctChoiceIds?: string[];

  /** Ghi chú lý do (ghi vào lịch sử điểm và nhật ký) */
  @IsOptional()
  @IsString({ message: 'Lý do chấm lại phải là chuỗi' })
  @MaxLength(200, { message: 'Lý do chấm lại tối đa 200 ký tự' })
  reason?: string;
}
