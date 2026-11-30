import type { SubmissionStatus } from './assignment';

export interface SubmissionStudentDto {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
}

/** Tệp đính kèm của bài nộp (1 tệp) — xem / tải qua /resources/:id/preview|download */
export interface SubmissionFileDto {
  id: string;
  fileName: string;
  fileSizeBytes: string;
  mimeType: string;
  createdAt: string;
}

export interface SubmissionDto {
  id: string;
  assignmentId: string;
  studentId: string;
  student: SubmissionStudentDto;
  status: SubmissionStatus;
  /** Bài làm văn bản (HTML đã được backend làm sạch) */
  content: string | null;
  isLate: boolean;
  submittedAt: string;
  /** CS-10: thời điểm nộp lần đầu (giữ nguyên khi học viên sửa bài) */
  firstSubmittedAt: string;
  updatedAt: string;
  /** Điểm đã chấm ("8.50") — null khi chưa chấm */
  score: string | null;
  /** Nhận xét của giáo viên (HTML đã làm sạch) */
  feedback: string | null;
  gradedAt: string | null;
  file: SubmissionFileDto | null;
}

export interface GradeSubmissionPayload {
  score: number;
  feedback?: string;
  /** CS-09: submittedAt của bài nộp đang xem — học viên nộp lại sau đó → 409 */
  expectedSubmittedAt?: string;
}

export type SubmissionBlockReason =
  | 'DRAFT'
  | 'CLOSED'
  | 'NOT_OPEN'
  | 'PAST_DUE'
  | 'PAST_CUTOFF'
  | 'COURSE_ARCHIVED'
  | 'COURSE_CLOSED'
  | 'GRADED'
  | 'GRADE_RECORDED';

/** Cửa sổ nộp bài tại thời điểm server trả về */
export interface SubmissionWindowDto {
  isPastDue: boolean;
  canSubmit: boolean;
  wouldBeLate: boolean;
  reason: SubmissionBlockReason | null;
  /** Hạn nộp hiệu lực của học viên (gồm hạn riêng — CS-15) */
  dueAt?: string;
  /** Hạn chót nhận bài trễ hiệu lực (CS-04) */
  cutoffAt?: string | null;
  hasPersonalDeadline?: boolean;
}

/** Quy tắc tệp nộp — backend là nguồn sự thật, frontend dùng để kiểm tra sớm */
export interface SubmissionFileRulesDto {
  maxFileBytes: number;
  blockedExtensions: string[];
}

/** GET /courses/:courseId/assignments/:assignmentId/submission */
/** Điểm ghi sổ của học viên cho bài tập (có thể có khi chưa nộp: giáo viên nhập trong sổ điểm) */
export interface AssignmentGradeDto {
  score: string;
  feedback: string | null;
  gradedAt: string;
}

export interface MySubmissionResponse {
  submission: SubmissionDto | null;
  grade: AssignmentGradeDto | null;
  /** CS-05: đã chấm nhưng giáo viên chưa công bố điểm */
  gradeHidden?: boolean;
  window: SubmissionWindowDto;
  rules: SubmissionFileRulesDto;
  serverTime: string;
}

export interface SubmissionSummaryDto {
  enrolled: number;
  submitted: number;
  notSubmitted: number;
  late: number;
  graded: number;
}

/** GET /courses/:courseId/assignments/:assignmentId/submissions (giáo viên) */
export interface TeacherSubmissionListResponse {
  summary: SubmissionSummaryDto;
  window: SubmissionWindowDto;
  rows: {
    student: SubmissionStudentDto;
    submission: SubmissionDto | null;
    grade: AssignmentGradeDto | null;
    /** CS-15: hạn riêng của học viên (null = theo hạn chung) */
    override?: { dueAt: string | null; cutoffAt: string | null } | null;
    /** Đã quá hạn hiệu lực của học viên này */
    isPastDue?: boolean;
  }[];
}
