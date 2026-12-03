import "./admin.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { SidebarProvider } from "@/lib/context/sidebar-context";
import { RoleShellLayout } from "@/app/components/common/AppShell";
import vi from "@/lib/i18n/vi.json";

export const metadata: Metadata = {
  title: `${vi.common.appName} | ${vi.admin.metaTitle}`,
  description: vi.admin.metaDesc,
};

/**
 * NC-C1: khung khu quản trị dựng một lần ở layout (kèm bước kiểm tra vai trò ADMIN phía giao diện) → chuyển trang
 * không dựng lại khung, không tải lại hồ sơ. Trang khai báo mục menu / ô tìm kiếm bằng `useShellPage`.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const defaultCollapsed = cookieStore.get("sidebar_collapsed")?.value === "true";

  return (
    <SidebarProvider defaultCollapsed={defaultCollapsed}>
      <RoleShellLayout area="admin">{children}</RoleShellLayout>
    </SidebarProvider>
  );
}
