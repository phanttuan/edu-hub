export type CalendarEventScope = 'PERSONAL' | 'COURSE';
export type CalendarItemType = 'EVENT' | 'TASK';
export type CalendarEventSource =
  | 'MANUAL'
  | 'ASSIGNMENT_DEADLINE'
  | 'QUIZ_DEADLINE';
export type DurationMode = 'WITHOUT_DURATION' | 'UNTIL' | 'DURATION_MINUTES';

export interface CalendarCourseRef {
  id: string;
  name: string;
  courseCode: string | null;
}

export type LinkedActivityType = 'LESSON' | 'ASSIGNMENT' | 'QUIZ';

/** Hoạt động liên quan của sự kiện khóa học (nút "Đi tới hoạt động") */
export interface CalendarLinkedActivity {
  type: LinkedActivityType;
  id: string;
  title: string;
  status: string;
}

/** Hoạt động có thể gắn vào sự kiện, nhóm theo topic */
export interface LinkableActivityGroup {
  moduleTitle: string;
  items: { type: LinkedActivityType; id: string; title: string; status: string }[];
}

export interface CalendarActivityOverview {
  title: string;
  /** HTML đã được máy chủ làm sạch khi lưu */
  descriptionHtml: string | null;
  openAt: string;
  dueAt: string;
  maxScore: string | null;
  allowLateSubmission: boolean;
  durationMinutes: number | null;
  maxAttempts: number | null;
  /** Tình trạng của chính học viên (null với giáo viên) */
  my: {
    state: 'NOT_SUBMITTED' | 'SUBMITTED' | 'GRADED' | 'NOT_ATTEMPTED' | 'ATTEMPTED';
    isLate: boolean;
    submittedAt: string | null;
    attemptsUsed: number | null;
    inProgress: boolean;
  } | null;
  /** Số học viên đã nộp / đã làm trên tổng học viên (chỉ giáo viên) */
  stats: { done: number; total: number } | null;
}

export interface CalendarEventDto {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  scope: CalendarEventScope;
  itemType: CalendarItemType;
  isCompleted: boolean;
  startAt: string;
  endAt: string;
  withoutDuration: boolean;
  sourceType: CalendarEventSource;
  sourceId: string | null;
  /** Trạng thái hoạt động nguồn — chỉ có ở sự kiện hạn bài tập / đề kiểm tra */
  sourceStatus?: 'PUBLISHED' | 'CLOSED';
  /** Tổng quan hoạt động nguồn (chỉ ở sự kiện hạn bài tập / đề kiểm tra) */
  activity?: CalendarActivityOverview;
  courseId: string | null;
  course: CalendarCourseRef | null;
  tagCourseId: string | null;
  tagCourse: CalendarCourseRef | null;
  createdBy: string | null;
  /** Máy chủ quyết định: chỉ người tạo (và với sự kiện khóa học: giáo viên phụ trách) mới sửa / xóa được */
  canEdit: boolean;
  /** Hoạt động liên quan (sự kiện khóa học); học viên chỉ nhận được khi hoạt động đã công bố */
  linkedActivity?: CalendarLinkedActivity | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCalendarEventPayload {
  title: string;
  scope: CalendarEventScope;
  itemType?: CalendarItemType;
  courseId?: string | null;
  tagCourseId?: string | null;
  startAt: string;
  endAt?: string | null;
  withoutDuration?: boolean;
  durationMinutes?: number;
  location?: string | null;
  description?: string | null;
  /** Chỉ sự kiện khóa học; null = bỏ liên kết */
  linkedType?: LinkedActivityType | null;
  linkedId?: string | null;
}

export interface UpdateCalendarEventPayload
  extends Partial<CreateCalendarEventPayload> {
  isCompleted?: boolean;
}
