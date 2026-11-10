"use client";

import Link from "next/link";
import Image from "next/image";
import { ChevronDown, Menu, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { logoutUser } from "@/lib/auth";
import type { TeacherProfile } from "@/lib/types/teacher";
import type { NotificationAudience } from "@/lib/types/notification";
import NotificationBell from "@/app/components/notifications/NotificationBell";

const DEFAULT_MENU = [
  { label: "Hồ sơ cá nhân", href: "/teacher/profile" },
  { label: "Đăng xuất", href: "/login" },
];

export default function TeacherTopbar({
  profile,
  audience = "teacher",
  searchQuery,
  onSearchChange,
  onMenu,
  placeholder = "Tìm kiếm khóa học, bài học, sinh viên...",
  menuItems = DEFAULT_MENU,
  showLogo = false,
  logoHref = "/",
  actionRight,
}: {
  profile: TeacherProfile;
  /** Vai trò người xem — quyết định đường dẫn khi bấm thông báo (topbar dùng chung giáo viên / sinh viên) */
  audience?: NotificationAudience;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  onMenu?: () => void;
  placeholder?: string;
  /** Menu dropdown avatar — cho phép tùy biến theo role (student dùng chung topbar này) */
  menuItems?: { label: string; href: string }[];
  showLogo?: boolean;
  logoHref?: string;
  actionRight?: React.ReactNode;
}) {
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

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

  // Nền trắng đặc nên không cần backdrop-blur; bỏ đi vì backdrop-filter biến header thành gốc tọa độ của mọi
  // phần tử position: fixed bên trong (dropdown chuông trên mobile) → popup bám theo header thay vì màn hình
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white">
      <div className="flex h-[68px] items-center gap-3 px-4 sm:px-6">
        {showLogo && (
          <Link
            href={logoHref}
            className="flex items-center gap-2 pr-3 sm:pr-4 mr-1 sm:mr-2 border-r border-slate-200 shrink-0 hover:opacity-90 transition"
            title="Về danh sách khóa học"
          >
            <Image
              src="/images/logo.webp"
              alt="EduHub"
              width={140}
              height={38}
              priority
              className="h-8 sm:h-9 w-auto object-contain"
            />
          </Link>
        )}

        {onMenu && (
          <button
            onClick={onMenu}
            aria-label="Mở menu"
            className="grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden shrink-0"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        {/* Search */}
        <div className="relative w-full min-w-0 max-w-[560px]">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
          <input
            aria-label={placeholder || "Tìm kiếm"}
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={placeholder}
            className="h-11 w-full rounded-lg border border-transparent bg-slate-100/90 pl-11 pr-4 text-[14px] text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-blue-300 focus:bg-white focus:ring-4 focus:ring-blue-100"
          />
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-4">
          {actionRight}

          {/* Chuông thông báo realtime */}
          <NotificationBell audience={audience} />

          {/* Profile */}
          <div ref={profileRef} className="relative">
            <button
              onClick={() => setProfileOpen((v) => !v)}
              className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1 transition hover:bg-slate-100 sm:pr-2"
            >
              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-slate-200">
                {profile.avatarUrl?.startsWith("blob:") ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.avatarUrl}
                    alt={profile.fullName}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Image
                    src={profile.avatarUrl || "/images/teacher.webp"}
                    alt={profile.fullName}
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
                </span>
                <span className="block text-[12px] leading-tight text-slate-500">
                  {profile.role}
                </span>
              </span>
              <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
            </button>

            {profileOpen && (
              <div className="absolute right-0 top-[calc(100%+8px)] w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl shadow-slate-900/10">
                {menuItems.map((i) =>
                  i.label === "Đăng xuất" ? (
                    <button
                      key={i.label}
                      type="button"
                      onClick={async () => {
                        await logoutUser();
                        // Tải lại toàn trang (không dùng router): xóa sạch state trong bộ nhớ của phiên cũ (thông báo, cache API)
                        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                        window.location.href = "/login";
                      }}
                      className="w-full text-left block px-4 py-2.5 text-sm text-red-600 transition hover:bg-red-50 cursor-pointer"
                    >
                      {i.label}
                    </button>
                  ) : (
                    <a
                      key={i.label}
                      href={i.href}
                      className="block px-4 py-2.5 text-sm text-slate-600 transition last:text-red-600 hover:bg-slate-50"
                    >
                      {i.label}
                    </a>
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
