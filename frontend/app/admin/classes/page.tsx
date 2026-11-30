"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Eye, LoaderCircle, SearchX, Users } from "lucide-react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import AdminDrawer from "../components/AdminDrawer";
import AdminSelect from "../components/AdminSelect";
import {
  AdminPageHeader,
  ClassStatusBadge,
  courseStatusLabels,
  adminInputClass,
  adminButtonClass,
} from "../components/admin-shared";
import { useDebouncedValue, usePageForFilters } from "../components/use-debounced-value";
import { fetchAdminCourses, fetchAdminCourse, changeAdminCourseStatus } from "@/lib/api/admin-api";
import type { BackendCourseStatus, CourseDto } from "@/lib/types/course";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Pagination } from "@/components/ui/Pagination";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

const SEARCH_DEBOUNCE_MS = 300;

export default function Page() {
  const { t, intlLocale } = useI18n();
  usePageTitle(t("admin.classes.pageTitle"));
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [limit, setLimit] = useState(20);
  const debouncedSearch = useDebouncedValue(search.trim(), SEARCH_DEBOUNCE_MS);
  const [page, setPage] = usePageForFilters(JSON.stringify([debouncedSearch, status, limit]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState("");
  const [saving, setSaving] = useState(false);

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "classes",
    searchPlaceholder: t("admin.classes.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  // NC-C4: danh sách + chi tiết qua TanStack Query; yêu cầu cũ bị hủy khi người dùng gõ tiếp / đổi bộ lọc
  const params = { search: debouncedSearch, status, page, limit };
  const list = useQuery({
    queryKey: queryKeys.admin.classes(params),
    queryFn: ({ signal }) => fetchAdminCourses(params, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const result = list.data;
  if (result && !list.isPlaceholderData && !result.items.length && page > 1 && result.meta.totalPages > 0) {
    setPage(result.meta.totalPages);
  }
  const detailQuery = useQuery({
    queryKey: queryKeys.admin.course(selectedId ?? ""),
    queryFn: ({ signal }) => fetchAdminCourse(selectedId!, { signal }),
    enabled: !!selectedId,
    staleTime: 0,
  });
  const detail = detailQuery.data?.id === selectedId ? detailQuery.data : null;

  const reload = () => void queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });

  return (
    <>
      <AdminPageHeader kind="classes" total={result?.meta.total} />
      <div className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-sm shadow-slate-200/30">
        <AdminSelect
          label={t("admin.common.statusLabel")}
          value={status}
          onChange={setStatus}
          options={[
            { value: "", label: t("admin.common.allStatuses") },
            ...(["ACTIVE", "CLOSED", "ARCHIVED"] as const).map((value) => ({ value, label: courseStatusLabels[value] })),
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
        aria-label={t("admin.classes.listTitle")}
        aria-busy={list.isFetching}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-brand" />
            <h2 className="text-sm font-bold text-slate-800">{t("admin.classes.listTitle")}</h2>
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
                        <th className="p-3">{t("admin.classes.courseCol")}</th>
                        <th className="p-3">{t("admin.classes.teacherStudentsCol")}</th>
                        <th className="p-3">{t("admin.common.statusLabel")}</th>
                        <th className="p-3 text-right">{t("admin.common.actionsCol")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((item) => (
                        <tr key={item.id} className="border-b border-slate-100 transition-colors hover:bg-brand-soft/40">
                          <td className="p-3">
                            <span className="font-semibold">{item.name}</span>
                            <p className="text-slate-500">{item.courseCode}</p>
                          </td>
                          <td className="p-3">
                            {item.owner?.fullName}
                            <p className="text-slate-500">
                              {t("admin.classes.studentCount", { count: item._count?.enrollments ?? 0 })}
                            </p>
                          </td>
                          <td className="p-3">
                            <ClassStatusBadge status={item.status} />
                          </td>
                          <td className="p-3">
                            <button
                              type="button"
                              className="ml-auto flex items-center gap-1.5 rounded-lg bg-brand-soft px-3 py-2 text-xs font-semibold text-brand transition hover:bg-brand/15 focus-visible:outline-2 focus-visible:outline-brand"
                              aria-label={t("admin.common.viewDetailAria", { name: item.name })}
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
        <AdminDrawer title={t("admin.classes.detailDrawerTitle")} busy={saving} onClose={() => setSelectedId(null)}>
          {mutationError && (
            <div role="alert" className="rounded-xl bg-danger-soft p-3 text-sm text-danger-hover">
              {mutationError}
            </div>
          )}
          {detailQuery.isError ? (
            <div role="alert" className="space-y-2">
              <p>
                {detailQuery.error instanceof Error ? detailQuery.error.message : t("admin.common.loadDetailFailed")}
              </p>
              <button type="button" className={adminButtonClass} onClick={() => void detailQuery.refetch()}>
                {t("common.retry")}
              </button>
            </div>
          ) : detail ? (
            <>
              <div className="rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft via-white to-white p-5">
                <span className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-brand text-white shadow-lg shadow-brand/20">
                  <BookOpen className="h-7 w-7" />
                </span>
                <p className="mb-1 font-mono text-xs font-semibold tracking-wider text-brand">{detail.courseCode}</p>
                <h3 className="break-words text-xl font-bold tracking-tight">{detail.name}</h3>
              </div>
              <p className="whitespace-pre-wrap break-words">{detail.description || t("admin.classes.noDescription")}</p>
              <div className="grid gap-3 rounded-xl border border-slate-200 p-4 text-sm">
                <div>
                  <p className="mb-1 text-xs text-slate-500">{t("admin.classes.ownerLabel")}</p>
                  <p className="font-semibold">{detail.owner?.fullName}</p>
                  <p className="break-words text-xs text-slate-500">{detail.owner?.email}</p>
                </div>
                <div className="flex items-center gap-2 border-t border-slate-100 pt-3">
                  <Users className="h-4 w-4 text-brand" />
                  <strong>{detail._count?.enrollments ?? 0}</strong> {t("admin.classes.enrolledCount")}
                </div>
              </div>
              <ClassStatusBadge status={detail.status} />
              <p className="text-sm text-slate-500">
                {t("admin.common.createdAt", { date: new Date(detail.createdAt).toLocaleString(intlLocale) })}
              </p>
              <p className="text-sm text-slate-500">
                {t("admin.common.updatedAt", { date: new Date(detail.updatedAt).toLocaleString(intlLocale) })}
              </p>
              <Link
                href={`/teacher/content/courses/${detail.id}`}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-brand/30 bg-brand-soft px-4 py-2.5 text-sm font-semibold text-brand transition hover:border-brand/40 hover:bg-brand/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <Eye className="h-4 w-4" aria-hidden />
                {t("admin.classes.viewCourseReadOnly")}
                <ArrowUpRight className="h-4 w-4" aria-hidden />
              </Link>
              <StatusForm
                key={`${detail.id}:${detail.status}`}
                detail={detail}
                onReload={reload}
                onSuccess={(message) => {
                  setMutationError("");
                  toast.success(message);
                }}
                onError={setMutationError}
                onPendingChange={setSaving}
              />
            </>
          ) : (
            <p role="status">{t("admin.common.loadingDetail")}</p>
          )}
        </AdminDrawer>
      )}
    </>
  );
}

function StatusForm({
  detail,
  onReload,
  onSuccess,
  onError,
  onPendingChange,
}: {
  detail: CourseDto;
  onReload: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const [status, setStatus] = useState<CourseDto["status"]>(
    detail.status === "ACTIVE" ? "CLOSED" : "ACTIVE",
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const allowedStatuses = (["ACTIVE", "CLOSED", "ARCHIVED"] as BackendCourseStatus[]).filter(
    (value) => value !== detail.status && (detail.status !== "ARCHIVED" || value === "ACTIVE"),
  );

  return (
    <form
      className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason.trim()) {
          setError(t("admin.common.reasonMissingErr"));
          return;
        }
        setPending(true);
        onPendingChange(true);
        setError("");
        try {
          if (
            !(await confirm({
              title: t("admin.common.confirmStatusTitle"),
              message: (
                <>
                  <strong>{detail.name}</strong> → {courseStatusLabels[status]}.
                  <br />
                  {t("admin.common.reasonPrefix", { reason: reason.trim() })}
                </>
              ),
              confirmText: t("common.confirm"),
              tone: "warning",
            }))
          )
            return;
          await changeAdminCourseStatus(detail.id, status, reason.trim());
          onSuccess(t("admin.common.statusUpdated"));
          onReload();
        } catch (e) {
          onError(e instanceof Error ? e.message : t("admin.common.updateFailed"));
          onReload();
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <div>
        <p className="mb-1 text-sm font-bold text-slate-900">
          {t("admin.common.manageStatusTitle")}
        </p>
        <p className="mb-4 text-xs leading-relaxed text-slate-500">
          {t("admin.common.manageStatusHint")}
        </p>
        <AdminSelect
          label={t("admin.common.newStatusLabel")}
          value={status}
          disabled={pending}
          onChange={(value) => setStatus(value as CourseDto["status"])}
          options={allowedStatuses.map((value) => ({ value, label: courseStatusLabels[value] }))}
        />
      </div>
      <label className="block text-sm" htmlFor="admin-reason">
        {t("admin.common.reasonRequiredLabel")}
      </label>
      <textarea
        id="admin-reason"
        className={`${adminInputClass} min-h-28 w-full resize-y`}
        placeholder={t("admin.common.reasonPlaceholder")}
        value={reason}
        maxLength={1000}
        required
        disabled={pending}
        aria-describedby={error ? "status-error" : undefined}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && (
        <p id="status-error" role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-md shadow-brand/20 transition hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
        disabled={pending}
        type="submit"
      >
        {pending ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            {t("common.processing")}
          </>
        ) : (
          t("admin.common.confirmChangeBtn")
        )}
      </button>
    </form>
  );
}
