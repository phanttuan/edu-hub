import { apiFetch, apiFetchRaw } from './http-client';
import { translate } from '../i18n';
import type {
  GradebookExportFormat,
  GradebookMatrixResponse,
  GradeConfigDto,
  GradeHistoryResponse,
  MyCourseGradesResponse,
  UpdateGradeConfigPayload,
  UpdateGradePayload,
  UpdateGradeResponse,
} from '../types/gradebook';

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

/** Giáo viên chủ khóa học: tải ma trận Sổ điểm của khóa học */
export async function fetchCourseGradebook(
  courseId: string,
  signal?: AbortSignal,
): Promise<GradebookMatrixResponse> {
  const res = await apiFetch<ApiEnvelope<GradebookMatrixResponse>>(
    `/courses/${courseId}/gradebook`,
    { skipAuthRedirect: true, signal },
  );
  return unwrap(res);
}

/** Giáo viên chủ khóa học: tải cấu hình trọng số điểm */
export async function fetchCourseGradeConfig(
  courseId: string,
): Promise<GradeConfigDto> {
  const res = await apiFetch<ApiEnvelope<GradeConfigDto>>(
    `/courses/${courseId}/grade-config`,
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** Giáo viên chủ khóa học: cập nhật cấu hình trọng số điểm (tổng = 100%) */
export async function updateCourseGradeConfig(
  courseId: string,
  payload: UpdateGradeConfigPayload,
): Promise<GradeConfigDto> {
  const res = await apiFetch<ApiEnvelope<GradeConfigDto>>(
    `/courses/${courseId}/grade-config`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

/** Giáo viên chủ khóa học: sửa / nhập điểm thủ công một ô (đầu điểm × học viên) */
export async function updateCourseGrade(
  courseId: string,
  gradeItemId: string,
  studentId: string,
  payload: UpdateGradePayload,
): Promise<UpdateGradeResponse> {
  const res = await apiFetch<ApiEnvelope<UpdateGradeResponse>>(
    `/courses/${courseId}/gradebook/items/${gradeItemId}/students/${studentId}`,
    { method: 'PATCH', body: JSON.stringify(payload), skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** Giáo viên chủ khóa học: xóa điểm một ô (lịch sử được giữ; quiz → tính lại điểm tự động) */
export async function deleteCourseGrade(
  courseId: string,
  gradeItemId: string,
  studentId: string,
  reason?: string,
): Promise<GradeHistoryResponse> {
  // CS-10: lý do đi trong body (không đưa vào URL — tránh lọt vào nhật ký truy cập)
  const res = await apiFetch<ApiEnvelope<GradeHistoryResponse>>(
    `/courses/${courseId}/gradebook/items/${gradeItemId}/students/${studentId}`,
    { method: 'DELETE', body: JSON.stringify({ reason: reason?.trim() || undefined }), skipAuthRedirect: true },
  );
  return unwrap(res);
}

/** Giáo viên chủ khóa học: lịch sử thay đổi điểm của một ô */
export async function fetchGradeHistory(
  courseId: string,
  gradeItemId: string,
  studentId: string,
  signal?: AbortSignal,
): Promise<GradeHistoryResponse> {
  const res = await apiFetch<ApiEnvelope<GradeHistoryResponse>>(
    `/courses/${courseId}/gradebook/items/${gradeItemId}/students/${studentId}/history`,
    { skipAuthRedirect: true, signal },
  );
  return unwrap(res);
}

/** Giáo viên chủ khóa học: tải sổ điểm dạng CSV / Excel về máy, trả về tên tệp */
export async function downloadCourseGradebook(
  courseId: string,
  format: GradebookExportFormat,
): Promise<string> {
  const res = await apiFetchRaw(`/courses/${courseId}/gradebook/export?format=${format}`, {
    skipAuthRedirect: true,
  });
  if (!res.ok) {
    let message = translate('apiErrors.exportGradebookFailed');
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // body không phải JSON → giữ thông báo mặc định
    }
    throw new Error(message);
  }
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const fileName = encoded ? decodeURIComponent(encoded) : `so-diem.${format}`;

  const objectUrl = URL.createObjectURL(await res.blob());
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  return fileName;
}

/** Học viên: điểm của chính mình trong một khóa học */
export async function fetchMyCourseGrades(courseId: string, signal?: AbortSignal): Promise<MyCourseGradesResponse> {
  const res = await apiFetch<ApiEnvelope<MyCourseGradesResponse>>(
    `/courses/${courseId}/gradebook/me`,
    { skipAuthRedirect: true, signal },
  );
  return unwrap(res);
}

/** CS-01: cho 0 mọi học viên chưa nộp / chưa làm của một cột (hoạt động đã quá hạn hoặc đã đóng) */
export async function fillMissingWithZero(courseId: string, gradeItemId: string): Promise<{ created: number }> {
  const res = await apiFetch<ApiEnvelope<{ created: number }>>(
    `/courses/${courseId}/gradebook/items/${gradeItemId}/fill-missing-zero`,
    { method: 'POST', skipAuthRedirect: true },
  );
  return unwrap(res);
}
