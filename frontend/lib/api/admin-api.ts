import { apiFetch, apiFetchRaw } from "./http-client";
import type { AdminAuditLog, AdminPage, AdminUser } from "../types/admin";
import type { BackendCourseStatus, CourseDto } from "../types/course";

export interface AdminQuery {
  search?: string;
  status?: string;
  role?: string;
  page: number;
  limit: number;
}
export interface AdminAuditQuery {
  action?: string;
  entityType?: string;
  actorId?: string;
  from?: string;
  to?: string;
  page: number;
  limit: number;
}
function queryString(query: AdminQuery | AdminAuditQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== "" && value !== undefined) params.set(key, String(value));
  return params.toString();
}
async function read<T>(path: string) {
  // Tải lại sau mutation phải tạo request mới, tránh dùng chung GET đang chạy từ trước mutation.
  const response = await apiFetchRaw(path, { cache: "no-store" });
  return ((await response.json()) as { data: T }).data;
}
export const fetchAdminUsers = (query: AdminQuery) =>
  read<AdminPage<AdminUser>>(`/admin/users?${queryString(query)}`);
export const fetchAdminUser = (id: string) =>
  read<AdminUser>(`/admin/users/${id}`);
export const fetchAdminCourses = (query: AdminQuery) =>
  read<AdminPage<CourseDto>>(`/admin/courses?${queryString(query)}`);
export const fetchAdminCourse = (id: string) =>
  read<CourseDto>(`/admin/courses/${id}`);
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

export const fetchAuditLogs = (query: AdminAuditQuery) =>
  read<AdminPage<AdminAuditLog>>(`/admin/audit-logs?${queryString(query)}`);
