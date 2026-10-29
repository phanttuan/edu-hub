import { apiFetch } from './http-client';
import type {
  GradebookMatrixResponse,
  GradeConfigDto,
  UpdateGradeConfigPayload,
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
): Promise<GradebookMatrixResponse> {
  const res = await apiFetch<ApiEnvelope<GradebookMatrixResponse>>(
    `/courses/${courseId}/gradebook`,
    { skipAuthRedirect: true },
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
