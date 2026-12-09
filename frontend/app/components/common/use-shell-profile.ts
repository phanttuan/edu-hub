"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchUserProfile } from "@/lib/api/user-api";
import { queryKeys } from "@/lib/query/keys";
import type { TeacherProfile } from "@/lib/types/teacher";
import type { UserProfile } from "@/lib/types/user";
import { translate, useI18n } from "@/lib/i18n";

export interface ShellProfile extends TeacherProfile {
  roleCode: string;
}

const DEFAULT_AVATAR: Record<string, string> = {
  TEACHER: "/images/teacher.webp",
  ADMIN: "/images/teacher.webp",
  STUDENT: "/images/student.webp",
};

export function roleLabelOf(role?: string | null): string {
  const code = role?.toUpperCase();
  if (code === "ADMIN") return translate("roles.ADMIN");
  if (code === "TEACHER") return translate("roles.TEACHER");
  if (code === "STUDENT") return translate("roles.STUDENT");
  return role || "";
}

type RawUser = { id?: unknown; fullName?: string | null; role?: string | null; avatarUrl?: string | null };

function toShellProfile(u: RawUser, prev?: ShellProfile | null): ShellProfile {
  const roleCode = (u.role || prev?.roleCode || "").toUpperCase();
  return {
    id: u.id != null && u.id !== "" ? String(u.id) : prev?.id ?? "",
    fullName: u.fullName || prev?.fullName || "",
    role: roleLabelOf(roleCode),
    roleCode,
    avatarUrl: u.avatarUrl || prev?.avatarUrl || DEFAULT_AVATAR[roleCode] || "/images/student.webp",
  };
}

function readStoredUser(): RawUser | null {
  try {
    const raw = localStorage.getItem("user");
    const u = raw ? (JSON.parse(raw) as RawUser) : null;
    return u?.fullName ? u : null;
  } catch {
    return null;
  }
}

/**
 * Hồ sơ hiển thị trên khung (tên, vai trò, ảnh đại diện).
 * NC-C4: dữ liệu nằm trong TanStack Query (`queryKeys.me`) — dùng chung với cổng quản trị và trang hồ sơ,
 * thay cho biến đệm cấp module trước đây; đăng xuất xóa sạch qua `getQueryClient().clear()`.
 * Trong lúc chờ API: hiện tạm thông tin đã lưu ở localStorage lúc đăng nhập.
 */
export function useShellProfile(): ShellProfile | null {
  // Đăng ký theo dõi ngôn ngữ để nhãn vai trò tự cập nhật khi chuyển VI / EN
  useI18n();
  const client = useQueryClient();
  const query = useQuery({ queryKey: queryKeys.me, queryFn: fetchUserProfile, staleTime: 60_000 });
  // localStorage chỉ đọc sau khi gắn vào trình duyệt (khớp HTML dựng phía máy chủ)
  const [stored, setStored] = useState<RawUser | null>(null);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setStored(readStoredUser());
    });
    // Trang hồ sơ vừa lưu → cập nhật ngay khung đang hiện
    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<RawUser>).detail;
      if (!detail) return;
      client.setQueryData<UserProfile>(queryKeys.me, (prev) => (prev ? ({ ...prev, ...detail } as UserProfile) : prev));
      setStored((prev) => ({ ...prev, ...detail }));
    };
    window.addEventListener("user-profile-updated", onUpdate);
    return () => {
      active = false;
      window.removeEventListener("user-profile-updated", onUpdate);
    };
  }, [client]);

  const source = (query.data as RawUser | undefined) ?? stored;
  if (!source?.fullName) return null;
  return toShellProfile(source, stored ? toShellProfile(stored) : null);
}
