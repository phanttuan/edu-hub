import { apiFetch, API_CACHE_TTL, ApiError } from './http-client';
import { translate } from '../i18n';
import { runJob, type RunJobOptions } from '../jobs';
import type {
  AttemptListFilter,
  AddQuizQuestionPayload,
  AiDraftStatus,
  AiGenerationMode,
  AiQuestionDraftDto,
  QuestionObjectiveOptionDto,
  GenerateAiQuestionsResult,
  AttemptAnswerInput,
  AttemptGetResponse,
  AttemptInProgressDto,
  AttemptResultDto,
  MyQuizAttemptsResponse,
  TeacherAttemptListResponse,
  CreateQuestionPayload,
  CreateQuizPayload,
  QuestionBankPage,
  QuestionBankQuestionDto,
  QuizOverrideDto,
  RegradeQuestionPayload,
  RegradeQuestionResult,
  UpsertQuizOverridePayload,
  QuestionSetDto,
  QuestionTypeKey,
  QuizDto,
  QuizQuestionDto,
  QuizStatus,
  ReplaceQuizQuestionsPayload,
  UpdateQuestionPayload,
  UpdateQuizPayload,
} from '../types/quiz';
import type { ItemAdvice, QuizAnalysisDto } from '../types/quiz-analysis';

interface ApiEnvelope<T> {
  success: boolean;
  statusCode?: number;
  message?: string;
  data: T;
}

function unwrap<T>(res: ApiEnvelope<T> | T): T {
  if (
    res &&
    typeof res === 'object' &&
    'data' in res &&
    (res as ApiEnvelope<T>).data !== undefined
  ) {
    return (res as ApiEnvelope<T>).data;
  }
  return res as T;
}

/** Thông báo lỗi tiếng Việt thân thiện cho các mã 400/403/404/409 của API đề kiểm tra. */
export function formatQuizApiError(
  err: unknown,
  fallback = translate('apiErrors.quizActionFailed'),
): string {
  // Máy chủ luôn trả kèm lời giải thích tiếng Việt cụ thể và http-client đã Việt hóa lỗi mạng / lỗi không có
  // nội dung → dùng thẳng, không dò chuỗi mã lỗi trong thông báo (cách cũ `includes('403')` đổi sai mọi
  // thông báo tình cờ chứa "403").
  const rawMessage = err instanceof Error ? err.message.trim() : '';
  return rawMessage || fallback;
}

// =========================================================================
// QUIZ
// =========================================================================

export async function fetchCourseQuizzes(
  courseId: string,
  status?: QuizStatus,
  moduleId?: string,
): Promise<QuizDto[]> {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (moduleId) query.set('moduleId', moduleId);
  const qs = query.toString();

  const res = await apiFetch<ApiEnvelope<QuizDto[]> | QuizDto[]>(
    `/courses/${courseId}/quizzes${qs ? `?${qs}` : ''}`,
    { skipAuthRedirect: true, cacheTtl: API_CACHE_TTL },
  );
  return unwrap(res);
}

export async function fetchQuizDetail(
  courseId: string,
  quizId: string,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}`,
    { skipAuthRedirect: true, cacheTtl: API_CACHE_TTL },
  );
  return unwrap(res);
}

export async function createQuiz(
  courseId: string,
  payload: CreateQuizPayload,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function updateQuiz(
  courseId: string,
  quizId: string,
  payload: UpdateQuizPayload,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function publishQuiz(
  courseId: string,
  quizId: string,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}/publish`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function closeQuiz(
  courseId: string,
  quizId: string,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}/close`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/**
 * Mở lại đề đã đóng (CLOSED → PUBLISHED) — máy chủ từ chối (409) nếu đã có lượt bị chốt do đóng đề, hoặc
 * (CS-12) khi đã có học viên xem đáp án mà chưa xác nhận `acknowledgeAnswerExposure`.
 */
export async function reopenQuiz(
  courseId: string,
  quizId: string,
  acknowledgeAnswerExposure = false,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}/reopen`,
    {
      method: 'POST',
      body: JSON.stringify(acknowledgeAnswerExposure ? { acknowledgeAnswerExposure: true } : {}),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

/** Gỡ công bố (PUBLISHED → DRAFT) khi chưa có lượt làm nào — CS-13 */
export async function unpublishQuiz(courseId: string, quizId: string): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}/unpublish`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/**
 * CS-12: máy chủ chặn (409, mã ANSWERS_EXPOSED) thao tác cho học viên đã xem đáp án làm lại.
 * ApiError chưa mang mã máy đọc được → nhận diện theo cụm từ đặc trưng của thông báo kèm mã 409.
 */
export function isAnswersExposedError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409 && err.message.includes('đã được xem đáp án');
}

/** CS-16: lưu đáp án bị từ chối vì lượt đã kết thúc (máy chủ trả 409 mã ATTEMPT_ENDED — mọi 409 của API lưu đều là trường hợp này) */
export function isAttemptEndedError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 409;
}

/** Lỗi không phải do máy chủ từ chối nội dung (mất mạng, máy chủ khởi động lại, 5xx, 429) → nên tự thử lại */
export function isRetryableSaveError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status === 0 || err.status === 429 || err.status === 408 || err.status >= 500 || err.interrupted;
}

export async function deleteQuiz(
  courseId: string,
  quizId: string,
): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }> | { id: string }>(
    `/courses/${courseId}/quizzes/${quizId}`,
    { method: 'DELETE', skipAuthRedirect: true },
  );
  return unwrap(res);
}

// =========================================================================
// QUIZ QUESTIONS
// =========================================================================

export async function addQuizQuestion(
  courseId: string,
  quizId: string,
  payload: AddQuizQuestionPayload,
): Promise<QuizQuestionDto> {
  const res = await apiFetch<ApiEnvelope<QuizQuestionDto> | QuizQuestionDto>(
    `/courses/${courseId}/quizzes/${quizId}/questions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

