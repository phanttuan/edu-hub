import { apiFetch } from './http-client';
import { translate } from '../i18n';
import type {
  ResourceDto,
  ResourcePreviewResponse,
} from '../types/resource';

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
 * Lấy danh sách tài liệu của bài học (đã lọc theo quyền học viên / giáo viên)
 */
export async function fetchLessonResources(
  lessonId: string,
): Promise<ResourceDto[]> {
  const res = await apiFetch<ApiEnvelope<ResourceDto[]> | ResourceDto[]>(
    `/lessons/${lessonId}/resources`,
  );
  return unwrap(res);
}

/**
 * Lấy signed preview URL (thời hạn 10 phút) để xem tài liệu trực tiếp
 */
export async function fetchResourcePreview(
  resourceId: string,
): Promise<ResourcePreviewResponse> {
  const res = await apiFetch<
    ApiEnvelope<ResourcePreviewResponse> | ResourcePreviewResponse
  >(`/resources/${resourceId}/preview`);
  return unwrap(res);
}

/**
 * Lấy signed download URL (có flag fl_attachment) để tải tài liệu về máy
 */
export async function fetchResourceDownload(
  resourceId: string,
): Promise<ResourcePreviewResponse> {
  const res = await apiFetch<
    ApiEnvelope<ResourcePreviewResponse> | ResourcePreviewResponse
  >(`/resources/${resourceId}/download`);
  return unwrap(res);
}

/**
 * Tải tệp về máy với đúng tên gốc.
 * URL ký của Cloudinary luôn đặt tên chung (vd. file.pdf) nên tải qua fetch → Blob rồi tự đặt tên.
 * Lỗi (mạng / CORS) thì mở thẳng URL như cũ.
 */
export async function triggerResourceDownload(
  resourceId: string,
  preferredFileName?: string,
): Promise<void> {
  const data = await fetchResourceDownload(resourceId);
  if (!data?.url) {
    throw new Error(translate('apiErrors.downloadUrlMissing'));
  }
  const fileName = preferredFileName || data.fileName || 'download';

  const link = document.createElement('a');
  link.setAttribute('download', fileName);
  link.setAttribute('rel', 'noopener noreferrer');
  let objectUrl: string | null = null;
  try {
    const res = await fetch(data.url);
    if (!res.ok) throw new Error(String(res.status));
    objectUrl = URL.createObjectURL(await res.blob());
    link.href = objectUrl;
  } catch {
    link.href = data.url;
    link.setAttribute('target', '_blank');
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl!), 10_000);
}
