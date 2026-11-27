"use client";

import AppSidebar from "@/app/components/common/AppSidebar";

/** Thanh bên khu quản trị — dùng chung AppSidebar với khu giáo viên / học viên (CS-57), cùng màu thương hiệu (CS-52) */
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
  return (
    <AppSidebar
      area="admin"
      mobileOpen={mobileOpen}
      onClose={onClose}
      activeId={activeId}
      collapsed={collapsed}
      onToggleCollapse={onToggleCollapse}
      footer={
        <div className="mx-4 mb-5 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">EduHub</p>
          <p className="mt-1 text-xs text-slate-600">Quản trị hệ thống</p>
        </div>
      }
    />
  );
}
