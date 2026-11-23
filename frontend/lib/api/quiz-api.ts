import { apiFetch, API_CACHE_TTL } from './http-client';
import type {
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
  QuestionBankQuestionDto,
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
  fallback = 'Không thể thực hiện thao tác với đề kiểm tra. Vui lòng thử lại.',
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

/** Mở lại đề đã đóng (CLOSED → PUBLISHED) — máy chủ từ chối (409) nếu đã có lượt bị chốt do đóng đề */
export async function reopenQuiz(
  courseId: string,
  quizId: string,
): Promise<QuizDto> {
  const res = await apiFetch<ApiEnvelope<QuizDto> | QuizDto>(
    `/courses/${courseId}/quizzes/${quizId}/reopen`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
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

export async function fetchQuestionBank(
  search?: string,
  questionType?: QuestionTypeKey,
  filters?: { setId?: string; unfiled?: boolean },
): Promise<QuestionBankQuestionDto[]> {
  const query = new URLSearchParams();
  if (search?.trim()) query.set('search', search.trim());
  if (questionType) query.set('questionType', questionType);
  if (filters?.setId) query.set('setId', filters.setId);
  if (filters?.unfiled) query.set('unfiled', 'true');
  const qs = query.toString();

  const res = await apiFetch<
    ApiEnvelope<QuestionBankQuestionDto[]> | QuestionBankQuestionDto[]
  >(`/question-bank${qs ? `?${qs}` : ''}`, { skipAuthRedirect: true });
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

export async function deleteQuestionBankQuestion(
  id: string,
): Promise<{ id: string }> {
  const res = await apiFetch<ApiEnvelope<{ id: string }> | { id: string }>(
    `/question-bank/${id}`,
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

/** Nhờ AI diễn giải các câu đã bị đánh dấu bất thường */
export async function requestQuizAdvice(courseId: string, quizId: string): Promise<ItemAdvice> {
  const res = await apiFetch<ApiEnvelope<ItemAdvice> | ItemAdvice>(
    `/courses/${courseId}/quizzes/${quizId}/analysis/advice`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/* =========================================================================
 * SINH CÂU HỎI BẰNG AI TỪ BÀI HỌC (CH-157)
 * ========================================================================= */

export async function generateAiQuestions(
  lessonId: string,
  payload: { count: number; mode: AiGenerationMode },
): Promise<GenerateAiQuestionsResult> {
  const res = await apiFetch<ApiEnvelope<GenerateAiQuestionsResult> | GenerateAiQuestionsResult>(
    `/lessons/${lessonId}/ai-questions`,
    { method: 'POST', body: JSON.stringify(payload), skipAuthRedirect: true },
  );
  return unwrap(res);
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

/** Giáo viên: bảng lượt làm bài theo học viên */
export async function fetchQuizAttempts(courseId: string, quizId: string): Promise<TeacherAttemptListResponse> {
  const res = await apiFetch<ApiEnvelope<TeacherAttemptListResponse>>(attemptsBase(courseId, quizId), {
    skipAuthRedirect: true,
  });
  return unwrap(res);
}
