"use client";

import { useEffect, useState } from "react";
import { fetchUserProfile } from "@/lib/api/user-api";
import type { TeacherProfile } from "@/lib/types/teacher";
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

let cachedProfile: ShellProfile | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("auth:session-cleared", () => {
    cachedProfile = null;
  });
}

export function useShellProfile(): ShellProfile | null {
  // Đăng ký theo dõi ngôn ngữ để nhãn vai trò tự cập nhật khi chuyển VI / EN
  useI18n();
  const [profile, setProfile] = useState<ShellProfile | null>(() => cachedProfile);

  useEffect(() => {
    if (profile?.fullName) cachedProfile = profile;
  }, [profile]);

  useEffect(() => {
    let active = true;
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

  if (!profile?.fullName) return null;
  return {
    ...profile,
    role: roleLabelOf(profile.roleCode || profile.role),
  };
}
