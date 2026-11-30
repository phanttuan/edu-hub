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

/** Một trang bảng tin thông báo lớp (CS-37: phân trang phía máy chủ) */
export interface AnnouncementPage {
  items: AnnouncementDto[];
  /** id bài cuối của trang — truyền vào `before` để lấy trang kế; null khi hết */
  nextCursor: string | null;
  /** Tổng số bài khớp bộ lọc */
  total: number;
}
