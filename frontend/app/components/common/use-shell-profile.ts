"use client";

import { useEffect, useState } from "react";
import { fetchUserProfile } from "@/lib/api/user-api";
import type { TeacherProfile } from "@/lib/types/teacher";

/** Hồ sơ hiển thị ở khung giao diện (thanh trên, băng chỉ xem) */
export interface ShellProfile extends TeacherProfile {
  /** Mã vai trò gốc từ máy chủ: ADMIN | TEACHER | STUDENT */
  roleCode: string;
}

const DEFAULT_AVATAR: Record<string, string> = {
  TEACHER: "/images/teacher.webp",
  ADMIN: "/images/teacher.webp",
  STUDENT: "/images/student.webp",
};

export function roleLabelOf(role?: string | null): string {
  if (role === "ADMIN") return "Quản trị viên";
  if (role === "TEACHER") return "Giáo viên";
  if (role === "STUDENT") return "Học viên";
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

/** Giữ giữa các lần chuyển trang (chỉ phía client) → tên / ảnh không nháy khi đổi trang; xóa khi đăng xuất */
let cachedProfile: ShellProfile | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("auth:session-cleared", () => {
    cachedProfile = null;
  });
}

/**
 * Hồ sơ người đang đăng nhập cho các khung giao diện (TeacherShell, StudentShell, CourseShell).
 * Trả `null` cho tới khi biết tên thật — KHÔNG dùng tên giả "gv-001 / st-001" (CS-57); thanh trên hiện khung chờ.
 * Đọc nhanh bản lưu cục bộ rồi xác nhận với máy chủ; nghe sự kiện `user-profile-updated` khi người dùng sửa hồ sơ.
 */
export function useShellProfile(): ShellProfile | null {
  const [profile, setProfile] = useState<ShellProfile | null>(() => cachedProfile);

  useEffect(() => {
    if (profile?.fullName) cachedProfile = profile;
  }, [profile]);

  useEffect(() => {
    let active = true;
    // Đặt state qua microtask để không set-state đồng bộ trong effect
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = localStorage.getItem("user");
        if (raw) {
          const u = JSON.parse(raw) as RawUser;
          if (u?.fullName) setProfile((prev) => prev ?? toShellProfile(u));
        }
      } catch {}
    });

    fetchUserProfile()
      .then((data) => {
        if (active && data) setProfile((prev) => toShellProfile(data as RawUser, prev));
      })
      .catch(() => {});

    const onUpdate = (e: Event) => {
      const detail = (e as CustomEvent<RawUser>).detail;
      if (detail) setProfile((prev) => toShellProfile(detail, prev));
    };
    window.addEventListener("user-profile-updated", onUpdate);
    return () => {
      active = false;
      window.removeEventListener("user-profile-updated", onUpdate);
    };
  }, []);

  return profile?.fullName ? profile : null;
}
