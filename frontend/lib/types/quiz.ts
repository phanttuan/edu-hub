import { translate } from '@/lib/i18n';
import type { PageMeta, Paginated } from './pagination';

export type QuizStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';
export type QuestionTypeKey = 'SINGLE' | 'MULTIPLE';
/** Cách tính điểm vào sổ khi được làm nhiều lượt */
export type AttemptGradingMethod = 'HIGHEST' | 'LATEST' | 'AVERAGE';
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED';
/** Thời điểm học viên được xem đáp án đúng (CS-14) */
export type AnswerReviewMode = 'NEVER' | 'AFTER_LAST_ATTEMPT' | 'AFTER_CLOSE';

export const ANSWER_REVIEW_LABEL: Record<AnswerReviewMode, string> = {
  get NEVER() {
    return translate('quizMeta.reviewNever');
  },
  get AFTER_LAST_ATTEMPT() {
    return translate('quizMeta.reviewAfterLastAttempt');
  },
  get AFTER_CLOSE() {
    return translate('quizMeta.reviewAfterClose');
  },
};

/** Tóm tắt lượt làm của chính học viên gắn kèm đề (danh sách trên trang khóa học) */
export interface QuizMyAttemptsDto {
  count: number;
  inProgressAttemptId: string | null;
  latestScore: string | null;
  bestScore: string | null;
  /** Điểm theo cách tính của đề (khớp điểm sổ) */
  gradeScore: string | null;
}

/** Lựa chọn đáp án được sao lưu trong snapshot của đề kiểm tra */
export interface QuizSnapshotChoice {
  id: string;
  content: string;
  isCorrect: boolean;
  orderIndex: number;
}

/** Snapshot câu hỏi tại thời điểm thêm vào đề — giáo viên thấy đáp án đúng, học viên không nhận trường này */
export interface QuizQuestionSnapshot {
  questionId: string;
  questionKey?: string;
  version?: number;
  content: string;
  questionType: QuestionTypeKey;
  defaultScore?: string;
  choices: QuizSnapshotChoice[];
  skill?: { id: string; name: string };
}

export interface QuizQuestionDto {
  id: string;
  quizId: string;
  questionId: string;
  orderIndex: number;
  maxScore: string;
  /** Câu đã được chấm lại kiểu "cho điểm tất cả" (CS-11); maxScore "0.00" = câu đã bị loại */
  creditAll?: boolean;
  questionSnapshot: QuizQuestionSnapshot;
  createdAt: string;
}

export interface QuizAttemptStatsDto {
  submitted: number;
  total: number;
}

/**
 * Đề kiểm tra trả về từ /courses/:courseId/quizzes.
 * `questions` chỉ xuất hiện với giáo viên — học viên không bao giờ nhận mảng này.
 */
export interface QuizDto {
  hiddenFromCourse?: boolean;
  id: string;
  courseId: string;
  moduleId: string;
  createdBy: string;
  title: string;
  instructions?: string | null;
  openAt: string;
  dueAt: string;
  durationMinutes?: number | null;
  maxAttempts: number;
  scoringEnabled: boolean;
  /** Thời điểm cho học viên xem đáp án đúng (CS-14) */
  answerReview: AnswerReviewMode;
  /** Cho học viên xem lại các lựa chọn mình đã chọn sau khi nộp (CS-14) */
  allowResponseReview: boolean;
  attemptGrading: AttemptGradingMethod;
  shuffleQuestions: boolean;
  shuffleChoices: boolean;
  /** Thứ tự trong chủ đề — chung một dãy với bài học và bài tập (CS-25) */
  orderIndex?: number;
  status: QuizStatus;
  publishedAt?: string | null;
  gradeItemId?: string | null;
  totalMaxScore: string;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
  attemptStats?: QuizAttemptStatsDto;
  myAttempts?: QuizMyAttemptsDto | null;
  questions?: QuizQuestionDto[];
}

/* =========================================================================
 * LƯỢT LÀM BÀI (CH-106 / CH-107)
 * ========================================================================= */

export type AttemptBlockReason =
  | 'DRAFT'
  | 'CLOSED'
  | 'NOT_OPEN'
  | 'PAST_DUE'
  | 'COURSE_ARCHIVED'
  | 'COURSE_CLOSED'
  | 'NO_QUESTIONS'
  | 'NO_ATTEMPTS_LEFT';

