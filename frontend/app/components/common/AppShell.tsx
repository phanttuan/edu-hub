"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import TeacherTopbar from "@/app/teacher/components/TeacherTopbar";
import AdminTopbar from "@/app/admin/components/AdminTopbar";
import { fetchUserProfile } from "@/lib/api/user-api";
import { useSidebar } from "@/lib/context/sidebar-context";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import AppSidebar from "./AppSidebar";
import ReadOnlyBanner from "./ReadOnlyBanner";
import { PROFILE_HREF, type AppArea } from "./app-nav";
import { roleLabelOf, useShellProfile } from "./use-shell-profile";

/**
 * NC-C1 / NC-C6: MỘT khung giao diện cho cả ba khu vực (giáo viên, học viên, quản trị), cấu hình theo vai trò.
 *
 * Khung (thanh bên, thanh đầu, chuông thông báo) do `layout.tsx` của từng khu vực dựng một lần qua
 * `<RoleShellLayout area="…">` → chuyển trang trong khu vực KHÔNG dựng lại khung. Trang chỉ khai báo phần
 * thay đổi theo trang (mục menu đang chọn, ô tìm kiếm trên thanh đầu) bằng hook `useShellPage(...)`.
 *
 *   export default function GradingPage() {
 *     const [search, setSearch] = useState("");
 *     useShellPage({ activeId: "grading", searchPlaceholder: t("…"), searchValue: search, onSearchChange: setSearch });
 *     return <>…nội dung…</>;
 *   }
 *
 * Trang trong một khóa học (`/teacher|student/content/courses/<id>/…`) có khung riêng (CourseShell) → layout không vẽ khung ở đó.
 */

export interface ShellPageOptions {
  /** Id mục menu đang chọn (xem app-nav.ts); bỏ trống → tự dò theo đường dẫn */
  activeId?: string;
  /** Có → hiện ô tìm kiếm trên thanh đầu */
  onSearchChange?: (value: string) => void;
  searchValue?: string;
  searchPlaceholder?: string;
  /** Hồ sơ hiển thị ở thanh đầu khi trang vừa sửa hồ sơ (bình thường khung tự tải) */
  userProfile?: { id?: string; fullName: string; role?: string; avatarUrl?: string | null };
}

/** @deprecated giữ tên cũ cho mã đang import `AppShellProps` */
export interface AppShellProps extends ShellPageOptions {
  activeId: string;
  /** Không còn dùng — mục đang chọn tự dò theo đường dẫn khi activeId không khớp */
  activeHref?: string;
  children: React.ReactNode;
}

type PageState = Omit<ShellPageOptions, "onSearchChange"> & { hasSearch: boolean };

interface ShellRegistry {
  setPage: (state: PageState | null) => void;
  setSearchHandler: (handler: ((value: string) => void) | undefined) => void;
}

const ShellContext = createContext<ShellRegistry | null>(null);

/** Đường dẫn bên trong một khóa học — có khung riêng (CourseShell), layout khu vực không vẽ khung */
const COURSE_ROUTE = /^\/(teacher|student)\/content\/courses\/[^/]+(\/|$)/;

/** Trang có dùng khung của khu vực không (export để kiểm thử) */
export function usesAreaFrame(pathname: string | null): boolean {
  return !pathname || !COURSE_ROUTE.test(pathname);
}

// useLayoutEffect không chạy phía máy chủ; dùng useEffect ở đó để React không cảnh báo
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Khai báo cấu hình khung cho trang hiện tại (mục menu đang chọn, ô tìm kiếm). Gọi một lần ở đầu component trang,
 * trước mọi lệnh `return` sớm. Gỡ cấu hình khi trang rời đi. Ngoài `RoleShellLayout` → không làm gì.
 */
