"use client";

import Image from "next/image";
import { ChevronDown, LogOut, Menu, Search, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { logoutUser } from "@/lib/auth";
import { LanguageSwitch, useI18n } from "@/lib/i18n";
import type { UserProfile } from "@/lib/types/user";
import { useMediaQuery } from "@/app/components/common/use-media-query";

export default function AdminTopbar({
  searchQuery,
  onSearchChange,
  onMenu,
  profile,
  placeholder,
}: {
  searchQuery?: string;
  onSearchChange?: (v: string) => void;
  onMenu: () => void;
  profile: UserProfile;
  placeholder?: string;
}) {
  const { t } = useI18n();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const resolvedPlaceholder = placeholder || t("common.filterInPage");
  // Màn hẹp (< 640px): ô tìm kiếm chỉ còn ~140px → gợi ý ngắn để không bị cắt giữa chữ; tên truy cập giữ nguyên
  const narrow = useMediaQuery("(max-width: 639px)", false);
  const visiblePlaceholder = narrow ? `${t("common.search")}…` : resolvedPlaceholder;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/60 bg-white/85 backdrop-blur-xl">
      <div className="flex h-[68px] items-center gap-3 px-4 sm:px-6">
        <button
          type="button"
          onClick={onMenu}
          aria-label={t("common.openMenu")}
          className="grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>

        {onSearchChange ? (
          <div className="relative w-full max-w-[560px]">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label={t("common.search")}
              maxLength={255}
              placeholder={visiblePlaceholder}
              className="h-11 w-full rounded-xl border border-slate-200/60 bg-slate-50 pl-11 pr-4 text-[14px] text-slate-700 outline-none transition placeholder:text-slate-500 focus:border-brand/40 focus:bg-white focus:ring-4 focus:ring-brand-soft"
            />
          </div>
        ) : (
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
            <ShieldCheck className="h-4 w-4 text-brand" />
            {t("nav.systemAdmin")}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <LanguageSwitch />

          <div ref={profileRef} className="relative">
            <button
              type="button"
              // WCAG 2.5.3: tên truy cập bắt đầu bằng đúng chữ đang hiển thị (tên + vai trò)
              aria-label={t("nav.accountMenu", { name: profile.fullName, role: t("roles.ADMIN") })}
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen((v) => !v)}
              className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1 transition hover:bg-slate-100 sm:pr-2"
            >
              <span className="relative h-10 w-10 overflow-hidden rounded-full bg-slate-200">
                <Image
                  src={profile.avatarUrl || "/images/teacher.webp"}
                  alt=""
                  width={80}
                  height={80}
                  className="h-full w-full object-cover"
                />
              </span>
              <span className="hidden text-left sm:block">
                <span className="block max-w-[180px] truncate text-[14px] font-bold leading-tight text-slate-900">
                  {profile.fullName}
                </span>{" "}
                <span className="block text-[12px] leading-tight text-slate-500">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand">
                    <ShieldCheck className="h-3 w-3" />
                    {t("roles.ADMIN")}
                  </span>
                </span>
              </span>
              <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
            </button>

            {profileOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl shadow-slate-900/10">
                <div className="border-b border-slate-100 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-800">{profile.fullName}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">{profile.email}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await logoutUser();
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                    window.location.href = "/login";
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left text-sm text-danger transition hover:bg-danger-soft"
                >
                  <LogOut className="h-4 w-4" />
                  {t("nav.logout")}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