export interface AttemptWindowDto {
  canStart: boolean;
  reason: AttemptBlockReason | null;
  isPastDue: boolean;
  attemptsUsed: number;
  attemptsLeft: number;
  /** Số lượt tối đa của học viên này (đã cộng lượt thêm riêng — CS-15) */
  maxAttempts?: number;
  /** Hạn đóng áp dụng cho học viên này (hạn riêng nếu có) */
  dueAt?: string;
  inProgressAttemptId: string | null;
}

/** Ngoại lệ riêng của một học viên (CS-15) */
export interface QuizOverrideValue {
  extraAttempts: number;
  extraMinutes: number;
  dueAt: string | null;
}

export interface QuizOverrideDto extends QuizOverrideValue {
  id: string;
  studentId: string;
  student?: { id: string; fullName: string; email: string; avatarUrl?: string | null };
  updatedAt: string;
}

export interface UpsertQuizOverridePayload {
  extraAttempts?: number;
  extraMinutes?: number;
  dueAt?: string | null;
  acknowledgeAnswerExposure?: boolean;
}

/** 'REVEALED' = đã được xem đáp án; 'PENDING' = đề cho xem nhưng chưa tới lúc; 'HIDDEN' = không cho xem */
export type AnswerVisibility = 'REVEALED' | 'PENDING' | 'HIDDEN';

/** Chấm lại một câu hỏi của đề đã có lượt làm (CS-11) */
export type RegradeMode = 'CHANGE_ANSWER' | 'CREDIT_ALL' | 'DROP';

export interface RegradeQuestionPayload {
  mode: RegradeMode;
  correctChoiceIds?: string[];
  reason?: string;
}

export interface RegradeQuestionResult {
  mode: RegradeMode;
  regradedAttempts: number;
  changedAttempts: number;
  affectedStudents: number;
  manualGradesKept: number;
}

export interface AttemptSummaryDto {
  id: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string | null;
  submittedAt: string | null;
  totalScore: string | null;
}

/** GET …/attempts/me */
export interface MyQuizAttemptsResponse {
  attempts: AttemptSummaryDto[];
  window: AttemptWindowDto;
  gradeScore: string | null;
  /** Giáo viên đã sửa tay điểm này trong sổ điểm */
  gradeOverridden?: boolean;
  attemptGrading: AttemptGradingMethod;
  answerReview?: AnswerReviewMode;
  allowResponseReview?: boolean;
  /** Trạng thái xem đáp án của học viên này */
  answerVisibility?: AnswerVisibility;
  /** Ngoại lệ giáo viên cấp riêng (CS-15) */
  override?: QuizOverrideValue | null;
  inProgressDeadlineAt: string | null;
  serverTime: string;
}

/** Câu hỏi trong lượt — snapshot gửi cho học viên KHÔNG có isCorrect */
export interface AttemptQuestionDto {
  id: string;
  orderIndex: number;
  maxScore: string;
  snapshot: {
    questionId: string;
    content: string;
    questionType: QuestionTypeKey;
    choices: { id: string; content: string; orderIndex: number }[];
  };
  selectedChoiceIds: string[];
}

/** Lượt đang làm (POST …/attempts, GET …/attempts/:id mode IN_PROGRESS) */
export interface AttemptInProgressDto {
  id: string;
  quizId: string;
  /** Tên đề (máy chủ cũ có thể chưa trả) */
  quizTitle?: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string;
  deadlineAt: string;
  serverTime: string;
  questions: AttemptQuestionDto[];
}

export interface AttemptResultQuestionDto extends AttemptQuestionDto {
  /** null khi đáp án chưa được công bố (chỉ cho xem lại lựa chọn của mình — CS-14) */
  isCorrect: boolean | null;
  awardedScore: string | null;
  /** Chỉ có khi đề cho xem đáp án hoặc người xem là giáo viên */
  correctChoiceIds?: string[];
  /** Giải thích vì sao đáp án đúng — công bố cùng lúc với đáp án (null nếu câu không có lời giải thích) */
  explanation?: string | null;
  /** Câu đã được chấm lại kiểu "cho điểm tất cả" (CS-11) */
  creditAll?: boolean;
  /** Câu đã bị loại khỏi đề (điểm tối đa 0 — CS-11) */
  dropped?: boolean;
}

