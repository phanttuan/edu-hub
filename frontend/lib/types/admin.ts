import type { UserProfile } from "./user";
export interface AdminUser extends UserProfile {
  updatedAt: string;
}
export interface AdminPage<T> {
  items: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}
