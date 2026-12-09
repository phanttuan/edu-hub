"use client";

import { useState } from "react";
import { ArrowUpRight, LoaderCircle, SearchX, UserPlus } from "lucide-react";
import Image from "next/image";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import AdminDrawer from "../components/AdminDrawer";
import AdminSelect from "../components/AdminSelect";
import { AdminListCard, AdminPageHeader, RoleBadge, StatusBadge, roleLabels, userStatusLabels } from "../components/admin-shared";
import { useDebouncedValue, usePageForFilters } from "../components/use-debounced-value";
import UserDetailPanel from "./_components/UserDetailPanel";
import { InviteForm } from "./_components/user-forms";
import { fetchAdminUsers } from "@/lib/api/admin-api";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

/** Tìm kiếm chạy ở máy chủ (xếp hạng trigram theo tên / email) — chỉ gọi khi người dùng ngừng gõ */
const SEARCH_DEBOUNCE_MS = 300;

export default function Page() {
  const { t, intlLocale } = useI18n();
  usePageTitle(t("admin.users.pageTitle"));
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const [limit, setLimit] = useState(20);
  const debouncedSearch = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  const [page, setPage] = usePageForFilters(JSON.stringify([debouncedSearch, status, role, limit]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState("");
  const [saving, setSaving] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "users",
    searchPlaceholder: t("admin.users.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  // NC-C4: đổi bộ lọc / gõ tiếp → TanStack Query hủy yêu cầu cũ (signal), giữ trang cũ trong lúc tải trang mới.
  // Không lọc thêm ở trình duyệt: thứ tự kết quả là thứ hạng của máy chủ.
  const params = { search: debouncedSearch, status, role, page, limit };
  const list = useQuery({
    queryKey: queryKeys.admin.users(params),
    queryFn: ({ signal }) => fetchAdminUsers(params, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const result = list.data;
  // Trang hiện tại trống sau khi dữ liệu đổi (vd. vừa khóa người cuối trang) → lùi về trang cuối còn dữ liệu
  if (result && !list.isPlaceholderData && !result.items.length && page > 1 && result.meta.totalPages > 0) {
    setPage(result.meta.totalPages);
  }

  /** Dữ liệu người dùng vừa đổi → tải lại danh sách, ngăn kéo chi tiết và nhật ký kiểm toán */
  const reload = () => void queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
  const onSuccess = (message: string) => {
    setMutationError("");
    toast.success(message);
  };

  return (
    <>
      <AdminPageHeader
        kind="users"
        actions={
          <Button
            icon={UserPlus}
            className="font-bold"
            onClick={() => {
              setMutationError("");
              setInviteOpen(true);
            }}
          >
            {t("admin.users.inviteBtn")}
          </Button>
        }
      />
      <div role="alert" className="mt-4 text-danger-hover empty:mt-0">
        {mutationError}
      </div>
      <AdminListCard
        title={t("admin.users.listTitle")}
        totalText={
          result ? t("admin.header.usersCount", { count: result.meta.total.toLocaleString(intlLocale) }) : undefined
        }
        busy={list.isFetching}
        toolbar={
          <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-center">
            <AdminSelect
              variant="toolbar"
              label={t("admin.common.roleLabel")}
              value={role}
              onChange={setRole}
              options={[
                { value: "", label: t("admin.common.allRoles") },
                ...(["ADMIN", "TEACHER", "STUDENT"] as const).map((value) => ({ value, label: roleLabels[value] })),
              ]}
            />
            <AdminSelect
              variant="toolbar"
              label={t("admin.common.statusLabel")}
              value={status}
              onChange={setStatus}
              options={[
                { value: "", label: t("admin.common.allStatuses") },
                ...(["ACTIVE", "LOCKED"] as const).map((value) => ({ value, label: userStatusLabels[value] })),
              ]}
            />
            <AdminSelect
              variant="toolbar"
              label={t("admin.common.rowsLabel")}
              value={String(limit)}
              onChange={(value) => setLimit(Number(value))}
              options={[10, 20, 50].map((n) => ({ value: String(n), label: t("admin.common.rowsPerPage", { count: n }) }))}
            />
          </div>
        }
      >
        {list.isPending ? (
          <div role="status" className="flex min-h-60 flex-col items-center justify-center gap-3 text-sm text-slate-500">
            <LoaderCircle className="h-7 w-7 animate-spin text-brand" />
            {t("admin.common.loadingData")}
          </div>
        ) : list.isError && !result ? (
          <div role="alert" className="space-y-3 p-6 text-sm text-danger-hover">
            <p>{list.error instanceof Error ? list.error.message : t("admin.common.loadListFailed")}</p>
            <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : (
          result && (
            <>
              {!result.items.length ? (
                <div className="flex min-h-60 flex-col items-center justify-center gap-3 px-5 text-center">
                  <SearchX className="h-9 w-9 text-slate-300" />
                  <p className="font-semibold text-slate-700">{t("admin.common.noResultsTitle")}</p>
                  <p className="text-sm text-slate-500">{t("admin.common.noResultsHint")}</p>
                </div>
              ) : (
                <div className={`relative overflow-x-auto transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}>
                  <table className="admin-table w-full text-left text-sm">
                    <thead>
                      <tr>
                        <th scope="col">{t("admin.users.userCol")}</th>
                        <th scope="col" className="hidden text-center sm:table-cell">{t("admin.common.roleLabel")}</th>
                        <th scope="col" className="hidden text-center sm:table-cell">{t("admin.common.statusLabel")}</th>
                        <th scope="col" className="w-px text-center">{t("admin.common.actionsCol")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((item) => (
                        <tr key={item.id} className="transition-colors hover:bg-slate-50/70">
                          <td className="max-w-0 sm:max-w-none">
                            <div className="flex min-w-0 items-center gap-3">
                              <Image
                                src={item.avatarUrl || "/images/teacher.webp"}
                                alt=""
                                width={36}
                                height={36}
                                className="h-9 w-9 shrink-0 rounded-full object-cover"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-slate-800">{item.fullName}</p>
                                <p className="truncate text-[13px] text-slate-500">{item.email}</p>
                                {/* Màn hẹp: cột vai trò / trạng thái ẩn → hiện ngay dưới email */}
                                <div className="mt-1.5 flex flex-wrap gap-1.5 sm:hidden">
                                  <RoleBadge role={item.role} />
                                  <StatusBadge status={item.status} />
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="hidden text-center sm:table-cell">
                            <RoleBadge role={item.role} />
                          </td>
                          <td className="hidden text-center sm:table-cell">
                            <StatusBadge status={item.status} />
                          </td>
                          <td className="w-px whitespace-nowrap text-center">
                            <Button
                              variant="secondary"
                              size="sm"
                              trailing={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
                              aria-label={t("admin.common.viewDetailAria", { name: item.fullName })}
                              onClick={() => {
                                setMutationError("");
                                if (selectedId === item.id) reload();
                                else setSelectedId(item.id);
                              }}
                            >
                              {t("admin.common.detailBtn")}
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {result.items.length > 0 && (
                <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
                  <Pagination meta={result.meta} onPageChange={setPage} disabled={list.isFetching} />
                </div>
              )}
            </>
          )
        )}
      </AdminListCard>

      {selectedId && (
        <AdminDrawer title={t("admin.users.detailDrawerTitle")} busy={saving} onClose={() => setSelectedId(null)}>
          <UserDetailPanel
            userId={selectedId}
            mutationError={mutationError}
            onReload={reload}
            onSuccess={onSuccess}
            onError={setMutationError}
            onPendingChange={setSaving}
          />
        </AdminDrawer>
      )}

      {inviteOpen && (
        <AdminDrawer title={t("admin.users.inviteDrawerTitle")} busy={saving} onClose={() => setInviteOpen(false)}>
          <InviteForm
            onPendingChange={setSaving}
            onDone={(message) => {
              setInviteOpen(false);
              onSuccess(message);
              reload();
            }}
          />
        </AdminDrawer>
      )}
    </>
  );
}
