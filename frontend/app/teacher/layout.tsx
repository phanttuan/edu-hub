import type { Metadata } from "next";
import { cookies } from "next/headers";
import { SidebarProvider } from "@/lib/context/sidebar-context";
import { RoleShellLayout } from "@/app/components/common/AppShell";
import vi from "@/lib/i18n/vi.json";

export const metadata: Metadata = {
  title: `${vi.common.appName} | ${vi.dashboard.teacherMetaTitle}`,
  description: vi.dashboard.teacherMetaDesc,
};

/**
 * NC-C1: khung khu giáo viên (thanh bên, thanh đầu, chuông thông báo) dựng một lần ở layout → chuyển trang
 * không dựng lại khung. Trang khai báo mục menu / ô tìm kiếm bằng `useShellPage`.
 */
export default async function TeacherLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const defaultCollapsed = cookieStore.get("sidebar_collapsed")?.value === "true";

  // Nền nằm ở layout (giữ nguyên khi chuyển trang) → không lộ nền trắng của body trong lúc đổi trang
  return (
    <SidebarProvider defaultCollapsed={defaultCollapsed}>
      <div className="min-h-screen bg-app">
        <RoleShellLayout area="teacher">{children}</RoleShellLayout>
      </div>
    </SidebarProvider>
  );
}