/** Thay toàn bộ danh sách câu hỏi của đề nháp trong một request (nguyên tử) */
export async function replaceQuizQuestions(
  courseId: string,
  quizId: string,
  payload: ReplaceQuizQuestionsPayload,
): Promise<QuizQuestionDto[]> {
  const res = await apiFetch<ApiEnvelope<QuizQuestionDto[]> | QuizQuestionDto[]>(
    `/courses/${courseId}/quizzes/${quizId}/questions`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function updateQuizQuestion(
  courseId: string,
  quizId: string,
  quizQuestionId: string,
  maxScore: number,
): Promise<QuizQuestionDto> {
  const res = await apiFetch<ApiEnvelope<QuizQuestionDto> | QuizQuestionDto>(
    `/courses/${courseId}/quizzes/${quizId}/questions/${quizQuestionId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ maxScore }),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function removeQuizQuestion(
  courseId: string,
  quizId: string,
  quizQuestionId: string,
): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }> | { id: string }>(
    `/courses/${courseId}/quizzes/${quizId}/questions/${quizQuestionId}`,
    { method: 'DELETE', skipAuthRedirect: true },
  );
  return unwrap(res);
}

// =========================================================================
// NGÂN HÀNG CÂU HỎI (CH-105)
// =========================================================================

export interface QuestionBankFilters {
  setId?: string;
  unfiled?: boolean;
  /** CS-18: HIDDEN = câu đã ẩn */
  status?: 'ACTIVE' | 'HIDDEN';
}

/** Số dòng tối đa một trang ngân hàng câu hỏi (NC-A2) */
export const QUESTION_BANK_MAX_LIMIT = 100;

/** Một trang ngân hàng câu hỏi `{ items, meta }` (CS-17: phân trang phía máy chủ) */
export async function fetchQuestionBankPage(
  search?: string,
  questionType?: QuestionTypeKey,
  filters?: QuestionBankFilters,
  page = 1,
  limit = 50,
  signal?: AbortSignal,
): Promise<QuestionBankPage> {
  const query = new URLSearchParams();
  if (search?.trim()) query.set('search', search.trim());
  if (questionType) query.set('questionType', questionType);
  if (filters?.setId) query.set('setId', filters.setId);
  if (filters?.unfiled) query.set('unfiled', 'true');
  if (filters?.status) query.set('status', filters.status);
  query.set('page', String(page));
  // NC-A2: máy chủ chỉ nhận tối đa 100 dòng / trang
  query.set('limit', String(Math.min(QUESTION_BANK_MAX_LIMIT, Math.max(1, limit))));
  const res = await apiFetch<ApiEnvelope<QuestionBankPage> | QuestionBankPage>(
    `/question-bank?${query.toString()}`,
    { skipAuthRedirect: true, signal },
  );
  return unwrap(res);
}

/**
 * Toàn bộ câu hỏi khớp bộ lọc (hộp chọn câu hỏi của trình soạn đề): tải lần lượt từng trang thay vì
 * một lần cắt cứng 2.000 câu như trước (CS-17).
 */
export async function fetchQuestionBank(
  search?: string,
  questionType?: QuestionTypeKey,
  filters?: QuestionBankFilters,
): Promise<QuestionBankQuestionDto[]> {
  const all: QuestionBankQuestionDto[] = [];
  for (let page = 1; ; page++) {
    const chunk = await fetchQuestionBankPage(search, questionType, filters, page, QUESTION_BANK_MAX_LIMIT);
    all.push(...chunk.items);
    if (page >= chunk.meta.totalPages || chunk.items.length === 0) break;
  }
  return all;
}

/** Lịch sử phiên bản của câu hỏi (CS-18) */
export async function fetchQuestionVersions(id: string): Promise<QuestionBankQuestionDto[]> {
  const res = await apiFetch<ApiEnvelope<QuestionBankQuestionDto[]> | QuestionBankQuestionDto[]>(
    `/question-bank/${id}/versions`,
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** Khôi phục câu hỏi đã ẩn (CS-18) */
export async function restoreQuestionBankQuestion(id: string): Promise<QuestionBankQuestionDto> {
  const res = await apiFetch<ApiEnvelope<QuestionBankQuestionDto> | QuestionBankQuestionDto>(
    `/question-bank/${id}/restore`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function fetchQuestionBankQuestion(
  id: string,
): Promise<QuestionBankQuestionDto> {
  const res = await apiFetch<
    ApiEnvelope<QuestionBankQuestionDto> | QuestionBankQuestionDto
  >(`/question-bank/${id}`, { skipAuthRedirect: true });
  return unwrap(res);
}

export async function createQuestionBankQuestion(
  payload: CreateQuestionPayload,
): Promise<QuestionBankQuestionDto> {
  const res = await apiFetch<
    ApiEnvelope<QuestionBankQuestionDto> | QuestionBankQuestionDto
  >('/question-bank', {
    method: 'POST',
    body: JSON.stringify(payload),
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

export async function updateQuestionBankQuestion(
  id: string,
  payload: UpdateQuestionPayload,
): Promise<QuestionBankQuestionDto> {
  const res = await apiFetch<
    ApiEnvelope<QuestionBankQuestionDto> | QuestionBankQuestionDto
  >(`/question-bank/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

/** Ẩn câu hỏi. `force` = đã xác nhận dù câu đang nằm trong đề nháp (chưa xác nhận → 409 — CS-18) */
export async function deleteQuestionBankQuestion(
  id: string,
  force = false,
): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }> | { id: string }>(
    `/question-bank/${id}${force ? '?force=true' : ''}`,
    { method: 'DELETE', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** Mục tiêu học tập của các khóa đang dạy — để gắn câu hỏi với mục tiêu */
export async function fetchQuestionObjectives(): Promise<QuestionObjectiveOptionDto[]> {
  const res = await apiFetch<ApiEnvelope<QuestionObjectiveOptionDto[]> | QuestionObjectiveOptionDto[]>(
    '/question-bank/objectives',
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function fetchQuestionSets(): Promise<QuestionSetDto[]> {
  const res = await apiFetch<ApiEnvelope<QuestionSetDto[]> | QuestionSetDto[]>(
    '/question-bank/sets',
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function createQuestionSet(name: string): Promise<QuestionSetDto> {
  const res = await apiFetch<ApiEnvelope<QuestionSetDto> | QuestionSetDto>(
    '/question-bank/sets',
    {
      method: 'POST',
      body: JSON.stringify({ name }),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function renameQuestionSet(
  id: string,
  name: string,
): Promise<QuestionSetDto> {
  const res = await apiFetch<ApiEnvelope<QuestionSetDto> | QuestionSetDto>(
    `/question-bank/sets/${id}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function deleteQuestionSet(
  id: string,
): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }> | { id: string }>(
    `/question-bank/sets/${id}`,
    { method: 'DELETE', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/* =========================================================================
 * PHÂN TÍCH ĐỀ (CH-160)
 * ========================================================================= */

export async function fetchQuizAnalysis(courseId: string, quizId: string): Promise<QuizAnalysisDto> {
  const res = await apiFetch<ApiEnvelope<QuizAnalysisDto> | QuizAnalysisDto>(
    `/courses/${courseId}/quizzes/${quizId}/analysis`,
  );
  return unwrap(res);
}

/**
 * Nhờ AI diễn giải các câu đã bị đánh dấu bất thường — NC-A3: máy chủ trả 202 `{ jobId }`, hàm chờ việc nền xong
 * rồi trả `{ items, createdAt, stale }`. Theo dõi tiến độ qua `options.onStart` / `onUpdate`.
 */
export async function requestQuizAdvice(
  courseId: string,
  quizId: string,
  options: RunJobOptions<ItemAdvice> = {},
): Promise<ItemAdvice> {
  return runJob<ItemAdvice>(() => startQuizAdvice(courseId, quizId), options);
}

/** Chỉ khởi chạy việc AI diễn giải (202 `{ jobId }`) — dùng với `useStoredAiJob` để theo dõi qua nhiều lần vào trang */
export function startQuizAdvice(courseId: string, quizId: string): Promise<unknown> {
  return apiFetch(`/courses/${courseId}/quizzes/${quizId}/analysis/advice`, { method: 'POST', skipAuthRedirect: true });
}

/* =========================================================================
 * SINH CÂU HỎI BẰNG AI TỪ BÀI HỌC (CH-157)
 * ========================================================================= */

/**
 * Sinh câu hỏi nháp bằng AI — NC-A3: 202 `{ jobId }` rồi chờ việc nền; `result` có `message` tóm tắt.
 * 409 khi bài học đang có lần sinh khác chạy dở; `partialReason: 'QUOTA_EXCEEDED'` khi hết lượt AI giữa chừng.
 */
export async function generateAiQuestions(
  lessonId: string,
  payload: { count: number; mode: AiGenerationMode },
  options: RunJobOptions<GenerateAiQuestionsResult> = {},
): Promise<GenerateAiQuestionsResult> {
  return runJob<GenerateAiQuestionsResult>(() => startAiQuestionGeneration(lessonId, payload), options);
}

/** Chỉ khởi chạy việc sinh câu hỏi (202 `{ jobId }`; 409 khi đang có lần sinh khác) — dùng với `useStoredAiJob` */
export function startAiQuestionGeneration(lessonId: string, payload: { count: number; mode: AiGenerationMode }): Promise<unknown> {
  return apiFetch(`/lessons/${lessonId}/ai-questions`, { method: 'POST', body: JSON.stringify(payload), skipAuthRedirect: true });
}

export async function fetchAiQuestionDrafts(status: AiDraftStatus = 'PENDING'): Promise<AiQuestionDraftDto[]> {
  const res = await apiFetch<ApiEnvelope<AiQuestionDraftDto[]> | AiQuestionDraftDto[]>(
    `/ai-questions?status=${status}`,
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** Chấp nhận (có thể kèm bản đã sửa) → câu hỏi vào ngân hàng */
export async function acceptAiQuestion(
  draftId: string,
  payload: CreateQuestionPayload & { objectiveId?: string },
): Promise<{ question: QuestionBankQuestionDto; edited: boolean }> {
  const res = await apiFetch<
    ApiEnvelope<{ question: QuestionBankQuestionDto; edited: boolean }> | { question: QuestionBankQuestionDto; edited: boolean }
  >(`/ai-questions/${draftId}/accept`, { method: 'POST', body: JSON.stringify(payload), skipAuthRedirect: true });
  return unwrap(res);
}

export async function rejectAiQuestion(draftId: string): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }> | { id: string }>(`/ai-questions/${draftId}/reject`, {
    method: 'POST',
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

/* =========================================================================
 * LƯỢT LÀM BÀI (CH-106 / CH-107)
 * ========================================================================= */

const attemptsBase = (courseId: string, quizId: string) => `/courses/${courseId}/quizzes/${quizId}/attempts`;

/** Học viên: các lượt của tôi + cửa sổ làm bài + điểm ghi sổ */
export async function fetchMyQuizAttempts(courseId: string, quizId: string): Promise<MyQuizAttemptsResponse> {
  const res = await apiFetch<ApiEnvelope<MyQuizAttemptsResponse>>(`${attemptsBase(courseId, quizId)}/me`, {
    skipAuthRedirect: true,
    cacheTtl: API_CACHE_TTL,
  });
  return unwrap(res);
}

/** Học viên: bắt đầu lượt mới (hoặc nhận lại lượt đang dở) */
export async function startQuizAttempt(courseId: string, quizId: string): Promise<AttemptInProgressDto> {
  const res = await apiFetch<ApiEnvelope<AttemptInProgressDto>>(attemptsBase(courseId, quizId), {
    method: 'POST',
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

/** Học viên: lượt đang làm (tiếp tục) hoặc kết quả nếu đã nộp */
export async function fetchQuizAttempt(courseId: string, quizId: string, attemptId: string): Promise<AttemptGetResponse> {
  const res = await apiFetch<ApiEnvelope<AttemptGetResponse>>(`${attemptsBase(courseId, quizId)}/${attemptId}`, {
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

/** Học viên: lưu nháp đáp án. `answeredAt` = thời điểm chọn (đã bù lệch giờ máy chủ) — máy chủ chỉ nhận nếu trước hạn */
export async function saveQuizAnswers(
  courseId: string,
  quizId: string,
  attemptId: string,
  answers: AttemptAnswerInput[],
  answeredAt?: string,
): Promise<{ saved: number; deadlineAt: string; serverTime: string }> {
  const res = await apiFetch<ApiEnvelope<{ saved: number; deadlineAt: string; serverTime: string }>>(
    `${attemptsBase(courseId, quizId)}/${attemptId}/answers`,
    {
      method: 'PATCH',
      body: JSON.stringify(answeredAt ? { answers, answeredAt } : { answers }),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

/** Học viên: nộp bài — chốt lượt, máy chủ chấm những đáp án đã lưu nháp (phải lưu xong trước khi gọi) */
export async function submitQuizAttempt(courseId: string, quizId: string, attemptId: string): Promise<AttemptResultDto> {
  const res = await apiFetch<ApiEnvelope<AttemptResultDto>>(`${attemptsBase(courseId, quizId)}/${attemptId}/submit`, {
    method: 'POST',
    body: JSON.stringify({}),
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

/** Kết quả một lượt — học viên (chủ lượt) hoặc giáo viên */
export async function fetchQuizAttemptResult(courseId: string, quizId: string, attemptId: string): Promise<AttemptResultDto> {
  const res = await apiFetch<ApiEnvelope<AttemptResultDto>>(`${attemptsBase(courseId, quizId)}/${attemptId}/result`, {
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

export interface QuizAttemptListQuery {
  page?: number;
  limit?: number;
  filter?: AttemptListFilter;
  search?: string;
}

/** Giáo viên: bảng lượt làm bài theo học viên — NC-A2: phân trang, lọc, tìm ở máy chủ */
export async function fetchQuizAttempts(
  courseId: string,
  quizId: string,
  params: QuizAttemptListQuery = {},
  signal?: AbortSignal,
): Promise<TeacherAttemptListResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(Math.min(100, params.limit)));
  if (params.filter && params.filter !== 'all') query.set('filter', params.filter);
  if (params.search?.trim()) query.set('search', params.search.trim());
  const qs = query.toString();
  const res = await apiFetch<ApiEnvelope<TeacherAttemptListResponse>>(`${attemptsBase(courseId, quizId)}${qs ? `?${qs}` : ''}`, {
    skipAuthRedirect: true,
    signal,
  });
  return unwrap(res);
}

/* =========================================================================
 * GIÁO VIÊN: CHẤM LẠI, NGOẠI LỆ, HỦY LƯỢT (CS-11, CS-15)
 * ========================================================================= */

/** Chấm lại một câu hỏi của đề đã có lượt làm */
export async function regradeQuizQuestion(
  courseId: string,
  quizId: string,
  quizQuestionId: string,
  payload: RegradeQuestionPayload,
): Promise<RegradeQuestionResult> {
  const res = await apiFetch<ApiEnvelope<RegradeQuestionResult>>(
    `/courses/${courseId}/quizzes/${quizId}/questions/${quizQuestionId}/regrade`,
    { method: 'POST', body: JSON.stringify(payload), skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function fetchQuizOverrides(courseId: string, quizId: string): Promise<QuizOverrideDto[]> {
  const res = await apiFetch<ApiEnvelope<QuizOverrideDto[]>>(`/courses/${courseId}/quizzes/${quizId}/overrides`, {
    skipAuthRedirect: true,
  });
  return unwrap(res);
}

export async function saveQuizOverride(
  courseId: string,
  quizId: string,
  studentId: string,
  payload: UpsertQuizOverridePayload,
): Promise<QuizOverrideDto> {
  const res = await apiFetch<ApiEnvelope<QuizOverrideDto>>(
    `/courses/${courseId}/quizzes/${quizId}/overrides/${studentId}`,
    { method: 'PUT', body: JSON.stringify(payload), skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function deleteQuizOverride(courseId: string, quizId: string, studentId: string, acknowledgeAnswerExposure = false): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }>>(
    `/courses/${courseId}/quizzes/${quizId}/overrides/${studentId}`,
    { method: 'DELETE', skipAuthRedirect: true, body: JSON.stringify({ acknowledgeAnswerExposure }) },
  );
  return unwrap(res);
}

/** Hủy một lượt làm của học viên (trả lại lượt, ghi nhật ký, tính lại điểm sổ) */
export async function deleteQuizAttempt(courseId: string, quizId: string, attemptId: string, acknowledgeAnswerExposure = false): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }>>(`${attemptsBase(courseId, quizId)}/${attemptId}`, {
    method: 'DELETE',
    body: JSON.stringify({ acknowledgeAnswerExposure }),
    skipAuthRedirect: true,
  });
  return unwrap(res);
}
