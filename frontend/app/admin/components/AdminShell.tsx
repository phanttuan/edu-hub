"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AdminSidebar from "./AdminSidebar";
import AdminTopbar from "./AdminTopbar";
import { fetchUserProfile } from "@/lib/api/user-api";
import { invalidateApiCache } from "@/lib/api/http-client";
import type { UserProfile } from "@/lib/types/user";
import { useSidebar } from "@/lib/context/sidebar-context";

/** Hồ sơ quản trị đã xác thực, giữ giữa các lần chuyển trang (chỉ tồn tại phía client) → đổi tab không nháy màn hình chờ */
let cachedAdminProfile: UserProfile | null = null;

export default function AdminShell({
  activeId,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  children,
}: {
  activeId: string;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(() => cachedAdminProfile);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { collapsed, toggleCollapse } = useSidebar();
  const router = useRouter();
  useEffect(() => {
    let active = true;
    // Lần đầu (chưa có hồ sơ) luôn hỏi máy chủ; các lần đổi tab sau vẫn kiểm tra lại ở nền nhưng không chặn giao diện.
    // Quyền thật do máy chủ kiểm ở từng API — bước này chỉ để điều hướng người không phải admin ra ngoài.
    if (!cachedAdminProfile) invalidateApiCache("/users/me");
    fetchUserProfile()
      .then((user) => {
        if (!active) return;
        if (user.role !== "ADMIN") {
          cachedAdminProfile = null;
          router.replace("/forbidden");
          return;
        }
        cachedAdminProfile = user;
        setProfile(user);
      })
      .catch(() => {
        if (active && !cachedAdminProfile) setError("Không thể xác thực phiên quản trị.");
      });
    return () => {
      active = false;
    };
  }, [attempt, router]);
  if (!profile)
    return (
      <div className="p-8" role="status">
        {error || "Đang xác thực…"}
        {error && (
          <button
            className="ml-3 text-blue-700"
            onClick={() => {
              setError("");
              setAttempt(attempt + 1);
            }}
          >
            Thử lại
          </button>
        )}
      </div>
    );
  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,_#eef2ff_0%,_#f8fafc_45%,_#f8fafc_100%)] text-slate-900">
      <AdminSidebar
        mobileOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeId={activeId}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
      />
      <div
        className={`flex min-h-screen flex-col transition-all duration-300 ${collapsed ? "lg:pl-[72px]" : "lg:pl-[248px]"}`}
      >
        <AdminTopbar
          profile={profile}
          searchQuery={searchValue}
          onSearchChange={onSearchChange}
          onMenu={() => setSidebarOpen(true)}
          placeholder={searchPlaceholder}
        />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
export function Toast({ message }: { message: string }) {
  return message ? (
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-[180] -translate-x-1/2 rounded-full bg-slate-900 px-5 py-2.5 text-sm text-white"
    >
      {message}
    </div>
  ) : null;
}
