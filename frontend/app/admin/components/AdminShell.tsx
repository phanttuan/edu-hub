"use client";

import AppShell, { type ShellPageOptions } from "@/app/components/common/AppShell";

/**
 * @deprecated NC-C1 / NC-C6: khung khu quản trị nằm ở `app/admin/layout.tsx` (RoleShellLayout area="admin",
 * gồm cả bước kiểm tra vai trò quản trị). Trang mới dùng `useShellPage({...})`; lớp bọc này chỉ khai báo cấu hình,
 * không vẽ khung lần hai.
 */
export default function AdminShell(props: ShellPageOptions & { activeId: string; children: React.ReactNode }) {
  return <AppShell area="admin" {...props} />;
}

