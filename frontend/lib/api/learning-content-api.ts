import { apiFetch, API_CACHE_TTL, ApiError, invalidateApiCache, refreshSession } from './http-client';
import { translate } from '../i18n';
import { runJob, type RunJobOptions } from '../jobs';
import { directUpload, type UploadProgressInfo } from '../upload';
import type {
  CourseContentDto,
  CourseProgressSummaryDto,
  LessonDto,
  LessonPayload,
  LessonTypeKey,
  ModuleDto,
  LearningObjectiveDto,
  LearningObjectiveInput,
  ObjectiveSuggestionsDto,
} from '../types/learning-content';

interface ApiEnvelope<T> {
  success: boolean;
  statusCode?: number;
  message?: string;
  data: T;
}

function unwrap<T>(res: ApiEnvelope<T> | T): T {
  if (res && typeof res === 'object' && 'data' in res && (res as ApiEnvelope<T>).data !== undefined) {
    return (res as ApiEnvelope<T>).data;
  }
  return res as T;
}

// =========================================================================
// COURSE CONTENT API
// (Tạo / sửa / đổi trạng thái môn học dùng course-api.ts)
// =========================================================================

/** Tiến độ mọi lớp học viên đang học trong một request (thay cho gọi /content từng lớp) */
export async function fetchMyCourseProgress(): Promise<CourseProgressSummaryDto[]> {
  const res = await apiFetch<ApiEnvelope<CourseProgressSummaryDto[]> | CourseProgressSummaryDto[]>('/me/course-progress');
  return unwrap(res);
}

/** Có `signal` (gọi từ `useQuery`) → gọi thẳng mạng, TanStack Query tự giữ đệm; không có → đệm GET 30 giây như cũ */
export async function fetchCourseContent(courseId: string, signal?: AbortSignal): Promise<CourseContentDto> {
  const res = await apiFetch<ApiEnvelope<CourseContentDto> | CourseContentDto>(
    `/courses/${courseId}/content`,
    signal ? { signal } : { cacheTtl: API_CACHE_TTL },
  );
  return unwrap(res);
}

export async function setContentVisibility(courseId: string, kind: 'module' | 'assignment' | 'quiz', id: string, hidden: boolean) {
  await apiFetch(`/courses/${courseId}/content/${id}/visibility`, {
    method: 'PATCH', body: JSON.stringify({ kind, hidden }),
  });
}

// =========================================================================
// MODULE APIS
// =========================================================================

export async function createModule(courseId: string, title: string): Promise<ModuleDto> {
  const res = await apiFetch<ApiEnvelope<ModuleDto> | ModuleDto>(`/courses/${courseId}/modules`, {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return unwrap(res);
}

export async function updateModule(moduleId: string, title: string): Promise<ModuleDto> {
  const res = await apiFetch<ApiEnvelope<ModuleDto> | ModuleDto>(`/modules/${moduleId}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });
  return unwrap(res);
}

/** Lưu toàn bộ danh sách mục tiêu học tập của một chủ đề (thay thế danh sách cũ) */
export async function saveModuleObjectives(
  courseId: string,
  moduleId: string,
  objectives: LearningObjectiveInput[],
): Promise<LearningObjectiveDto[]> {
  const res = await apiFetch<ApiEnvelope<LearningObjectiveDto[]> | LearningObjectiveDto[]>(
    `/courses/${courseId}/modules/${moduleId}/objectives`,
    { method: 'PUT', body: JSON.stringify({ objectives }) },
  );
  return unwrap(res);
}

/**
 * Nhờ AI gợi ý mục tiêu học tập cho chủ đề — chỉ gợi ý, không lưu.
 * Máy chủ nhận việc và trả 202 `{ jobId }` (NC-A3); kết quả của việc là `{ suggestions, requestId }`.
 * Trả nguyên phản hồi khởi chạy để `useStoredAiJob` theo dõi (`runJob` nếu cần chờ ngay kết quả).
 */
export function startObjectiveSuggestion(courseId: string, moduleId: string): Promise<unknown> {
  return apiFetch(`/courses/${courseId}/modules/${moduleId}/objectives/suggest`, {
    method: 'POST',
    skipAuthRedirect: true,
  });
}

/** Gợi ý mục tiêu và chờ việc nền xong (tiện cho nơi không cần nhớ jobId) */
export async function suggestModuleObjectives(
  courseId: string,
  moduleId: string,
  options: RunJobOptions<ObjectiveSuggestionsDto> = {},
): Promise<ObjectiveSuggestionsDto> {
  return runJob<ObjectiveSuggestionsDto>(() => startObjectiveSuggestion(courseId, moduleId), options);
}

export async function deleteModule(moduleId: string): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/modules/${moduleId}`, {
    method: 'DELETE',
  });
  return unwrap(res);
}

export async function reorderModules(courseId: string, itemIds: string[]): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/courses/${courseId}/modules/reorder`, {
    method: 'PATCH',
    body: JSON.stringify({ itemIds }),
  });
  return unwrap(res);
}

// =========================================================================
// LESSON APIS
// =========================================================================

export async function createLesson(
  moduleId: string,
  payload: LessonPayload & { type: LessonTypeKey }
): Promise<LessonDto> {
  const res = await apiFetch<ApiEnvelope<LessonDto> | LessonDto>(`/modules/${moduleId}/lessons`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return unwrap(res);
}

export async function fetchLessonDetail(lessonId: string): Promise<LessonDto> {
  const res = await apiFetch<ApiEnvelope<LessonDto> | LessonDto>(`/lessons/${lessonId}`, { cacheTtl: API_CACHE_TTL });
  return unwrap(res);
}

export async function updateLesson(lessonId: string, payload: LessonPayload): Promise<LessonDto> {
  const res = await apiFetch<ApiEnvelope<LessonDto> | LessonDto>(`/lessons/${lessonId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return unwrap(res);
}

export async function deleteLesson(lessonId: string): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/lessons/${lessonId}`, {
    method: 'DELETE',
  });
  return unwrap(res);
}

export type ModuleItemRef = { type: 'LESSON' | 'ASSIGNMENT' | 'QUIZ'; id: string };

/**
 * Sắp xếp xen kẽ bài học + bài tập + đề kiểm tra trong chủ đề (CS-25) — gửi đúng toàn bộ mục của chủ đề theo thứ tự mới.
 * Đây là API sắp xếp duy nhất trong chủ đề (API cũ chỉ sắp bài học đã bị bỏ).
 */
export async function reorderModuleItems(moduleId: string, items: ModuleItemRef[]): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/modules/${moduleId}/items/reorder`, {
    method: 'PATCH',
    body: JSON.stringify({ items }),
  });
  return unwrap(res);
}

