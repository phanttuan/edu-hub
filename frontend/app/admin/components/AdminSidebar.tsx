"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  ScrollText,
  ShieldCheck,
  Users,
} from "lucide-react";
const adminSidebarNav = [
  { id: "users", label: "Người dùng", href: "/admin/users", icon: "users" },
  { id: "classes", label: "Khóa học", href: "/admin/classes", icon: "classes" },
  {
    id: "audit-logs",
    label: "Nhật ký",
    href: "/admin/audit-logs",
    icon: "audit-logs",
  },
] as const;
import { useSidebarWidthVar } from "@/lib/context/sidebar-context";

const ICONS = {
  users: Users,
  classes: GraduationCap,
  "audit-logs": ScrollText,
} as const;

function Logo({ collapsed }: { collapsed?: boolean }) {
  if (collapsed) {
    return (
      <Link
        href="/"
        aria-label="Về trang chủ"
        className="flex items-center justify-center p-0.5 rounded-xl transition-transform hover:scale-105 active:scale-95 duration-200"
        title="Về trang chủ EduHub"
      >
        <Image
          src="/images/favicon.png"
          alt="EduHub"
          width={40}
          height={40}
          priority
          className="h-10 w-10 object-contain drop-shadow-sm"
        />
      </Link>
    );
  }
  return (
    <Link href="/" aria-label="Về trang chủ" className="inline-block px-1 py-1">
      <Image
        src="/images/logo.webp"
        alt="EduHub"
        width={160}
        height={44}
        priority
        className="h-9 w-auto object-contain"
      />
    </Link>
  );
}

export default function AdminSidebar({
  mobileOpen,
  onClose,
  activeId,
  collapsed = false,
  onToggleCollapse,
}: {
  mobileOpen: boolean;
  onClose: () => void;
  activeId: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  useSidebarWidthVar(collapsed);
  return (
    <>
      {mobileOpen && (
        <button
          aria-label="Đóng menu"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200/80 bg-white transition-all duration-300 ease-in-out ${
          collapsed ? "lg:w-[72px]" : "lg:w-[248px]"
        } ${mobileOpen ? "w-[248px] translate-x-0" : "max-lg:-translate-x-full lg:translate-x-0"}`}
      >
        {/* Nút tròn nổi viền (floating toggle) thu gọn / mở rộng (<>) đặt ngay chính giữa chiều cao sidebar */}
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Mở rộng menu (>)" : "Thu gọn menu (<)"}
            title={collapsed ? "Mở rộng menu (>)" : "Thu gọn menu (<)"}
            className="hidden lg:flex absolute -right-3.5 top-1/2 -translate-y-1/2 z-50 h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-md hover:border-blue-400 hover:text-indigo-600 hover:scale-110 active:scale-95 transition-all cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        )}

        {/* Header logo */}
        <div
          className={`flex items-center pt-5 pb-3 border-b border-slate-100/70 transition-all ${
            collapsed ? "justify-center px-2" : "px-4"
          }`}
        >
          <Logo collapsed={collapsed} />
        </div>

        {!collapsed && (
          <div className="mx-4 mt-5 rounded-xl border border-indigo-100 bg-indigo-50/70 p-3">
            <p className="flex items-center gap-2 text-xs font-bold text-indigo-800">
              <ShieldCheck className="h-4 w-4" /> Admin workspace
            </p>
            <p className="mt-1 pl-6 text-[10px] text-indigo-500">
              Quản trị Classroom Hub
            </p>
          </div>
        )}

        {/* Nav */}
        <nav
          className={`flex-1 overflow-y-auto pb-4 pt-3 ${collapsed ? "px-2" : "px-3"}`}
        >
          <ul className="space-y-1.5">
            {adminSidebarNav.map((item) => {
              const Icon = ICONS[item.icon];
              const active = activeId === item.id;

              if (collapsed) {
                return (
                  <li key={item.id} className="relative group">
                    <Link
                      href={item.href}
                      onClick={onClose}
                      className={`flex h-11 w-11 mx-auto items-center justify-center rounded-xl transition ${
                        active
                          ? "bg-indigo-50 text-indigo-600 font-semibold"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                      <span className="pointer-events-none absolute left-full ml-3 z-50 hidden rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-xl whitespace-nowrap group-hover:block">
                        {item.label}
                      </span>
                    </Link>
                  </li>
                );
              }

              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={onClose}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition ${
                      active
                        ? "border-l-[3px] border-blue-600 bg-indigo-50 text-indigo-600"
                        : "border-l-[3px] border-transparent text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 ${active ? "text-indigo-600" : "text-slate-500"}`}
                    />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {!collapsed && (
          <div className="mx-4 mb-5 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Classroom Hub
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Mỗi lớp học, một kết nối.
            </p>
          </div>
        )}
      </aside>
    </>
  );
}
