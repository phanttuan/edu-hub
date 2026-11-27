"use client";

import Link from "next/link";
import Image from "next/image";
import { ChevronDown, ChevronRight, Menu, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { logoutUser } from "@/lib/auth";
import type { TeacherProfile } from "@/lib/types/teacher";
import type { NotificationAudience } from "@/lib/types/notification";
import NotificationBell from "@/app/components/notifications/NotificationBell";

const DEFAULT_MENU = [
  { label: "Hồ sơ cá nhân", href: "/teacher/profile" },
  { label: "Đăng xuất", href: "/login" },
];

/**
 * Thanh đầu trang dùng chung cho khu giáo viên, học viên và trang trong khóa học.
 * - CS-54: ô tìm kiếm chỉ hiện khi nơi dùng truyền `onSearchChange` (tức là trang có thứ để lọc);
 *   gõ vào ô chỉ lọc tại chỗ, không bao giờ chuyển trang.
 * - CS-57: chưa có hồ sơ thật thì hiện khung chờ, không hiện tên tạm.
 */
export default function TeacherTopbar({
  profile,
  audience = "teacher",
  searchQuery = "",
  onSearchChange,
  onMenu,
  placeholder = "Lọc trong trang này…",
  menuItems = DEFAULT_MENU,
  showLogo = false,
  logoHref = "/",
  breadcrumbs,
  actionRight,
}: {
  /** null = hồ sơ đang tải */
  profile: TeacherProfile | null;
  /** Vai trò người xem — quyết định đường dẫn khi bấm thông báo (topbar dùng chung giáo viên / học viên) */
  audience?: NotificationAudience;
  searchQuery?: string;
  /** Không truyền → ẩn ô tìm kiếm */
  onSearchChange?: (v: string) => void;
  onMenu?: () => void;
  placeholder?: string;
  /** Menu dropdown avatar — cho phép tùy biến theo role (student dùng chung topbar này) */
  menuItems?: { label: string; href: string }[];
  showLogo?: boolean;
  logoHref?: string;
  /** Đường dẫn lối về (vd. "Khóa học" › "Tên khóa học") hiện cạnh logo — CS-55 */
  breadcrumbs?: { href: string; label: string }[];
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

  const showSearch = Boolean(onSearchChange);

  // Nền trắng đặc nên không cần backdrop-blur; bỏ đi vì backdrop-filter biến header thành gốc tọa độ của mọi
  // phần tử position: fixed bên trong (dropdown chuông trên mobile) → popup bám theo header thay vì màn hình
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white">
      <div className="flex h-[68px] items-center gap-3 px-4 sm:px-6">
        {showLogo && (
          <Link
            href={logoHref}
            className="mr-1 flex shrink-0 items-center gap-2 border-r border-slate-200 pr-3 transition hover:opacity-90 sm:mr-2 sm:pr-4"
            title="Về danh sách khóa học"
            aria-label="Về danh sách khóa học"
          >
            <Image src="/images/logo.webp" alt="EduHub" width={140} height={38} priority className="h-8 w-auto object-contain sm:h-9" />
          </Link>
        )}

        {onMenu && (
          <button
            type="button"
            onClick={onMenu}
            aria-label="Mở menu"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label="Đường dẫn" className="hidden min-w-0 shrink items-center gap-1 text-[13.5px] md:flex">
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
            <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-500" aria-hidden />
            <input
              type="search"
              aria-label={placeholder || "Tìm kiếm"}
              value={searchQuery}
              onChange={(e) => onSearchChange?.(e.target.value)}
              placeholder={placeholder}
              maxLength={255}
              className="h-11 w-full rounded-lg border border-transparent bg-slate-100/90 pl-11 pr-4 text-[14px] text-slate-700 outline-none transition placeholder:text-slate-500 focus:border-brand/40 focus:bg-white focus:ring-4 focus:ring-brand-soft"
            />
          </div>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-4">
          {actionRight}

          {/* Chuông thông báo realtime */}
          <NotificationBell audience={audience} />

          {/* Profile */}
          <div ref={profileRef} className="relative">
            {profile ? (
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                aria-label={`Tài khoản: ${profile.fullName}`}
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
                  </span>
                  <span className="block text-[12px] leading-tight text-slate-600">{profile.role}</span>
                </span>
                <ChevronDown className="hidden h-4 w-4 text-slate-500 sm:block" aria-hidden />
              </button>
            ) : (
              // Hồ sơ đang tải: khung chờ thay cho tên tạm (CS-57)
              <div className="flex items-center gap-2.5 py-1 pl-1 pr-1 sm:pr-2" role="status" aria-label="Đang tải hồ sơ">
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
                {menuItems.map((i) =>
                  i.label === "Đăng xuất" ? (
                    <button
                      key={i.label}
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        // logoutUser → clearClientSession phát "auth:session-cleared" → SessionSync báo các tab khác (CS-57)
                        await logoutUser();
                        // Tải lại toàn trang (không dùng router): xóa sạch state trong bộ nhớ của phiên cũ (thông báo, cache API)
                        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                        window.location.href = "/login";
                      }}
                      className="block w-full cursor-pointer px-4 py-2.5 text-left text-sm text-red-600 transition hover:bg-red-50"
                    >
                      {i.label}
                    </button>
                  ) : (
                    <Link
                      key={i.label}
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
