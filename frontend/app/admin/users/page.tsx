"use client";

import { useState } from "react";
import { ArrowUpRight, LoaderCircle, SearchX, UserPlus } from "lucide-react";
import Image from "next/image";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import AdminDrawer from "../components/AdminDrawer";
import AdminSelect from "../components/AdminSelect";
import { AdminPageHeader, RoleBadge, StatusBadge, roleLabels, userStatusLabels, adminButtonClass } from "../components/admin-shared";
import { useDebouncedValue, usePageForFilters } from "../components/use-debounced-value";
import UserDetailPanel from "./_components/UserDetailPanel";
import { InviteForm } from "./_components/user-forms";
import { fetchAdminUsers } from "@/lib/api/admin-api";
import { Pagination } from "@/components/ui/Pagination";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

/** Tìm kiếm chạy ở máy chủ (xếp hạng trigram theo tên / email) — chỉ gọi khi người dùng ngừng gõ */
const SEARCH_DEBOUNCE_MS = 300;

export default function Page() {
  const { t } = useI18n();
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
      <AdminPageHeader kind="users" total={result?.meta.total} />
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={() => {
            setMutationError("");
            setInviteOpen(true);
          }}
          className="flex min-h-11 items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <UserPlus className="h-4 w-4" />
          {t("admin.users.inviteBtn")}
        </button>
      </div>
      <div className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-sm shadow-slate-200/30">
        <AdminSelect
          label={t("admin.common.roleLabel")}
          value={role}
          onChange={setRole}
          options={[
            { value: "", label: t("admin.common.allRoles") },
            ...(["ADMIN", "TEACHER", "STUDENT"] as const).map((value) => ({ value, label: roleLabels[value] })),
          ]}
        />
        <AdminSelect
          label={t("admin.common.statusLabel")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "", label: t("admin.common.allStatuses") },
            ...(["ACTIVE", "LOCKED"] as const).map((value) => ({ value, label: userStatusLabels[value] })),
          ]}
        />
        <AdminSelect
          label={t("admin.common.rowsLabel")}
          value={String(limit)}
          onChange={(value) => setLimit(Number(value))}
          options={[10, 20, 50].map((n) => ({ value: String(n), label: t("admin.common.rowsPerPage", { count: n }) }))}
        />
      </div>
      <div role="alert" className="mb-3 text-danger-hover">
        {mutationError}
      </div>
      <section
        className="admin-table-card min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/30"
        aria-label={t("admin.users.listTitle")}
        aria-busy={list.isFetching}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-brand" />
            <h2 className="text-sm font-bold text-slate-800">{t("admin.users.listTitle")}</h2>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
            {result && !list.isFetching
              ? t("admin.common.shownCount", { count: result.items.length })
              : t("admin.common.updating")}
          </span>
        </div>
        {list.isPending ? (
          <div role="status" className="flex min-h-60 flex-col items-center justify-center gap-3 text-sm text-slate-500">
            <LoaderCircle className="h-7 w-7 animate-spin text-brand" />
            {t("admin.common.loadingData")}
          </div>
        ) : list.isError && !result ? (
          <div role="alert" className="space-y-3 p-6 text-sm text-danger-hover">
            <p>{list.error instanceof Error ? list.error.message : t("admin.common.loadListFailed")}</p>
            <button type="button" className={adminButtonClass} onClick={() => void list.refetch()}>
              {t("common.retry")}
            </button>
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
                <div className={`overflow-x-auto transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}>
                  <table className="admin-table w-full text-left text-sm">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="p-3">{t("admin.users.userCol")}</th>
                        <th className="p-3">{t("admin.common.roleLabel")}</th>
                        <th className="p-3">{t("admin.common.statusLabel")}</th>
                        <th className="p-3 text-right">{t("admin.common.actionsCol")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((item) => (
                        <tr key={item.id} className="border-b border-slate-100 transition-colors hover:bg-brand-soft/40">
                          <td className="p-3">
                            <div className="flex items-center gap-3">
                              <Image
                                src={item.avatarUrl || "/images/teacher.webp"}
                                alt=""
                                width={36}
                                height={36}
                                className="rounded-full"
                              />
                              <div>
                                <span className="font-semibold">{item.fullName}</span>
                                <p className="text-slate-500">{item.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="p-3">
                            <RoleBadge role={item.role} />
                          </td>
                          <td className="p-3">
                            <StatusBadge status={item.status} />
                          </td>
                          <td className="p-3">
                            <button
                              type="button"
                              className="ml-auto flex items-center gap-1.5 rounded-lg bg-brand-soft px-3 py-2 text-xs font-semibold text-brand transition hover:bg-brand/15 focus-visible:outline-2 focus-visible:outline-brand"
                              aria-label={t("admin.common.viewDetailAria", { name: item.fullName })}
                              onClick={() => {
                                setMutationError("");
                                if (selectedId === item.id) reload();
                                else setSelectedId(item.id);
                              }}
                            >
                              {t("admin.common.detailBtn")} <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="bg-slate-50/70 px-5 py-4 text-xs text-slate-500">
                <Pagination meta={result.meta} onPageChange={setPage} disabled={list.isFetching} />
              </div>
            </>
          )
        )}
      </section>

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
