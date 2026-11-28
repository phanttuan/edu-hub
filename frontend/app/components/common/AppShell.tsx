"use client";

import { useState } from "react";
import TeacherTopbar from "@/app/teacher/components/TeacherTopbar";
import { useSidebar } from "@/lib/context/sidebar-context";
import { useI18n } from "@/lib/i18n";
import AppSidebar from "./AppSidebar";
import ReadOnlyBanner from "./ReadOnlyBanner";
import { PROFILE_HREF } from "./app-nav";
import { roleLabelOf, useShellProfile } from "./use-shell-profile";

export interface AppShellProps {
  activeId: string;
  activeHref?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  userProfile?: { id?: string; fullName: string; role?: string; avatarUrl?: string | null };
  children: React.ReactNode;
}

export default function AppShell({
  area,
  activeId,
  searchPlaceholder,
  searchValue,
  onSearchChange,
  userProfile,
  children,
}: AppShellProps & { area: "teacher" | "student" }) {
  const { t } = useI18n();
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
            { label: t("nav.profile"), href: profileHref },
            { label: t("nav.logout"), href: "/login", isLogout: true },
          ]}
        />
        {loaded?.roleCode === "ADMIN" && (
          <ReadOnlyBanner areaLabel={area === "teacher" ? t("readOnly.teacherArea") : t("readOnly.studentArea")} />
        )}
        <main className={`mx-auto w-full flex-1 px-4 py-5 transition-[max-width] duration-300 ease-in-out sm:px-6 ${collapsed ? "max-w-[1520px]" : "max-w-[1280px]"}`}>
          {children}
        </main>
      </div>
    </div>
  );
}
