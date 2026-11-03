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
