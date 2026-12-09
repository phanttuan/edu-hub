import { apiFetch, apiFetchRaw } from "./http-client";
import type { AdminAiUsageResponse, AdminAuditLog, AdminPage, AdminUser } from "../types/admin";
import type { BackendCourseStatus, CourseDto } from "../types/course";

export interface AdminQuery {
  search?: string;
  status?: string;
  role?: string;
  page: number;
  limit: number;
}
export interface AdminAuditQuery {
  /** Tên / email người thực hiện, IP hoặc mã yêu cầu (CS-47) */
  search?: string;
  action?: string;
  entityType?: string;
  /** Mã đối tượng bị tác động */
  entityId?: string;
  actorId?: string;
  from?: string;
  to?: string;
  page: number;
  limit: number;
}
export interface AdminAiUsageQuery {
  days?: 7 | 30 | 90;
  feature?: string;
  status?: string;
  search?: string;
  page: number;
  limit: number;
}
function queryString(query: AdminQuery | AdminAuditQuery | AdminAiUsageQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== "" && value !== undefined) params.set(key, String(value));
  return params.toString();
}
type ReadOptions = { signal?: AbortSignal };
async function read<T>(path: string, options: ReadOptions = {}) {
  // Tải lại sau mutation phải tạo request mới, tránh dùng chung GET đang chạy từ trước mutation.
  // `signal`: `useQuery` hủy yêu cầu cũ khi người dùng gõ tiếp ô tìm kiếm / đổi bộ lọc.
  const response = await apiFetchRaw(path, { cache: "no-store", signal: options.signal });
  return ((await response.json()) as { data: T }).data;
}
/** Tìm theo tên / email: máy chủ xếp hạng bằng chỉ mục trigram — giao diện không lọc thêm */
export const fetchAdminUsers = (query: AdminQuery, options?: ReadOptions) =>
  read<AdminPage<AdminUser>>(`/admin/users?${queryString(query)}`, options);
export const fetchAdminUser = (id: string, options?: ReadOptions) =>
  read<AdminUser>(`/admin/users/${id}`, options);
export const fetchAdminCourses = (query: AdminQuery, options?: ReadOptions) =>
  read<AdminPage<CourseDto>>(`/admin/courses?${queryString(query)}`, options);
export const fetchAdminCourse = (id: string, options?: ReadOptions) =>
  read<CourseDto>(`/admin/courses/${id}`, options);
export async function changeAdminUserStatus(
  id: string,
  status: AdminUser["status"],
  reason: string,
) {
  return (
    await apiFetch<{ data: AdminUser }>(`/admin/users/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, reason }),
    })
  ).data;
}
export async function changeAdminCourseStatus(
  id: string,
  status: BackendCourseStatus,
  reason: string,
) {
  return (
    await apiFetch<{ data: CourseDto }>(`/admin/courses/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, reason }),
    })
  ).data;
}

/** Mời / tạo người dùng: mật khẩu tạm gửi qua email, bắt đổi ở lần đăng nhập đầu (CS-48) */
export async function createAdminUser(payload: { email: string; fullName: string; role: AdminUser["role"] }) {
  return (
    await apiFetch<{ data: AdminUser }>(`/admin/users`, {
      method: "POST",
      body: JSON.stringify(payload),
    })
  ).data;
}
export async function changeAdminUserRole(id: string, role: AdminUser["role"], reason: string) {
  return (
    await apiFetch<{ data: AdminUser }>(`/admin/users/${id}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role, reason }),
    })
  ).data;
}
export async function forceAdminUserPasswordReset(id: string, reason: string) {
  return (
    await apiFetch<{ data: AdminUser }>(`/admin/users/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    })
  ).data;
}
export async function forceAdminUserLogout(id: string, reason: string) {
  return (
    await apiFetch<{ data: { revokedSessions: number } }>(`/admin/users/${id}/logout`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    })
  ).data;
}

export const fetchAuditLogs = (query: AdminAuditQuery, options?: ReadOptions) =>
  read<AdminPage<AdminAuditLog>>(`/admin/audit-logs?${queryString(query)}`, options);

export const fetchAdminAiUsage = (query: AdminAiUsageQuery, options?: ReadOptions) =>
  read<AdminAiUsageResponse>(`/admin/ai-usage?${queryString(query)}`, options);
