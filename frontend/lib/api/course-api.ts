import { apiFetch } from './http-client';
import { translate } from '../i18n';
import type {
  CourseDto,
  CreateCoursePayload,
  UpdateCoursePayload,
  UpdateCourseStatusPayload,
  CourseListResponse,
  CourseMembersResponse,
  BackendCourseStatus,
} from '../types/course';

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

export async function fetchTeacherCourses(params?: {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<CourseListResponse> {
  const query = new URLSearchParams();
  if (params?.status) query.set('status', params.status);
  if (params?.search) query.set('search', params.search);
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));

  const qs = query.toString();
  const url = `/courses${qs ? `?${qs}` : ''}`;
  const res = await apiFetch<ApiEnvelope<CourseListResponse> | CourseListResponse>(url);
  return unwrap(res);
}

/**
 * Lấy toàn bộ khóa học của người dùng (đi qua mọi trang, 50 khóa / trang).
 * Dùng cho bộ lọc / form ở trang Lịch và trang danh sách khóa học, nơi không được thiếu khóa nào
 * vì phân trang mặc định 20. Truyền `status: "all"` để lấy cả khóa đã lưu trữ (backend mặc định ẩn).
 */
export async function fetchAllMyCourses(params?: { status?: string }): Promise<CourseDto[]> {
  const all: CourseDto[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await fetchTeacherCourses({ ...params, page, limit: 50 });
    all.push(...(res.items ?? []));
    if (!res.meta || page >= res.meta.totalPages) break;
  }
  return all;
}

export async function fetchCourseDetail(courseId: string): Promise<CourseDto> {
  const res = await apiFetch<ApiEnvelope<CourseDto> | CourseDto>(`/courses/${courseId}`);
  return unwrap(res);
}

export async function fetchCourseMembers(courseId: string): Promise<CourseMembersResponse> {
  const res = await apiFetch<ApiEnvelope<CourseMembersResponse> | CourseMembersResponse>(
    `/courses/${courseId}/members`,
  );
  return unwrap(res);
}

/** Gỡ học viên khỏi khóa học (CH-91) — chỉ dành cho chủ sở hữu khóa học */
export async function removeCourseMember(
  courseId: string,
  userId: string,
): Promise<{ message: string; data: unknown }> {
  const res = await apiFetch<ApiEnvelope<{ message: string; data: unknown }>>(
    `/courses/${courseId}/members/${userId}`,
    {
      method: 'DELETE',
    },
  );
  return unwrap(res);
}

/** Khôi phục học viên đã bị gỡ (học viên bị gỡ không tự tham gia lại bằng mã mời được) */
export async function restoreCourseMember(
  courseId: string,
  userId: string,
): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }>>(
    `/courses/${courseId}/members/${userId}/restore`,
    { method: 'POST' },
  );
  return unwrap(res);
}

export async function createCourse(payload: CreateCoursePayload): Promise<CourseDto> {
  const res = await apiFetch<ApiEnvelope<CourseDto> | CourseDto>('/courses', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return unwrap(res);
}

export async function updateCourse(
  courseId: string,
  payload: UpdateCoursePayload,
): Promise<CourseDto> {
  const res = await apiFetch<ApiEnvelope<CourseDto> | CourseDto>(`/courses/${courseId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return unwrap(res);
}

export async function updateCourseStatus(
  courseId: string,
  status: BackendCourseStatus,
): Promise<CourseDto> {
  const payload: UpdateCourseStatusPayload = { status };
  const res = await apiFetch<ApiEnvelope<CourseDto> | CourseDto>(
    `/courses/${courseId}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return unwrap(res);
}

/** Đổi mã khóa học (CS-22): mã cũ hết hiệu lực ngay */
export async function regenerateCourseCode(courseId: string): Promise<CourseDto> {
  const res = await apiFetch<ApiEnvelope<CourseDto> | CourseDto>(`/courses/${courseId}/code/regenerate`, {
    method: 'POST',
  });
  return unwrap(res);
}

/** Học viên tự rời khóa học (CS-22) — bài nộp, điểm được giữ; tham gia lại được bằng mã nếu khóa còn nhận */
export async function leaveCourse(courseId: string): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/courses/${courseId}/leave`, {
    method: 'POST',
  });
  return unwrap(res);
}

/** Xóa khóa học tạo nhầm — máy chủ trả 409 nếu đã có dữ liệu học tập (CS-22, CS-63) */
export async function deleteCourse(courseId: string): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>(`/courses/${courseId}`, {
    method: 'DELETE',
  });
  return unwrap(res);
}

export interface JoinCourseResult {
  message: string;
  course: CourseDto;
}

export async function joinCourse(courseCode: string): Promise<JoinCourseResult> {
  const res = await apiFetch<ApiEnvelope<CourseDto>>('/courses/join', {
    method: 'POST',
    body: JSON.stringify({ courseCode }),
    skipAuthRedirect: true,
  });
  return {
    message: res.message || translate('apiErrors.joinCourseSuccess'),
    course: res.data,
  };
}

export async function fetchStudentCourses(params?: {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<CourseListResponse> {
  return fetchTeacherCourses(params);
}

