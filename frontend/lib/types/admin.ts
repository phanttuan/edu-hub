import type { UserProfile } from "./user";
export interface AdminUser extends UserProfile {
  updatedAt: string;
  /** Lý do khóa (hiển thị cho người dùng ở màn đăng nhập) */
  lockReason?: string | null;
  mustChangePassword?: boolean;
}
export interface AdminPage<T> {
  items: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface AdminAuditLog {
  id: string;
  occurredAt: string;
  actor: { id: string; fullName: string; email: string } | null;
  actorType: "USER" | "SYSTEM";
  action: string;
  entityType: string;
  entityId: string;
  beforeData: unknown;
  afterData: unknown;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}