export function useShellPage(options: ShellPageOptions = {}): void {
  const registry = useContext(ShellContext);
  const { activeId, searchPlaceholder, searchValue, onSearchChange, userProfile } = options;
  const hasSearch = Boolean(onSearchChange);
  const profileKey = userProfile ? `${userProfile.id ?? ""}|${userProfile.fullName}|${userProfile.role ?? ""}|${userProfile.avatarUrl ?? ""}` : "";

  // Hàm xử lý tìm kiếm có thể là arrow function mới mỗi lần dựng → giữ trong ref, không làm khung dựng lại
  useIsoLayoutEffect(() => {
    registry?.setSearchHandler(onSearchChange);
  });

  useIsoLayoutEffect(() => {
    registry?.setPage({ activeId, searchPlaceholder, searchValue, hasSearch, userProfile });
    // userProfile so sánh theo nội dung (profileKey), không theo tham chiếu
  }, [registry, activeId, searchPlaceholder, searchValue, hasSearch, profileKey]);

  useIsoLayoutEffect(() => {
    if (!registry) return;
    return () => {
      registry.setPage(null);
      registry.setSearchHandler(undefined);
    };
  }, [registry]);
}

/** Hồ sơ quản trị viên cho khu quản trị: chặn tài khoản không phải ADMIN (proxy đã chặn, đây là lớp thứ hai) */
function useAdminGate(enabled: boolean) {
  const router = useRouter();
  const query = useQuery({ queryKey: queryKeys.me, queryFn: fetchUserProfile, enabled, staleTime: 60_000 });
  const isAdmin = query.data?.role === "ADMIN";
  useEffect(() => {
    if (enabled && query.data && !isAdmin) router.replace("/forbidden");
  }, [enabled, isAdmin, query.data, router]);
  return { profile: isAdmin ? query.data : undefined, error: query.isError && !query.data, retry: () => void query.refetch() };
}

