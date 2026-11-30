import { apiFetch, API_CACHE_TTL } from './http-client';
import { translate } from '../i18n';
import type {
  AssignmentDto,
  AssignmentOverrideDto,
  UpsertAssignmentOverridePayload,
  BackendAssignmentStatus,
  CreateAssignmentPayload,
  UpdateAssignmentPayload,
} from '../types/assignment';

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

/**
 * Chuẩn hóa thông báo lỗi tiếng Việt từ phản hồi lỗi của API bài tập (400, 403, 404, 409).
 */
export function formatAssignmentApiError(
  err: unknown,
  fallback = translate('apiErrors.assignmentActionFailed'),
): string {
  // Máy chủ luôn trả kèm lời giải thích tiếng Việt cụ thể (vd. "Chỉ có thể xuất bản bài tập đang ở trạng thái nháp")
  // và http-client đã Việt hóa lỗi mạng / lỗi không có nội dung → dùng thẳng, không dò chuỗi mã lỗi trong thông báo
  // (cách cũ `includes('403')` đổi sai mọi thông báo tình cờ chứa "403", vd. tên bài "Bài 403").
  const rawMessage = err instanceof Error ? err.message.trim() : '';
  return rawMessage || fallback;
}

export async function fetchCourseAssignments(
  courseId: string,
  status?: BackendAssignmentStatus,
  moduleId?: string,
): Promise<AssignmentDto[]> {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (moduleId) query.set('moduleId', moduleId);
  const qs = query.toString();
  const url = `/courses/${courseId}/assignments${qs ? `?${qs}` : ''}`;
  const res = await apiFetch<ApiEnvelope<AssignmentDto[]> | AssignmentDto[]>(
    url,
    { skipAuthRedirect: true, cacheTtl: API_CACHE_TTL },
  );
  return unwrap(res);
}

export async function fetchAssignmentDetail(
  courseId: string,
  assignmentId: string,
): Promise<AssignmentDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto> | AssignmentDto>(
    `/courses/${courseId}/assignments/${assignmentId}`,
    { skipAuthRedirect: true, cacheTtl: API_CACHE_TTL },
  );
  return unwrap(res);
}

export async function createAssignment(
  courseId: string,
  payload: CreateAssignmentPayload,
): Promise<AssignmentDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto> | AssignmentDto>(
    `/courses/${courseId}/assignments`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function updateAssignment(
  courseId: string,
  assignmentId: string,
  payload: UpdateAssignmentPayload,
): Promise<AssignmentDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto> | AssignmentDto>(
    `/courses/${courseId}/assignments/${assignmentId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function publishAssignment(
  courseId: string,
  assignmentId: string,
): Promise<AssignmentDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto> | AssignmentDto>(
    `/courses/${courseId}/assignments/${assignmentId}/publish`,
    {
      method: 'POST',
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function closeAssignment(
  courseId: string,
  assignmentId: string,
): Promise<AssignmentDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto> | AssignmentDto>(
    `/courses/${courseId}/assignments/${assignmentId}/close`,
    {
      method: 'POST',
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

/** CS-03: mở lại bài tập đã đóng (CLOSED → PUBLISHED) */
export async function reopenAssignment(courseId: string, assignmentId: string): Promise<AssignmentDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto> | AssignmentDto>(
    `/courses/${courseId}/assignments/${assignmentId}/reopen`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/**
 * CS-03 / NC-A5: xóa mềm bài tập — chuyển vào thùng rác cùng bài nộp và cột điểm, khôi phục được trong 30 ngày
 * (máy chủ trả `trashed: true`).
 */
export async function deleteAssignment(
  courseId: string,
  assignmentId: string,
): Promise<{ id: string; deleted?: boolean; trashed?: boolean }> {
  const res = await apiFetch<ApiEnvelope<{ id: string; deleted?: boolean; trashed?: boolean }>>(
    `/courses/${courseId}/assignments/${assignmentId}`,
    { method: 'DELETE', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** CS-05: công bố điểm (bài tập bật công bố thủ công) */
export async function releaseAssignmentGrades(
  courseId: string,
  assignmentId: string,
): Promise<AssignmentDto & { releasedCount: number; notifiedCount: number }> {
  const res = await apiFetch<ApiEnvelope<AssignmentDto & { releasedCount: number; notifiedCount: number }>>(
    `/courses/${courseId}/assignments/${assignmentId}/release-grades`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** CS-15: danh sách hạn riêng theo học viên */
export async function fetchAssignmentOverrides(courseId: string, assignmentId: string): Promise<AssignmentOverrideDto[]> {
  const res = await apiFetch<ApiEnvelope<AssignmentOverrideDto[]>>(
    `/courses/${courseId}/assignments/${assignmentId}/overrides`,
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** CS-15: đặt / sửa hạn riêng cho một học viên */
export async function saveAssignmentOverride(
  courseId: string,
  assignmentId: string,
  studentId: string,
  payload: UpsertAssignmentOverridePayload,
): Promise<AssignmentOverrideDto> {
  const res = await apiFetch<ApiEnvelope<AssignmentOverrideDto>>(
    `/courses/${courseId}/assignments/${assignmentId}/overrides/${studentId}`,
    { method: 'PUT', body: JSON.stringify(payload), skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** CS-15: bỏ hạn riêng — học viên quay về hạn chung */
export async function deleteAssignmentOverride(courseId: string, assignmentId: string, studentId: string): Promise<void> {
  await apiFetch(`/courses/${courseId}/assignments/${assignmentId}/overrides/${studentId}`, {
    method: 'DELETE',
    skipAuthRedirect: true,
  });
}
