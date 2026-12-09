import { apiFetch } from "./http-client";
import type {
  AnnouncementDto,
  AnnouncementPage,
  CreateAnnouncementPayload,
  UpdateAnnouncementPayload,
} from "../types/announcement";

function unwrap<T>(res: { data: T } | T): T {
  return res && typeof res === "object" && "data" in res
    ? res.data
    : (res as T);
}

/** Bảng tin thông báo lớp `{ items, meta }` (NC-A2) — lật trang bằng `page` hoặc con trỏ `before` = `meta.nextCursor` */
export async function fetchCourseAnnouncements(
  courseId: string,
  params: { before?: string | null; page?: number; limit?: number; q?: string } = {},
  options: { signal?: AbortSignal } = {},
): Promise<AnnouncementPage> {
  const query = new URLSearchParams();
  if (params.before) query.set("before", params.before);
  else if (params.page && params.page > 1) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.q?.trim()) query.set("q", params.q.trim());
  const qs = query.toString();
  return unwrap(
    await apiFetch<{ data: AnnouncementPage }>(
      `/courses/${courseId}/announcements${qs ? `?${qs}` : ""}`,
      { skipAuthRedirect: true, signal: options.signal },
    ),
  );
}

/** Một bài đăng — mở từ liên kết trong thông báo (CS-37) */
export async function fetchCourseAnnouncement(
  courseId: string,
  announcementId: string,
): Promise<AnnouncementDto> {
  return unwrap(
    await apiFetch<{ data: AnnouncementDto }>(
      `/courses/${courseId}/announcements/${announcementId}`,
      { skipAuthRedirect: true },
    ),
  );
}

export async function createCourseAnnouncement(
  courseId: string,
  payload: CreateAnnouncementPayload,
): Promise<AnnouncementDto> {
  return unwrap(
    await apiFetch<{ data: AnnouncementDto }>(
      `/courses/${courseId}/announcements`,
      {
        method: "POST",
        body: JSON.stringify(payload),
        skipAuthRedirect: true,
      },
    ),
  );
}

export async function updateCourseAnnouncement(
  courseId: string,
  announcementId: string,
  payload: UpdateAnnouncementPayload,
): Promise<AnnouncementDto> {
  return unwrap(
    await apiFetch<{ data: AnnouncementDto }>(
      `/courses/${courseId}/announcements/${announcementId}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
        skipAuthRedirect: true,
      },
    ),
  );
}

export async function cancelCourseAnnouncement(
  courseId: string,
  announcementId: string,
): Promise<AnnouncementDto> {
  return unwrap(
    await apiFetch<{ data: AnnouncementDto }>(
      `/courses/${courseId}/announcements/${announcementId}`,
      {
        method: "DELETE",
        skipAuthRedirect: true,
      },
    ),
  );
}