// =========================================================================
// PROGRESS APIS (STUDENT)
// =========================================================================

export async function toggleLessonProgress(
  lessonId: string,
  isCompleted?: boolean
): Promise<{ lessonId: string; isCompleted: boolean; completedAt: string | null }> {
  const res = await apiFetch<ApiEnvelope<{ lessonId: string; isCompleted: boolean; completedAt: string | null }>>(
    `/lessons/${lessonId}/progress`,
    {
      method: 'POST',
      body: JSON.stringify({ isCompleted }),
    }
  );
  return unwrap(res);
}

// =========================================================================
// UPLOAD TÀI LIỆU (FILE / FOLDER) & ẢNH TRONG NỘI DUNG
// =========================================================================

/**
 * Lưu nội dung và tệp cùng nhau. XMLHttpRequest báo tiến độ tải lên.
 * `uploadIds` (NC-A8): tệp đã tải thẳng lên kho lưu trữ bằng `directUpload` (purpose `lesson-file`) — gửi kèm
 * trong `payload`, khi đó `files` thường rỗng (luồng multipart cũ chỉ dùng khi máy chủ không hỗ trợ tải thẳng).
 */
export async function saveLessonFileContent(
  lessonId: string,
  lesson: LessonPayload,
  files: File[],
  remove: string[],
  onProgress?: (fraction: number) => void,
  uploadIds: string[] = [],
): Promise<LessonDto> {
  const send = () =>
    new Promise<{ status: number; body: unknown }>((resolve, reject) => {
      const form = new FormData();
      form.append('payload', JSON.stringify({ lesson, remove, ...(uploadIds.length ? { uploadIds } : {}) }));
      files.forEach((file) => form.append('files', file));
      const xhr = new XMLHttpRequest();
      xhr.open('PATCH', `${UPLOAD_BASE_URL}/lessons/${lessonId}/file-content`);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(e.loaded / e.total);
      };
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = null;
        }
        resolve({ status: xhr.status, body });
      };
      xhr.onerror = () => reject(new ApiError(translate('apiErrors.uploadDisconnected'), 0));
      xhr.send(form);
    });

  let result = await send();
  // Phiên hết hạn giữa chừng → làm mới rồi gửi lại một lần (giống apiFetch)
  if (result.status === 401 && (await refreshSession())) result = await send();
  invalidateApiCache();
  if (result.status < 200 || result.status >= 300) {
    const message = (result.body as { message?: unknown } | null)?.message;
    throw new ApiError(
      typeof message === 'string' && message.trim()
        ? message
        : result.status === 413
          ? translate('apiErrors.uploadTooLarge')
          : translate('apiErrors.uploadFailed'),
      result.status,
    );
  }
  onProgress?.(1);
  return unwrap(result.body as ApiEnvelope<LessonDto>);
}

/** Gốc API cho XMLHttpRequest tải tệp (cùng biến môi trường với http-client) */
const UPLOAD_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export async function deleteResource(resourceId: string): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/resources/${resourceId}`, {
    method: 'DELETE',
  });
  return unwrap(res);
}

/**
 * Ảnh chèn trong trình soạn thảo — trả về URL công khai.
 * NC-A8: ưu tiên tải thẳng lên kho lưu trữ (purpose `content-image`) rồi gửi `{ uploadId }`;
 * máy chủ không hỗ trợ tải thẳng (`mode: 'multipart'`) → gửi multipart như cũ.
 */
export async function uploadContentImage(
  courseId: string,
  file: File,
  options: { onProgress?: (info: UploadProgressInfo) => void; signal?: AbortSignal } = {},
): Promise<string> {
  const direct = await directUpload(file, { purpose: 'content-image' }, options);
  if (direct.mode === 'direct') {
    const res = await apiFetch<ApiEnvelope<{ url: string }>>(`/courses/${courseId}/content-images`, {
      method: 'POST',
      body: JSON.stringify({ uploadId: direct.uploadId }),
      signal: options.signal,
    });
    return unwrap(res).url;
  }
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch<ApiEnvelope<{ url: string }>>(`/courses/${courseId}/content-images`, {
    method: 'POST',
    body: form,
  });
  return unwrap(res).url;
}

export interface ContentAttachmentResult {
  url: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
}

/** Tải tệp đính kèm chèn trong trình soạn thảo (PDF, Word, Excel, ZIP...) */
export async function uploadContentAttachment(
  courseId: string,
  file: File,
): Promise<ContentAttachmentResult> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch<ApiEnvelope<ContentAttachmentResult>>(`/courses/${courseId}/content-attachments`, {
    method: 'POST',
    body: form,
  });
  return unwrap(res);
}
