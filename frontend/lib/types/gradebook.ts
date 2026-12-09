export type GradeCategoryType = 'ASSIGNMENT' | 'QUIZ';
export type GradingMethodType = 'MANUAL' | 'AUTO';
export type GradeActivityStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';
export type GradeActorType = 'USER' | 'SYSTEM';

/** CS-07: cách gộp đầu điểm trong một nhóm */
export type GradeAggregationType = 'MEAN_OF_PERCENT' | 'TOTAL_POINTS';

export interface GradeConfigDto {
  courseId?: string;
  assignmentWeight: string;
  quizWeight: string;
  /** CS-01: hoạt động quá hạn / đã đóng chưa có điểm tính 0 trong điểm chính thức */
  missingAsZero: boolean;
  aggregation: GradeAggregationType;
  isDefault: boolean;
  updatedAt: string | null;
}

export interface GradebookItemDto {
  id: string;
  category: GradeCategoryType;
  sourceId: string;
  title: string;
  maxScore: string;
  status: GradeActivityStatus;
  dueAt: string;
  /** CS-05: bài tập công bố điểm thủ công chưa công bố (chỉ có trong sổ điểm giáo viên) */
  gradesHidden?: boolean;
}

export interface GradeScoreSetDto {
  assignmentAvg: string | null;
  quizAvg: string | null;
  finalScore: string | null;
}

export interface GradebookStudentCellDto {
  score: string;
  scoreOn10: string;
  gradingMethod: GradingMethodType;
  gradedAt: string;
}

export interface GradebookStudentRowDto {
  student: {
    id: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    joinedAt: string;
  };
  grades: Record<string, GradebookStudentCellDto | null>;
  assignmentAvg: string | null;
  assignmentGradedCount: number;
  quizAvg: string | null;
  quizGradedCount: number;
  finalScore: string | null;
  weightNormalized: boolean;
  /** CS-01: điểm tạm tính — chỉ các bài đã có điểm */
  provisional: GradeScoreSetDto;
  /** Đầu điểm đã quá hạn / đã đóng mà chưa có điểm */
  missingItemIds: string[];
  /** CS-10: đầu điểm bài tập có bài nộp đang chờ chấm */
  pendingItemIds?: string[];
}

export interface GradebookMatrixResponse {
  course: {
    id: string;
    name: string;
    courseCode: string;
    status: 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
  };
  config: GradeConfigDto;
  items: GradebookItemDto[];
  rows: GradebookStudentRowDto[];
  averages: {
    items: Record<string, string | null>;
    assignmentAvg: string | null;
    quizAvg: string | null;
    finalScore: string | null;
  };
  summary: {
    studentCount: number;
    assignmentItemCount: number;
    quizItemCount: number;
    fullyGradedStudentCount: number;
    partiallyGradedStudentCount: number;
    ungradedStudentCount: number;
  };
}

export interface UpdateGradeConfigPayload {
  assignmentWeight: number;
  quizWeight: number;
  missingAsZero?: boolean;
  aggregation?: GradeAggregationType;
}

// ---------------------------------------------------------------------------
// Sửa điểm thủ công + lịch sử điểm (giáo viên)
// ---------------------------------------------------------------------------

/** Một ô điểm đầy đủ (kèm nhận xét) — trả về sau khi sửa điểm hoặc trong lịch sử / trang học viên */
export interface GradeCellDto {
  score: string;
  scoreOn10: string;
  feedback: string | null;
  gradingMethod: GradingMethodType;
  /** Đề kiểm tra chấm tự động nhưng giáo viên đã sửa tay → điểm tự động không đè lại */
  overridden: boolean;
  gradedAt: string;
  gradedBy: string | null;
}

export interface GradeHistoryEntryDto {
  id: string;
  oldScore: string | null;
  /** null = điểm đã bị xóa / bỏ chấm */
  newScore: string | null;
  /** CS-06: các trường dưới chỉ có trong lịch sử giáo viên xem (học viên chỉ thấy thời điểm + điểm cũ → mới) */
  oldFeedback?: string | null;
  newFeedback?: string | null;
  actorType?: GradeActorType;
  actorName?: string;
  reason?: string | null;
  changedAt: string;
}

export interface UpdateGradePayload {
  score: number;
  /** Không gửi → giữ nhận xét cũ; null / chuỗi rỗng → xóa */
  feedback?: string | null;
  reason?: string;
}

export interface UpdateGradeResponse extends GradeCellDto {
  gradeItemId: string;
  studentId: string;
  category: GradeCategoryType;
  maxScore: string;
}

export interface GradeHistoryResponse {
  gradeItemId: string;
  studentId: string;
  current: GradeCellDto | null;
  history: GradeHistoryEntryDto[];
}

export type GradebookExportFormat = 'csv' | 'xlsx';

// ---------------------------------------------------------------------------
// Học viên xem điểm của mình
// ---------------------------------------------------------------------------

export interface MyCourseGradeItemDto extends GradebookItemDto {
  /** Trung bình lớp theo thang điểm gốc của đầu điểm */
  classAverage: string | null;
  /** Trung bình lớp quy đổi thang 10 */
  classAverageOn10: string | null;
  /** Ẩn khi lớp có quá ít học viên có điểm (tránh suy ra điểm bạn cùng lớp) */
  classAverageHidden: boolean;
  /** CS-05: giáo viên chưa công bố điểm */
  gradeHidden?: boolean;
  /** CS-01: đã quá hạn / đã đóng mà chưa có điểm */
  missing?: boolean;
  grade: GradeCellDto | null;
  history: GradeHistoryEntryDto[];
}

export interface MyCourseGradesResponse {
  course: {
    id: string;
    name: string;
    status: 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
    teacherName: string;
  };
  config: { assignmentWeight: string; quizWeight: string; missingAsZero?: boolean; aggregation?: GradeAggregationType };
  items: MyCourseGradeItemDto[];
  summary: {
    /** CS-01: điểm tạm tính (chỉ bài đã chấm) */
    provisional?: GradeScoreSetDto;
    missingCount?: number;
    assignmentAvg: string | null;
    assignmentGradedCount: number;
    assignmentItemCount: number;
    quizAvg: string | null;
    quizGradedCount: number;
    quizItemCount: number;
    finalScore: string | null;
    weightNormalized: boolean;
    gradedCount: number;
    itemCount: number;
  };
  classAverages: {
    assignmentAvg: string | null;
    quizAvg: string | null;
    finalScore: string | null;
    minGradedStudents: number;
  };
}
