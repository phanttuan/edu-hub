import type { CursorPageMeta } from "./notification";

export interface AnnouncementDto {
  id: string;
  courseId: string;
  authorId: string;
  author: { id: string; fullName: string; avatarUrl: string | null };
  title: string;
  content: string;
  status: "ACTIVE" | "CANCELLED";
  createdAt: string;
  updatedAt: string;
}

export interface CreateAnnouncementPayload {
  title: string;
  content: string;
}
export type UpdateAnnouncementPayload = Partial<CreateAnnouncementPayload>;

/**
 * Một trang bảng tin thông báo lớp (NC-A2: `{ items, meta }`). Lật trang bằng `page` hoặc con trỏ
 * `before` = `meta.nextCursor` ("Xem thêm", ổn định khi có bài mới chen vào); `meta.total` = tổng bài khớp bộ lọc.
 */
export interface AnnouncementPage {
  items: AnnouncementDto[];
  meta: CursorPageMeta;
}
