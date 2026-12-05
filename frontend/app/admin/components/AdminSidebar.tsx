"use client";

import AppSidebar from "@/app/components/common/AppSidebar";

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
    />
  );
}
