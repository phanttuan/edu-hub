"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { ChevronLeft, ChevronRight, User } from "lucide-react";
import { useSidebarWidthVar } from "@/lib/context/sidebar-context";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { APP_NAV, PROFILE_HREF, resolveActiveNavId, type AppArea, type AppNavItem } from "./app-nav";
import { useMediaQuery } from "./use-media-query";

function Logo({ collapsed }: { collapsed?: boolean }) {
  if (collapsed) {
    return (
      <Link
        href="/"
        aria-label="Về trang chủ"
        className="flex items-center justify-center rounded-xl p-0.5 transition-transform duration-200 hover:scale-105 active:scale-95"
        title="Về trang chủ EduHub"
      >
        <Image src="/images/favicon.png" alt="EduHub" width={40} height={40} priority className="h-10 w-10 object-contain drop-shadow-sm" />
      </Link>
    );
  }
  return (
    <Link href="/" aria-label="Về trang chủ" className="inline-block px-1 py-1">
      <Image src="/images/logo.webp" alt="EduHub" width={160} height={44} priority className="h-9 w-auto object-contain" />
    </Link>
  );
}

function NavLink({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: AppNavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.icon;
  if (collapsed) {
    return (
      <li className="group relative">
        <Link
          href={item.href}
          onClick={onNavigate}
          aria-label={item.label}
          aria-current={active ? "page" : undefined}
          className={`mx-auto flex h-11 w-11 items-center justify-center rounded-xl transition ${
            active ? "bg-brand-soft font-semibold text-brand" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <Icon className="h-5 w-5" aria-hidden />
          <span className="pointer-events-none absolute left-full z-50 ml-3 hidden whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-xl group-hover:block">
            {item.label}
          </span>
        </Link>
      </li>
    );
  }
  return (
    <li>
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-lg border-l-[3px] px-3 py-2.5 text-[15px] font-medium transition ${
          active ? "border-brand bg-brand-soft text-brand" : "border-transparent text-slate-700 hover:bg-slate-100"
        }`}
      >
        <Icon className={`h-5 w-5 ${active ? "text-brand" : "text-slate-500"}`} aria-hidden />
        {item.label}
      </Link>
    </li>
  );
}

/**
 * Thanh bên chính dùng chung cho khu giáo viên, học viên và quản trị (CS-57: bỏ ba bản gần như giống nhau).
 * - Máy tính: cố định bên trái, thu gọn được.
 * - Di động: ngăn kéo trượt vào; khi đóng thì `inert` (không nhận Tab / trình đọc màn hình),
 *   khi mở thì giữ tiêu điểm bên trong và Esc để đóng.
 */
export default function AppSidebar({
  area,
  mobileOpen,
  onClose,
  activeId,
  collapsed = false,
  onToggleCollapse,
  footer,
}: {
  area: AppArea;
  mobileOpen: boolean;
  onClose: () => void;
  /** id mục đang chọn (vd. "home", "content"); không khớp mục nào thì dò theo đường dẫn */
  activeId?: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Nội dung phụ ở đáy thanh bên (khi mở rộng) */
  footer?: React.ReactNode;
}) {
  useSidebarWidthVar(collapsed);
  const pathname = usePathname();
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const asideRef = useRef<HTMLElement>(null);
  const drawerOpen = mobileOpen && !isDesktop;
  useFocusTrap(asideRef, drawerOpen, onClose);

  const items = APP_NAV[area];
  const profileHref = PROFILE_HREF[area];
  const current = resolveActiveNavId(
    profileHref ? [...items, { id: "profile", label: "Hồ sơ cá nhân", href: profileHref, icon: User }] : items,
    activeId,
    pathname,
  );

  return (
    <>
      {drawerOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Đóng menu"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        />
      )}

      <aside
        ref={asideRef}
        aria-label="Điều hướng chính"
        // Di động + đang đóng: nằm ngoài màn hình → loại khỏi thứ tự Tab và cây trợ năng (CS-57)
        inert={!isDesktop && !mobileOpen}
        role={drawerOpen ? "dialog" : undefined}
        aria-modal={drawerOpen ? true : undefined}
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200/80 bg-white transition-all duration-300 ease-in-out ${
          collapsed ? "lg:w-[72px]" : "lg:w-[248px]"
        } ${mobileOpen ? "w-[248px] translate-x-0" : "max-lg:-translate-x-full lg:translate-x-0"}`}
      >
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
            title={collapsed ? "Mở rộng menu" : "Thu gọn menu"}
            className="absolute -right-3.5 top-1/2 z-50 hidden h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-md transition-all hover:scale-110 hover:border-brand hover:text-brand active:scale-95 lg:flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        )}

        <div className={`flex h-[68px] items-center border-b border-slate-200/80 bg-white transition-all ${collapsed ? "justify-center px-2" : "px-4"}`}>
          <Logo collapsed={collapsed} />
        </div>

        <nav className={`flex-1 overflow-y-auto pb-4 pt-3 ${collapsed ? "px-2" : "px-3"}`}>
          <ul className="space-y-1.5">
            {items.map((item) => (
              <NavLink key={item.id} item={item} active={current === item.id} collapsed={collapsed} onNavigate={onClose} />
            ))}
          </ul>

          {profileHref && (
            <>
              <div className="my-4 border-t border-slate-100" />
              <ul>
                <NavLink
                  item={{ id: "profile", label: "Hồ sơ cá nhân", href: profileHref, icon: User }}
                  active={current === "profile"}
                  collapsed={collapsed}
                  onNavigate={onClose}
                />
              </ul>
            </>
          )}
        </nav>

        {!collapsed && footer}
      </aside>
    </>
  );
}
