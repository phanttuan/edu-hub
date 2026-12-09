import type {
  AnswerReviewMode,
  AttemptGradingMethod,
  BloomLevel,
  CourseStatus,
  GradeAggregation,
  LessonStatus,
  LessonType,
  ActivityStatus,
} from '../../src/generated/prisma/enums.js';

/**
 * Mọi mốc thời gian trong danh mục tính bằng SỐ NGÀY so với lúc chạy seed (âm = quá khứ, dương = tương lai).
 * Mở bài lúc 07:00, hạn chót lúc 23:59 của ngày đó (giờ Việt Nam) — trừ khi ghi rõ theo giờ.
 * Nhờ vậy chạy seed hôm nào cũng có đủ "sắp hạn", "quá hạn", "chưa mở"…
 */

export interface LessonSpec {
  title: string;
  /** Mặc định: có files → FILE (1 tệp) / FOLDER (nhiều tệp); có url → URL; còn lại PAGE */
  type?: LessonType;
  content?: string;
  description?: string;
  url?: string;
  /** [tên tệp, dung lượng KB] — tệp mẫu, không có thật trên kho lưu trữ */
  files?: [string, number][];
  settings?: Record<string, unknown>;
  status?: LessonStatus;
  /** Đã chuyển vào thùng rác cách đây N ngày */
  deletedDaysAgo?: number;
}

export interface OverrideSpec {
  student: string;
  due?: number;
  cutoff?: number;
}

export interface AssignmentSpec {
  title: string;
  description?: string;
  maxScore?: number;
  open: number;
  due: number;
  /** Hạn chót tính theo giờ kể từ lúc seed (ghi đè `due`) — vd. 5 = còn 5 tiếng */
  dueHours?: number;
  cutoff?: number;
  allowLate?: boolean;
  text?: boolean;
  file?: boolean;
  status?: ActivityStatus;
  /** Công bố điểm thủ công: 'pending' = đã chấm nhưng CHƯA công bố, 'released' = đã công bố */
  manualRelease?: 'pending' | 'released';
  hidden?: boolean;
  deletedDaysAgo?: number;
  /** Tỉ lệ học viên nộp bài (0–1), nhân thêm theo năng lực từng người */
  submitRate?: number;
  /** Tỉ lệ bài nộp trễ (chỉ khi cho phép nộp trễ và đã quá hạn) */
  lateRate?: number;
  /** Tỉ lệ bài nộp đã chấm (mặc định: 1 nếu đã quá hạn hơn 3 ngày, 0 nếu chưa) */
  gradedRate?: number;
  /** Số học viên được chấm điểm mà KHÔNG có bài nộp trên hệ thống (nộp giấy) */
  paperGrades?: number;
  /** Số bài giáo viên đã sửa điểm (có lịch sử điểm 2 lần) */
  regrades?: number;
  overrides?: OverrideSpec[];
  /** Học viên không bao giờ nộp bài này (để test trạng thái "chưa nộp") */
  skip?: string[];
}

export interface QuizOverrideSpec {
  student: string;
  extraAttempts?: number;
  extraMinutes?: number;
  due?: number;
}

export interface QuizSpec {
  title: string;
  instructions?: string;
  /** Chỉ số câu hỏi trong ngân hàng câu hỏi của khóa */
  questions: number[];
  /** Điểm từng câu (mặc định 1) — cùng độ dài với `questions` */
  scores?: number[];
  open: number;
  due: number;
  duration?: number;
  maxAttempts?: number;
  grading?: AttemptGradingMethod;
  review?: AnswerReviewMode;
  responseReview?: boolean;
  scoring?: boolean;
  shuffleQuestions?: boolean;
  shuffleChoices?: boolean;
  status?: ActivityStatus;
  /** Giáo viên đóng đề sớm cách đây N ngày */
  closedDaysAgo?: number;
  hidden?: boolean;
  deletedDaysAgo?: number;
  /** Tỉ lệ học viên làm bài (mặc định 0.92 với đề đã mở) */
  participation?: number;
  /** Xác suất làm thêm một lượt (khi còn lượt) */
  retakeRate?: number;
  /** Học viên đang làm dở (lượt IN_PROGRESS còn hạn) */
  inProgress?: string[];
  /** Học viên có lượt IN_PROGRESS đã hết giờ (hệ thống sẽ tự chốt) */
  expired?: string[];
  /** Học viên không làm đề này */
  skip?: string[];
  overrides?: QuizOverrideSpec[];
  /** Vị trí câu (0-based trong đề) được chấm lại kiểu "cho điểm tất cả" */
  creditAll?: number;
  /** Giáo viên sửa tay điểm trong sổ điểm (ghi đè điểm tự động) */
  manualGrades?: { student: string; score: number; feedback?: string; reason: string }[];
}

export interface ModuleSpec {
  title: string;
  /** Tuần dự kiến trong kế hoạch giảng dạy */
  week?: number;
  hidden?: boolean;
  deletedDaysAgo?: number;
  lessons: LessonSpec[];
  assignments?: AssignmentSpec[];
  quizzes?: QuizSpec[];
  /** Mục tiêu học tập (Bloom) của chủ đề */
  objectives?: [string, BloomLevel][];
}

export interface QuestionSpec {
  content: string;
  /** Đáp án; đánh dấu đáp án đúng bằng tiền tố "*" (nhiều đáp án đúng → câu MULTIPLE) */
  choices: string[];
  explanation?: string;
  /** Độ khó (−2 dễ … 2 khó) — quyết định tỉ lệ trả lời đúng */
  difficulty?: number;
  /** Tiêu đề bài học nguồn */
  lesson?: string;
  /** [vị trí chủ đề, vị trí mục tiêu] */
  objective?: [number, number];
  skill?: string;
  /** Câu hỏi đã ngừng dùng (RETIRED) */
  retired?: boolean;
}

export interface EventSpec {
  title: string;
  day: number;
  hour?: number;
  minutes?: number;
  location?: string;
  description?: string;
  link?: { type: 'LESSON' | 'ASSIGNMENT' | 'QUIZ'; title: string };
  /** Sự kiện đã báo cho lớp rồi bị giáo viên hủy (xóa) */
  cancelled?: boolean;
}

export interface AnnouncementSpec {
  title: string;
  content: string;
  hoursAgo: number;
  cancelled?: boolean;
}

export interface AiDraftSpec {
  lesson: string;
  content: string;
  choices: string[];
  explanation: string;
  status?: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  edited?: boolean;
}

export interface CourseSpec {
  code: string;
  name: string;
  description: string;
  owner: string;
  status: CourseStatus;
  joinEnabled?: boolean;
  /** Kế hoạch học kỳ: đang ở tuần `now` / tổng `count` tuần (now ≤ 0: chưa khai giảng). null = chưa đặt lịch */
  schedule: { now: number; count: number } | null;
  students: string[];
  /** Học viên bị giáo viên gỡ khỏi lớp (cách đây N ngày) */
  removed?: { student: string; daysAgo: number }[];
  /** Học viên tự rời lớp */
  left?: { student: string; daysAgo: number }[];
  gradeConfig?: { assignmentWeight: number; quizWeight: number; missingAsZero?: boolean; aggregation?: GradeAggregation };
  modules: ModuleSpec[];
  questions?: QuestionSpec[];
  events?: EventSpec[];
  announcements?: AnnouncementSpec[];
  aiDrafts?: AiDraftSpec[];
  /** Kịch bản kiểm thử nổi bật của khóa (xuất ra Excel) */
  scenarios: string[];
}
