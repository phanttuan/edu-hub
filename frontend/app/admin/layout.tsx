import "./admin.css";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { SidebarProvider } from "@/lib/context/sidebar-context";
import vi from "@/lib/i18n/vi.json";

export const metadata: Metadata = {
  title: `${vi.common.appName} | ${vi.admin.metaTitle}`,
  description: vi.admin.metaDesc,
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const defaultCollapsed = cookieStore.get("sidebar_collapsed")?.value === "true";

  return <SidebarProvider defaultCollapsed={defaultCollapsed}>{children}</SidebarProvider>;
}