/** Kết quả lượt đã nộp */
export interface AttemptResultDto {
  id: string;
  quizId: string;
  /** Tên đề (máy chủ cũ có thể chưa trả) */
  quizTitle?: string;
  studentId: string;
  attemptNumber: number;
  status: AttemptStatus;
  startedAt: string | null;
  submittedAt: string | null;
  totalScore: string | null;
  totalMaxScore: string;
  correctCount: number;
  questionCount: number;
  answerReview?: AnswerReviewMode;
  answersRevealed: boolean;
  /** Đề cho xem đáp án nhưng chưa tới lúc (còn lượt làm / đề chưa đóng) */
  answersPending?: boolean;
  /** Được xem lại câu hỏi và lựa chọn của mình (CS-14) */
  responsesVisible?: boolean;
  questions: AttemptResultQuestionDto[];
  /** Chỉ có khi giáo viên xem */
  student?: { id: string; fullName: string; email: string; avatarUrl?: string | null } | null;
}

export type AttemptGetResponse =
  | { mode: 'IN_PROGRESS'; attempt: AttemptInProgressDto }
  | { mode: 'RESULT'; attempt: AttemptResultDto };

export interface AttemptAnswerInput {
  attemptQuestionId: string;
  choiceIds: string[];
}

export interface TeacherAttemptRowDto {
  student: { id: string; fullName: string; email: string; avatarUrl?: string | null };
  attempts: AttemptSummaryDto[];
  attemptCount: number;
  inProgress: boolean;
  bestScore: string | null;
  latestScore: string | null;
  gradeScore: string | null;
  /** Giáo viên đã sửa tay điểm này trong sổ điểm */
  gradeOverridden?: boolean;
  lastSubmittedAt: string | null;
  /** Ngoại lệ riêng (CS-15) */
  override?: (QuizOverrideValue & { updatedAt?: string }) | null;
}

/** GET …/attempts (giáo viên) */
export interface TeacherAttemptListResponse {
  summary: {
    enrolled: number;
    attempted: number;
    notAttempted: number;
    inProgress: number;
    averageScore: string | null;
    /** Tổng số lượt làm của học viên đang tham gia (NC-A2: tính cả lớp, không phụ thuộc trang / bộ lọc) */
    totalAttempts: number;
    /** Số học viên có điểm sổ do giáo viên sửa tay */
    overriddenCount: number;
  };
  window: AttemptWindowDto;
  attemptGrading: AttemptGradingMethod;
  answerReview?: AnswerReviewMode;
  quizStatus?: QuizStatus;
  durationMinutes?: number | null;
  maxAttempts?: number;
  dueAt?: string;
  totalMaxScore: string | null;
  /** NC-A2: một trang học viên (theo `filter` / `search`) */
  items: TeacherAttemptRowDto[];
  meta: PageMeta;
  /** Giờ máy chủ lúc trả dữ liệu → tính lệch đồng hồ cho nhãn "Đang mở / Đã hết hạn" */
  serverTime?: string;
}

export interface CreateQuizPayload {
  moduleId: string;
  title: string;
  instructions?: string;
  openAt: string;
  dueAt: string;
  durationMinutes?: number;
  maxAttempts?: number;
  scoringEnabled?: boolean;
  answerReview?: AnswerReviewMode;
  allowResponseReview?: boolean;
  attemptGrading?: AttemptGradingMethod;
  shuffleQuestions?: boolean;
  shuffleChoices?: boolean;
}

export interface UpdateQuizPayload {
  moduleId?: string;
  title?: string;
  instructions?: string;
  openAt?: string;
  dueAt?: string;
  durationMinutes?: number;
  maxAttempts?: number;
  scoringEnabled?: boolean;
  answerReview?: AnswerReviewMode;
  allowResponseReview?: boolean;
  attemptGrading?: AttemptGradingMethod;
  shuffleQuestions?: boolean;
  shuffleChoices?: boolean;
  /**
   * CS-12: xác nhận vẫn tăng lượt / gia hạn dù đã có học viên được xem đáp án.
   * Thiếu xác nhận → máy chủ trả 409 với `errors.code = "ANSWERS_EXPOSED"`.
   */
  acknowledgeAnswerExposure?: boolean;
}

export interface AddQuizQuestionPayload {
  questionId: string;
  maxScore?: number;
}

/** PUT …/quizzes/:id/questions — thay toàn bộ danh sách câu hỏi của đề (chỉ DRAFT) trong một transaction */
export interface ReplaceQuizQuestionItem {
  questionId: string;
  maxScore?: number;
  /** Không truyền → theo thứ tự mảng */
  orderIndex?: number;
}

export interface ReplaceQuizQuestionsPayload {
  questions: ReplaceQuizQuestionItem[];
}

