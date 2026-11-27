"use client";

import { useState } from "react";
import TeacherTopbar from "@/app/teacher/components/TeacherTopbar";
import { useSidebar } from "@/lib/context/sidebar-context";
import AppSidebar from "./AppSidebar";
import ReadOnlyBanner from "./ReadOnlyBanner";
import { PROFILE_HREF } from "./app-nav";
import { roleLabelOf, useShellProfile } from "./use-shell-profile";

export interface AppShellProps {
  /** Mục đang chọn trên thanh bên ("home", "content", …); không khớp thì dò theo đường dẫn */
  activeId: string;
  /** Giữ để tương thích; thanh bên tự dò theo đường dẫn */
  activeHref?: string;
  /**
   * CS-54: ô tìm kiếm trên thanh đầu trang CHỈ hiện khi trang thật sự lọc theo nó (truyền `onSearchChange`).
   * Gợi ý nên nói đúng phạm vi, vd. "Lọc khóa học trong trang này…".
   */
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  /** Hồ sơ trang tự tải (trang hồ sơ vừa sửa tên / ảnh) — ưu tiên hơn hồ sơ khung tự tải */
  userProfile?: { id?: string; fullName: string; role?: string; avatarUrl?: string | null };
  children: React.ReactNode;
}

const AREA_LABEL = { teacher: "khu vực giáo viên", student: "khu vực học viên" } as const;

/**
 * Khung dùng chung cho mọi trang /teacher/* và /student/* (CS-57: bỏ hai bản gần như giống nhau):
 * thanh bên chính + thanh đầu trang (chuông thông báo, hồ sơ) + băng "Chế độ chỉ xem" khi quản trị viên ghé xem.
 */
export default function AppShell({
  area,
  activeId,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  userProfile,
  children,
}: AppShellProps & { area: "teacher" | "student" }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const loaded = useShellProfile();
  const { collapsed, toggleCollapse } = useSidebar();

  const profile =
    userProfile?.fullName
      ? {
          id: userProfile.id || loaded?.id || "",
          fullName: userProfile.fullName,
          role: roleLabelOf(userProfile.role) || loaded?.role || "",
          avatarUrl: userProfile.avatarUrl || loaded?.avatarUrl || "",
        }
      : loaded;

  // Trang hồ sơ không có gì để lọc → ẩn ô tìm kiếm dù trang có truyền vào (CS-54)
  const searchEnabled = Boolean(onSearchChange) && activeId !== "profile";
  const profileHref = PROFILE_HREF[area] ?? "/";

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900">
      <AppSidebar
        area={area}
        mobileOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeId={activeId}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
      />

      <div className={`flex min-h-screen flex-col transition-all duration-300 ease-in-out ${collapsed ? "lg:pl-[72px]" : "lg:pl-[248px]"}`}>
        <TeacherTopbar
          profile={profile}
          audience={area}
          searchQuery={searchValue ?? ""}
          onSearchChange={searchEnabled ? onSearchChange : undefined}
          onMenu={() => setSidebarOpen(true)}
          placeholder={searchPlaceholder}
          menuItems={[
            { label: "Hồ sơ cá nhân", href: profileHref },
            { label: "Đăng xuất", href: "/login" },
          ]}
        />
        {loaded?.roleCode === "ADMIN" && <ReadOnlyBanner areaLabel={AREA_LABEL[area]} />}
        <main className={`mx-auto w-full flex-1 px-4 py-5 transition-[max-width] duration-300 ease-in-out sm:px-6 ${collapsed ? "max-w-[1520px]" : "max-w-[1280px]"}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
