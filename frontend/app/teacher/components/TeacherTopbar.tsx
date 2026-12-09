"use client";

import Link from "next/link";
import Image from "next/image";
import { ChevronDown, ChevronRight, Menu, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { logoutUser } from "@/lib/auth";
import { LanguageSwitch, useI18n } from "@/lib/i18n";
import type { TeacherProfile } from "@/lib/types/teacher";
import type { NotificationAudience } from "@/lib/types/notification";
import NotificationBell from "@/app/components/notifications/NotificationBell";
import { useMediaQuery } from "@/app/components/common/use-media-query";

export interface TopbarMenuItem {
  label: string;
  href: string;
  isLogout?: boolean;
}

export default function TeacherTopbar({
  profile,
  audience = "teacher",
  searchQuery = "",
  onSearchChange,
  onMenu,
  placeholder,
  menuItems,
  showLogo = false,
  logoHref = "/",
  breadcrumbs,
  actionRight,
}: {
  profile: TeacherProfile | null;
  audience?: NotificationAudience;
  searchQuery?: string;
  onSearchChange?: (v: string) => void;
  onMenu?: () => void;
  placeholder?: string;
  menuItems?: TopbarMenuItem[];
  showLogo?: boolean;
  logoHref?: string;
  breadcrumbs?: { href: string; label: string }[];
  actionRight?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const items: TopbarMenuItem[] = menuItems ?? [
    { label: t("nav.profile"), href: "/teacher/profile" },
    { label: t("nav.logout"), href: "/login", isLogout: true },
  ];
  const resolvedPlaceholder = placeholder || t("common.filterInPage");
  // Điện thoại: ô tìm kiếm chỉ còn ~110px → gợi ý dài bị cắt cụt ("Tìm kh"); hiện gợi ý ngắn, tên truy cập vẫn đầy đủ
  const narrow = useMediaQuery("(max-width: 639px)", false);
  const visiblePlaceholder = narrow ? `${t("common.search")}…` : resolvedPlaceholder;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const showSearch = Boolean(onSearchChange);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white">
      <div className="flex h-[68px] items-center gap-2 px-4 sm:gap-3 sm:px-6">
        {showLogo && (
          <Link
            href={logoHref}
            className="mr-1 flex shrink-0 items-center gap-2 border-r border-slate-200 pr-3 transition hover:opacity-90 sm:mr-2 sm:pr-4"
            title={t("common.backToCourses")}
            aria-label={t("common.backToCourses")}
          >
            <Image src="/images/logo.webp" alt="EduHub" width={140} height={38} priority className="h-8 w-auto object-contain sm:h-9" />
          </Link>
        )}

        {onMenu && (
          <button
            type="button"
            onClick={onMenu}
            aria-label={t("common.openMenu")}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label={t("common.breadcrumb")} className="hidden min-w-0 shrink items-center gap-1 text-[13.5px] md:flex">
            {breadcrumbs.map((b, i) => (
              <span key={`${b.href}-${i}`} className="flex min-w-0 items-center gap-1">
                {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />}
                <Link
                  href={b.href}
                  className="max-w-[220px] truncate rounded-md px-1.5 py-1 font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-brand"
                >
                  {b.label}
                </Link>
              </span>
            ))}
          </nav>
        )}

        {showSearch && (
          <div className="relative w-full min-w-0 max-w-[560px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500 sm:left-4" aria-hidden />
            <input
              type="search"
              aria-label={resolvedPlaceholder || t("common.search")}
              value={searchQuery}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder={visiblePlaceholder}
              maxLength={255}
              className="h-11 w-full rounded-lg border border-transparent bg-slate-100/90 pl-10 pr-3 text-[14px] sm:pl-11 sm:pr-4 text-slate-700 outline-none transition placeholder:text-slate-500 focus:border-brand/40 focus:bg-white focus:ring-4 focus:ring-brand-soft"
            />
          </div>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
          {actionRight}

          <LanguageSwitch />

          <NotificationBell audience={audience} />

          <div ref={profileRef} className="relative">
            {profile ? (
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                // WCAG 2.5.3: tên truy cập bắt đầu bằng đúng chữ đang hiển thị (tên + vai trò); vẫn cần khi màn hẹp ẩn phần chữ
                aria-label={t("nav.accountMenu", { name: profile.fullName, role: profile.role })}
                className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1 transition hover:bg-slate-100 sm:pr-2"
              >
                <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-slate-200">
                  {profile.avatarUrl?.startsWith("blob:") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={profile.avatarUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <Image
                      src={profile.avatarUrl || "/images/teacher.webp"}
                      alt=""
                      width={80}
                      height={80}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  )}
                </span>
                <span className="hidden text-left sm:block">
                  <span className="block max-w-[180px] truncate text-[14px] font-bold leading-tight text-slate-900">
                    {profile.fullName}
                  </span>{" "}
                  <span className="block text-[12px] leading-tight text-slate-600">{profile.role}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-slate-500 sm:block" aria-hidden />
              </button>
            ) : (
              <div className="flex items-center gap-2.5 py-1 pl-1 pr-1 sm:pr-2" role="status" aria-label={t("nav.loadingProfile")}>
                <span className="h-10 w-10 animate-pulse rounded-full bg-slate-200" />
                <span className="hidden space-y-1.5 sm:block">
                  <span className="block h-3 w-28 animate-pulse rounded bg-slate-200" />
                  <span className="block h-2.5 w-16 animate-pulse rounded bg-slate-100" />
                </span>
              </div>
            )}

            {profileOpen && profile && (
              <div
                role="menu"
                className="absolute right-0 top-[calc(100%+8px)] w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl shadow-slate-900/10"
              >
                {items.map((i) =>
                  i.isLogout || i.href === "/login" ? (
                    <button
                      key={`${i.href}-${i.label}`}
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        await logoutUser();
                        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                        window.location.href = "/login";
                      }}
                      className="block w-full cursor-pointer px-4 py-2.5 text-left text-sm text-danger transition hover:bg-danger-soft"
                    >
                      {i.label}
                    </button>
                  ) : (
                    <Link
                      key={`${i.href}-${i.label}`}
                      href={i.href}
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                      className="block px-4 py-2.5 text-sm text-slate-700 transition hover:bg-slate-50"
                    >
                      {i.label}
                    </Link>
                  ),
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
