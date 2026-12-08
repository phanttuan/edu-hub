import "./admin.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { SidebarProvider } from "@/lib/context/sidebar-context";
import { RoleShellLayout } from "@/app/components/common/AppShell";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { NOINDEX } from "@/lib/seo";

/**
 * Tiêu đề dự phòng của khu vực (vd. "Giáo viên | EduHub" — layout gốc tự gắn " | EduHub", không ghép thêm ở đây);
 * từng trang đặt tiêu đề riêng bằng `usePageTitle`. Khu vực cần đăng nhập → không đưa lên Google.
 */
export async function generateMetadata(): Promise<Metadata> {
  const dict = dictionaryOf(await getRequestLocale());
  return { title: dict.admin.metaTitle, description: dict.admin.metaDesc, robots: NOINDEX };
}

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
