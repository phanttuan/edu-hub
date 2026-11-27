export type LessonStatusType = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

/** Loại hoạt động / tài nguyên (theo Moodle): Trang, Tệp, Thư mục, URL, Văn bản & phương tiện */
export type LessonTypeKey = 'PAGE' | 'FILE' | 'FOLDER' | 'URL' | 'LABEL';

/** Cách hiển thị FILE / URL */
export type LessonDisplayMode = 'AUTO' | 'EMBED' | 'DOWNLOAD' | 'OPEN' | 'NEW_WINDOW';

export interface LessonSettings {
  display?: LessonDisplayMode;
  showDescription?: boolean;
  showSize?: boolean;
  showType?: boolean;
  folderDisplay?: 'PAGE' | 'INLINE';
}

export interface LessonPayload {
  title?: string;
  description?: string;
  content?: string;
  externalUrl?: string;
  settings?: LessonSettings;
  status?: 'DRAFT' | 'PUBLISHED';
  /** Chuyển bài học sang topic khác trong cùng khóa học (kéo thả trên trang khóa học) */
  moduleId?: string;
}

/** Tệp đính kèm — không có storageKey; xem / tải luôn qua /resources/:id/preview|download */
export interface ResourceDto {
  id: string;
  parentType: 'LESSON' | 'SUBMISSION';
  fileName: string;
  fileSizeBytes: string;
  mimeType: string;
  createdAt: string;
}

export interface LessonDto {
  id: string;
  moduleId: string;
  title: string;
  type: LessonTypeKey;
  description?: string | null;
  /** HTML đã được backend làm sạch */
  content: string;
  externalUrl?: string | null;
  settings?: LessonSettings | null;
  orderIndex: number;
  status: LessonStatusType;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  isCompleted?: boolean;
  completedAt?: string | null;
  resources?: ResourceDto[];
}

/** Mức nhận thức theo thang Bloom (thấp → cao) */
export type BloomLevel = 'REMEMBER' | 'UNDERSTAND' | 'APPLY' | 'ANALYZE' | 'EVALUATE' | 'CREATE';

/** Mục tiêu học tập của một chủ đề (CH-166) */
export interface LearningObjectiveDto {
  id: string;
  content: string;
  bloomLevel: BloomLevel;
  orderIndex: number;
}

/** Một mục tiêu gửi lên khi lưu; `aiRequestId` có khi mục tiêu lấy từ gợi ý AI */
export interface LearningObjectiveInput {
  /** Mã mục tiêu đang có — gửi lại để giữ liên kết với câu hỏi; bỏ trống với mục tiêu mới */
  id?: string;
  content: string;
  bloomLevel: BloomLevel;
  aiRequestId?: string;
}

export interface ObjectiveSuggestionsDto {
  suggestions: { content: string; bloomLevel: BloomLevel }[];
  requestId: string;
}

export interface ModuleDto {
  hiddenFromCourse?: boolean;
  plannedWeek?: number | null;
  id: string;
  courseId: string;
  title: string;
  orderIndex: number;
  /** Module "Chung" mặc định: luôn đứng đầu, không xóa / đổi tên / kéo thả */
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  lessons: LessonDto[];
  lessonCount?: number;
  learningObjectives?: LearningObjectiveDto[];
}

export interface CourseOwnerSummaryDto {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
}

/**
 * Môn học (Course) kèm cây nội dung Module → Lesson và tiến độ học tập.
 * Trả về từ GET /courses/:courseId/content
 */
export interface CourseContentDto {
  startDate?: string | null;
  endDate?: string | null;
  weekCount?: number | null;
  id: string;
  ownerId: string;
  /** Chỉ có với giáo viên / admin (CS-22) */
  courseCode?: string;
  name: string;
  description?: string | null;
  status: 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
  /** Nhận học viên mới bằng mã khóa học (CS-21) */
  joinEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  owner?: CourseOwnerSummaryDto;
  modules: ModuleDto[];
  moduleCount?: number;
  totalLessons?: number;
  completedLessons?: number;
  /** CS-26: tiến độ tính cả bài tập đã nộp và đề kiểm tra đã làm */
  totalItems?: number;
  completedItems?: number;
  totalAssignments?: number;
  submittedAssignments?: number;
  totalQuizzes?: number;
  attemptedQuizzes?: number;
  progressPercent?: number;
}

/** Tiến độ tổng hợp một khóa học viên đang học — GET /me/course-progress */
export interface CourseProgressSummaryDto {
  id: string;
  /** Không còn trả cho học viên (CS-22) — luôn undefined */
  courseCode?: string;
  name: string;
  description?: string | null;
  status: 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
  updatedAt: string;
  owner?: { id: string; fullName: string; avatarUrl?: string | null };
  moduleCount: number;
  totalLessons: number;
  completedLessons: number;
  /** CS-26: bài học + bài tập + đề kiểm tra */
  totalItems?: number;
  completedItems?: number;
  progressPercent: number;
}
