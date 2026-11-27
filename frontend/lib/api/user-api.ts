import { apiFetch, invalidateApiCache, refreshSession } from './http-client';
import type { UserProfile, UpdateProfilePayload, ChangePasswordPayload } from '../types/user';

interface ApiEnvelope<T> {
  success: boolean;
  statusCode?: number;
  message?: string;
  data: T;
}

export async function fetchUserProfile(): Promise<UserProfile> {
  // Hồ sơ được nhiều khung (topbar, shell khóa học, trang hồ sơ) cùng xin → đệm 60s, cập nhật hồ sơ là request ghi nên tự xóa đệm
  const res = await apiFetch<ApiEnvelope<UserProfile> | UserProfile>('/users/me', { cacheTtl: 60_000 });
  if (res && typeof res === 'object' && 'data' in res && (res as ApiEnvelope<UserProfile>).data) {
    return (res as ApiEnvelope<UserProfile>).data;
  }
  return res as UserProfile;
}

export async function updateUserProfile(payload: UpdateProfilePayload): Promise<UserProfile> {
  const res = await apiFetch<ApiEnvelope<UserProfile> | UserProfile>('/users/me', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  if (res && typeof res === 'object' && 'data' in res && (res as ApiEnvelope<UserProfile>).data) {
    return (res as ApiEnvelope<UserProfile>).data;
  }
  return res as UserProfile;
}

/** Tải ảnh đại diện (PNG / JPEG / WEBP, tối đa 2MB) lên Cloudinary — trả về hồ sơ với avatarUrl mới */
export async function uploadUserAvatar(file: File): Promise<UserProfile> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch<ApiEnvelope<UserProfile> | UserProfile>('/users/me/avatar', {
    method: 'POST',
    body: form,
  });
  if (res && typeof res === 'object' && 'data' in res && (res as ApiEnvelope<UserProfile>).data) {
    return (res as ApiEnvelope<UserProfile>).data;
  }
  return res as UserProfile;
}

export async function changeUserPassword(payload: ChangePasswordPayload): Promise<{ message: string }> {
  const res = await apiFetch<ApiEnvelope<{ message: string }> | { message: string }>('/users/me/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  // Backend vừa vô hiệu mọi access token cũ và tắt mustChangePassword:
  // làm mới phiên ngay để nhận cookie auth_token mới (không còn cờ mcp) trước khi chuyển trang
  await refreshSession();
  invalidateApiCache();
  if (res && typeof res === 'object' && 'data' in res && (res as ApiEnvelope<{ message: string }>).data) {
    return (res as ApiEnvelope<{ message: string }>).data;
  }
  return res as { message: string };
}
