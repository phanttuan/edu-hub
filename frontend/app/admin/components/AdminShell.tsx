"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AdminSidebar from "./AdminSidebar";
import AdminTopbar from "./AdminTopbar";
import { fetchUserProfile } from "@/lib/api/user-api";
import { invalidateApiCache } from "@/lib/api/http-client";
import type { UserProfile } from "@/lib/types/user";
import { useSidebar } from "@/lib/context/sidebar-context";
import { useI18n } from "@/lib/i18n";

let cachedAdminProfile: UserProfile | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("auth:session-cleared", () => {
    cachedAdminProfile = null;
  });
}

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
  const { t } = useI18n();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(() => cachedAdminProfile);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { collapsed, toggleCollapse } = useSidebar();
  const router = useRouter();

  useEffect(() => {
    let active = true;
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
        if (active && !cachedAdminProfile) setError(t("admin.shellAuthError"));
      });
    return () => {
      active = false;
    };
  }, [attempt, router, t]);

  if (!profile)
    return (
      <div className="p-8" role="status">
        {error || t("admin.shellAuthenticating")}
        {error && (
          <button
            className="ml-3 font-semibold text-brand hover:underline"
            onClick={() => {
              setError("");
              setAttempt(attempt + 1);
            }}
          >
            {t("common.retry")}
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

export { Toast } from "@/app/components/common/LegacyToast";
