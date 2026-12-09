import { toStrictNumber } from '../../../common/utils/strict-number.js';
import { Transform } from 'class-transformer';
import { IsDateString, IsNumber, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import {
  FEEDBACK_MAX_LENGTH,
  FEEDBACK_TOO_LONG_MESSAGE,
} from '../../../common/constants/feedback.js';

/** Body của PUT /courses/:courseId/assignments/:assignmentId/submissions/:submissionId/grade */
export class GradeSubmissionDto {
  /** Điểm trong khoảng 0..maxScore của bài tập (kiểm tra ở service) */
  @Transform(toStrictNumber)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Điểm chỉ nhận tối đa 2 chữ số thập phân' })
  @Min(0, { message: 'Điểm không được âm' })
  score!: number;

  /** Nhận xét (HTML từ trình soạn thảo — được làm sạch trước khi lưu) */
  @IsOptional()
  @IsString({ message: 'Nhận xét không hợp lệ' })
  @MaxLength(FEEDBACK_MAX_LENGTH, { message: FEEDBACK_TOO_LONG_MESSAGE })
  feedback?: string;

  /**
   * CS-09: thời điểm nộp (submittedAt) của bài nộp giáo viên đang xem. Học viên đã nộp lại sau đó
   * → 409 "bài nộp vừa thay đổi, hãy tải lại". Không gửi → không kiểm tra (tương thích ngược).
   */
  @IsOptional()
  @IsDateString({}, { message: 'Thời điểm nộp bài đối chiếu không hợp lệ' })
  expectedSubmittedAt?: string;
}