function AreaFrame({ area, page, onSearch, children }: { area: AppArea; page: PageState | null; onSearch: (v: string) => void; children: React.ReactNode }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const loaded = useShellProfile();
  const { collapsed, toggleCollapse } = useSidebar();
  // Ngăn kéo menu trên điện thoại gắn với đường dẫn lúc mở → chuyển trang là tự đóng (khung không còn dựng lại mỗi trang)
  const [openAt, setOpenAt] = useState<string | null>(null);
  const sidebarOpen = openAt !== null && openAt === pathname;
  const closeSidebar = useCallback(() => setOpenAt(null), []);
  const openSidebar = useCallback(() => setOpenAt(pathname), [pathname]);
  const admin = useAdminGate(area === "admin");

  const activeId = page?.activeId || undefined;
  const searchEnabled = Boolean(page?.hasSearch) && activeId !== "profile";
  const override = page?.userProfile;
  const profile = useMemo(
    () =>
      override?.fullName
        ? {
            id: override.id || loaded?.id || "",
            fullName: override.fullName,
            role: roleLabelOf(override.role) || loaded?.role || "",
            avatarUrl: override.avatarUrl || loaded?.avatarUrl || "",
          }
        : loaded,
    [override, loaded],
  );

  if (area === "admin") {
    if (!admin.profile) {
      return (
        <div className="p-8" role="status">
          {admin.error ? t("admin.shellAuthError") : t("admin.shellAuthenticating")}
          {admin.error && (
            <button type="button" className="ml-3 font-semibold text-brand hover:underline" onClick={admin.retry}>
              {t("common.retry")}
            </button>
          )}
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,_#eef2ff_0%,_#f8fafc_45%,_#f8fafc_100%)] text-slate-900">
        <AppSidebar
          area="admin"
          mobileOpen={sidebarOpen}
          onClose={closeSidebar}
          activeId={activeId}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
          footer={
            <div className="mx-4 mb-5 rounded-xl border border-slate-100 bg-slate-50 p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("common.appName")}</p>
              <p className="mt-1 text-xs text-slate-600">{t("nav.systemAdmin")}</p>
            </div>
          }
        />
        <div className={`flex min-h-screen flex-col transition-all duration-300 ${collapsed ? "lg:pl-[72px]" : "lg:pl-[248px]"}`}>
          <AdminTopbar
            profile={admin.profile}
            searchQuery={page?.searchValue ?? ""}
            onSearchChange={searchEnabled ? onSearch : undefined}
            onMenu={openSidebar}
            placeholder={page?.searchPlaceholder}
          />
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
        </div>
      </div>
    );
  }

  const profileHref = PROFILE_HREF[area] ?? "/";
  return (
    <div className="min-h-screen bg-app text-slate-900">
      <AppSidebar
        area={area}
        mobileOpen={sidebarOpen}
        onClose={closeSidebar}
        activeId={activeId}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
      />
      <div className={`flex min-h-screen flex-col transition-all duration-300 ease-in-out ${collapsed ? "lg:pl-[72px]" : "lg:pl-[248px]"}`}>
        <TeacherTopbar
          profile={profile}
          audience={area}
          searchQuery={page?.searchValue ?? ""}
          onSearchChange={searchEnabled ? onSearch : undefined}
          onMenu={openSidebar}
          placeholder={page?.searchPlaceholder}
          menuItems={[
            { label: t("nav.profile"), href: profileHref },
            { label: t("nav.logout"), href: "/login", isLogout: true },
          ]}
        />
        {loaded?.roleCode === "ADMIN" && (
          <ReadOnlyBanner areaLabel={area === "teacher" ? t("readOnly.teacherArea") : t("readOnly.studentArea")} />
        )}
        <main className={`mx-auto w-full flex-1 px-4 py-5 transition-[max-width] duration-300 ease-in-out sm:px-6 ${collapsed ? "max-w-[1520px]" : "max-w-[1280px]"}`}>
          {children}
        </main>
      </div>
    </div>
  );
}

/**
 * Khung của một khu vực, đặt trong `app/<khu vực>/layout.tsx`. Giữ nguyên qua các lần chuyển trang;
 * trang khai báo cấu hình bằng `useShellPage`.
 */
export function RoleShellLayout({ area, children }: { area: AppArea; children: React.ReactNode }) {
  const pathname = usePathname();
  const [page, setPage] = useState<PageState | null>(null);
  const searchHandler = useRef<((value: string) => void) | undefined>(undefined);
  const registry = useMemo<ShellRegistry>(
    () => ({
      setPage,
      setSearchHandler: (handler) => {
        searchHandler.current = handler;
      },
    }),
    [],
  );
  const onSearch = useCallback((value: string) => searchHandler.current?.(value), []);

  return (
    <ShellContext.Provider value={registry}>
      {usesAreaFrame(pathname) ? (
        <AreaFrame area={area} page={page} onSearch={onSearch}>
          {children}
        </AreaFrame>
      ) : (
        children
      )}
    </ShellContext.Provider>
  );
}

/**
 * @deprecated Lớp bọc cũ `<AppShell area activeId …>` — giữ cho mã chưa chuyển.
 * Bên trong `RoleShellLayout` (mọi trang /teacher, /student, /admin): chỉ khai báo cấu hình như `useShellPage`,
 * KHÔNG vẽ khung lần hai. Ngoài layout (hiếm): tự dựng khung đầy đủ như trước.
 */
export default function AppShell({ area, children, activeHref: _activeHref, ...options }: AppShellProps & { area: AppArea }) {
  void _activeHref;
  const registry = useContext(ShellContext);
  useShellPage(options);
  if (registry) return <>{children}</>;
  return (
    <RoleShellLayout area={area}>
      <StandaloneConfig options={options} />
      {children}
    </RoleShellLayout>
  );
}

/** Đưa cấu hình của AppShell dùng ngoài layout vào khung vừa tự dựng */
function StandaloneConfig({ options }: { options: ShellPageOptions }) {
  useShellPage(options);
  return null;
}
