import { IsDateString, IsOptional } from 'class-validator';

/**
 * PUT /courses/:courseId/assignments/:assignmentId/overrides/:studentId (CS-15)
 * Hạn riêng cho một học viên. Trường bỏ trống / null → dùng hạn chung của bài tập.
 */
export class UpsertAssignmentOverrideDto {
  @IsOptional()
  @IsDateString({}, { message: 'Hạn nộp riêng (dueAt) phải là chuỗi ngày hợp lệ (ISO 8601)' })
  dueAt?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Hạn chót nộp trễ riêng (cutoffAt) phải là chuỗi ngày hợp lệ (ISO 8601)' })
  cutoffAt?: string | null;
}
