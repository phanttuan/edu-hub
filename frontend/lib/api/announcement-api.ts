import { apiFetch } from "./http-client";
import type {
  AnnouncementDto,
  CreateAnnouncementPayload,
  UpdateAnnouncementPayload,
} from "../types/announcement";

function unwrap<T>(res: { data: T } | T): T {
  return res && typeof res === "object" && "data" in res
    ? res.data
    : (res as T);
}

export async function fetchCourseAnnouncements(
  courseId: string,
): Promise<AnnouncementDto[]> {
  return unwrap(
    await apiFetch<{ data: AnnouncementDto[] }>(
      `/courses/${courseId}/announcements`,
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
