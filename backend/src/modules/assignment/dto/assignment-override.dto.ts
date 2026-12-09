import { IsDateString, IsOptional } from 'class-validator';

/**
 * PUT /courses/:courseId/assignments/:assignmentId/overrides/:studentId (CS-15)
 * Hạn riêng cho một học viên. Trường bỏ trống / null → dùng hạn chung của bài tập.
 */
export class UpsertAssignmentOverrideDto {
  @IsOptional()
  @IsDateString({}, { message: 'Hạn nộp riêng không hợp lệ' })
  dueAt?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Hạn chót nộp trễ riêng không hợp lệ' })
  cutoffAt?: string | null;
}