/* =========================================================================
 * NGÂN HÀNG CÂU HỎI (CH-105)
 * ========================================================================= */

export interface QuestionBankChoiceDto {
  id: string;
  content: string;
  isCorrect: boolean;
  orderIndex: number;
}

export interface QuestionSetDto {
  id: string;
  ownerId: string;
  name: string;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionBankQuestionDto {
  id: string;
  ownerId: string;
  setId: string | null;
  setName: string | null;
  questionKey: string;
  content: string;
  questionType: QuestionTypeKey;
  defaultScore: string;
  version: number;
  status: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
  choices: QuestionBankChoiceDto[];
  /** Giải thích vì sao đáp án đúng (câu do AI sinh luôn có) */
  explanation?: string | null;
  /** Bài học nguồn của câu hỏi được sinh từ bài học */
  sourceLesson?: { id: string; title: string } | null;
  /** Mục tiêu học tập mà câu hỏi đo lường */
  objective?: QuestionObjectiveDto | null;
}

/** Một trang ngân hàng câu hỏi (CS-17, NC-A2: `{ items, meta }`, `meta.totalPages = 0` khi rỗng) */
export type QuestionBankPage = Paginated<QuestionBankQuestionDto>;

/** Bộ lọc bảng lượt làm bài của giáo viên (lọc ở máy chủ — NC-A2) */
export type AttemptListFilter = 'all' | 'attempted' | 'inProgress' | 'missing';

export interface QuestionObjectiveDto {
  id: string;
  content: string;
  bloomLevel: 'REMEMBER' | 'UNDERSTAND' | 'APPLY' | 'ANALYZE' | 'EVALUATE' | 'CREATE';
}

export interface CreateQuestionPayload {
  content: string;
  questionType: QuestionTypeKey;
  defaultScore?: number;
  setId?: string;
  explanation?: string;
  /** Mục tiêu học tập mà câu hỏi đo lường */
  objectiveId?: string;
  choices: Array<{ content: string; isCorrect: boolean }>;
}

export interface UpdateQuestionPayload {
  content?: string;
  questionType?: QuestionTypeKey;
  defaultScore?: number;
  /** null = chuyển về "Chưa phân bộ" */
  setId?: string | null;
  explanation?: string;
  /** null = bỏ gắn mục tiêu */
  objectiveId?: string | null;
  choices?: Array<{ content: string; isCorrect: boolean }>;
}

/** Một mục tiêu học tập có thể gắn với câu hỏi, kèm chủ đề và khóa học chứa nó */
export interface QuestionObjectiveOptionDto extends QuestionObjectiveDto {
  moduleId: string;
  moduleTitle: string;
  courseId: string;
  courseCode: string;
}

/* =========================================================================
 * SINH CÂU HỎI BẰNG AI TỪ BÀI HỌC (CH-157)
 * ========================================================================= */

/** SINGLE / MULTIPLE: mọi câu cùng loại; MIXED: AI trộn hai loại */
export type AiGenerationMode = QuestionTypeKey | 'MIXED';
export type AiDraftStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface AiQuestionDraftDto {
  id: string;
  status: AiDraftStatus;
  edited: boolean;
  questionType: QuestionTypeKey;
  content: string;
  choices: Array<{ content: string; isCorrect: boolean }>;
  explanation: string;
  questionId: string | null;
  createdAt: string;
  reviewedAt: string | null;
  lesson: { id: string; title: string };
  course: { id: string; courseCode: string; name: string };
  /** Mục tiêu học tập của chủ đề chứa bài nguồn — để gắn câu hỏi với mục tiêu khi chấp nhận */
  objectives: QuestionObjectiveDto[];
}

export interface GenerateAiQuestionsResult {
  drafts: AiQuestionDraftDto[];
  requested: number;
  /** Câu AI trả về nhưng bị loại (sai cấu trúc hoặc trùng câu đã có) */
  discarded: number;
  /** Một phần yêu cầu không thành công (AI bận) nên số câu nhận được ít hơn số đã yêu cầu */
  partial?: boolean;
  /** Lý do thiếu câu: hết lượt AI trong phút này hoặc AI bận */
  partialReason?: "RATE_LIMITED" | "UNAVAILABLE" | "QUOTA_EXCEEDED" | null;
  /** Câu tóm tắt tiếng Việt của máy chủ (trước nằm ở `message` của phản hồi) */
  message?: string;
}
