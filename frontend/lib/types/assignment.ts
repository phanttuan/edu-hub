export type BackendAssignmentStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

export type SubmissionStatus = 'SUBMITTED' | 'GRADED';

/** Tóm tắt bài nộp của chính học viên gắn kèm bài tập (chi tiết lấy ở submission-api) */
export interface AssignmentMySubmissionDto {
  id: string;
  status: SubmissionStatus;
  isLate: boolean;
  submittedAt: string;
  /** CS-10: thời điểm nộp lần đầu */
  firstSubmittedAt?: string;
}

/** Số bài đã nộp / nộp trễ — chỉ có trong danh sách của giáo viên */
export interface AssignmentSubmissionStatsDto {
  submitted: number;
  late: number;
}

/**
 * Dữ liệu bài tập trả về từ Backend (/courses/:courseId/assignments).
 * Lưu ý: maxScore được backend serialize dưới dạng chuỗi thập phân ("10.00"),
 * các trường định danh (id, courseId, createdBy, gradeItemId) đều là string.
 */
export interface AssignmentDto {
  hiddenFromCourse?: boolean;
  id: string;
  courseId: string;
  moduleId: string;
  createdBy: string;
  title: string;
  description?: string | null;
  /** Chuỗi số thập phân từ Prisma Decimal, ví dụ: "10.00" */
  maxScore: string;
  openAt: string;
  dueAt: string;
  status: BackendAssignmentStatus;
  publishedAt?: string | null;
  /** Tùy chọn nộp bài do giáo viên thiết lập */
  allowLateSubmission: boolean;
  allowTextSubmission: boolean;
  allowFileSubmission: boolean;
  /** CS-04: hạn chót nhận bài trễ (null = nhận bài trễ tới khi đóng) */
  cutoffAt: string | null;
  /** CS-05: công bố điểm thủ công — học viên chỉ thấy điểm sau khi giáo viên công bố */
  manualGradeRelease: boolean;
  /** Thời điểm giáo viên bấm "Công bố điểm" (null = chưa công bố) */
  gradesReleasedAt: string | null;
  /** Vị trí trong chủ đề — cùng dãy số với Lesson.orderIndex (kéo thả xen kẽ) */
  orderIndex: number;
  createdAt: string;
  updatedAt: string;
  gradeItemId?: string;
  mySubmission?: AssignmentMySubmissionDto | null;
  submissionStats?: AssignmentSubmissionStatsDto;
  /** Học viên: mô tả bị ẩn vì chưa tới giờ mở (CS-10) */
  descriptionHidden?: boolean;
  /** Học viên: dueAt / cutoffAt là hạn riêng giáo viên đặt cho mình (CS-15) */
  hasPersonalDeadline?: boolean;
}

/** CS-15: hạn riêng của một học viên */
export interface AssignmentOverrideDto {
  studentId: string;
  studentName: string | null;
  studentEmail: string | null;
  dueAt: string | null;
  cutoffAt: string | null;
  updatedAt: string;
}

export interface UpsertAssignmentOverridePayload {
  dueAt?: string | null;
  cutoffAt?: string | null;
}

/** Tùy chọn nộp bài — dùng chung cho payload tạo / cập nhật */
export interface AssignmentSubmissionOptions {
  allowLateSubmission?: boolean;
  allowTextSubmission?: boolean;
  allowFileSubmission?: boolean;
  /** CS-04: ISO, phải ≥ dueAt; chỉ có ý nghĩa khi allowLateSubmission. null = bỏ hạn chót */
  cutoffAt?: string | null;
  /** CS-05: bật chế độ công bố điểm thủ công */
  manualGradeRelease?: boolean;
}

/**
 * Payload gửi lên khi tạo bài tập mới (POST /courses/:courseId/assignments).
 * Lưu ý: maxScore gửi lên phải là kiểu number (>= 0.01).
 */
export interface CreateAssignmentPayload extends AssignmentSubmissionOptions {
  moduleId: string;
  title: string;
  description?: string;
  maxScore: number;
  openAt: string;
  dueAt: string;
}

/**
 * Payload gửi lên khi cập nhật bài tập ở trạng thái DRAFT (PATCH /courses/:courseId/assignments/:assignmentId).
 * Lưu ý: maxScore (nếu có) gửi lên phải là kiểu number (>= 0.01).
 */
export interface UpdateAssignmentPayload extends AssignmentSubmissionOptions {
  /**
   * CS-02: đổi thang điểm khi đã có điểm — true: quy đổi điểm cũ theo tỉ lệ; false: giữ nguyên điểm.
   * Không gửi khi đã có điểm → máy chủ trả 409 để hỏi giáo viên.
   */
  rescale?: boolean;
  moduleId?: string;
  title?: string;
  description?: string;
  maxScore?: number;
  openAt?: string;
  dueAt?: string;
}
