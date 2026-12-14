"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Eye, LoaderCircle, RotateCcw, Search, SearchX, Users, X } from "lucide-react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import AdminDrawer from "../components/AdminDrawer";
import AdminSelect from "../components/AdminSelect";
import {
  AdminDetailList,
  AdminListCard,
  AdminPageHeader,
  ClassStatusBadge,
  adminDateTime,
  adminFieldLabelClass,
  adminInputClass,
  courseStatusLabels,
} from "../components/admin-shared";
import { useDebouncedValue, usePageForFilters } from "../components/use-debounced-value";
import { fetchAdminCourses, fetchAdminCourse, changeAdminCourseStatus } from "@/lib/api/admin-api";
import type { BackendCourseStatus, CourseDto } from "@/lib/types/course";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";
import { htmlToPlainText } from "@/lib/rich-html";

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

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — ô tìm kiếm nằm trực tiếp trong thanh công cụ danh sách
  useShellPage({
    activeId: "classes",
  });

  const hasFilters = Boolean(search.trim() || status);
  const resetFilters = () => {
    setSearch("");
    setStatus("");
  };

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
      <AdminPageHeader kind="classes" />
      <div role="alert" className="mt-4 text-danger-hover empty:mt-0">
        {mutationError}
      </div>
      <AdminListCard
        title={t("admin.classes.listTitle")}
        totalText={
          result ? t("admin.header.classesCount", { count: result.meta.total.toLocaleString(intlLocale) }) : undefined
        }
        busy={list.isFetching}
        toolbar={
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative min-w-[240px] flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("admin.classes.searchPlaceholder")}
                aria-label={t("admin.classes.searchPlaceholder")}
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-9 text-[13px] text-slate-800 placeholder:text-slate-400 outline-none transition hover:border-slate-400 focus:border-brand focus:ring-2 focus:ring-brand/20 [&::-webkit-search-cancel-button]:hidden"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label={t("admin.common.clearSearch")}
                  className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap sm:items-center lg:shrink-0">
              <AdminSelect
                variant="toolbar"
                label={t("admin.common.statusLabel")}
                value={status}
                onChange={setStatus}
                options={[
                  { value: "", label: t("admin.common.allStatuses") },
                  ...(["ACTIVE", "CLOSED", "ARCHIVED"] as const).map((value) => ({ value, label: courseStatusLabels[value] })),
                ]}
              />
              <AdminSelect
                variant="toolbar"
                label={t("admin.common.rowsLabel")}
                value={String(limit)}
                onChange={(value) => setLimit(Number(value))}
                options={[10, 20, 50].map((n) => ({ value: String(n), label: t("admin.common.rowsPerPage", { count: n }) }))}
              />
              {hasFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold text-slate-600 transition hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  {t("admin.common.clearFilters")}
                </button>
              )}
            </div>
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
                  {hasFilters && (
                    <Button variant="secondary" size="sm" icon={RotateCcw} onClick={resetFilters}>
                      {t("admin.common.clearFilters")}
                    </Button>
                  )}
                </div>
              ) : (
                <div className={`relative overflow-x-auto transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}>
                  <table className="admin-table w-full text-left text-sm">
                    <thead>
                      <tr>
                        <th scope="col">{t("admin.classes.courseCol")}</th>
                        <th scope="col" className="hidden text-center sm:table-cell">{t("admin.classes.teacherStudentsCol")}</th>
                        <th scope="col" className="hidden text-center sm:table-cell">{t("admin.common.statusLabel")}</th>
                        <th scope="col" className="w-px text-center">{t("admin.common.actionsCol")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((item) => (
                        <tr key={item.id} className="transition-colors hover:bg-slate-50/70">
                          <td className="max-w-0 sm:max-w-none">
                            <p className="truncate font-semibold text-slate-800 sm:whitespace-normal">{item.name}</p>
                            <p className="text-[13px] text-slate-500">{item.courseCode}</p>
                            {/* Màn hẹp: cột giáo viên / trạng thái ẩn → hiện ngay dưới mã khóa học */}
                            <div className="mt-1.5 space-y-1.5 sm:hidden">
                              <p className="truncate text-[13px] text-slate-500">
                                {item.owner?.fullName} ·{" "}
                                {t("admin.classes.studentCount", { count: item._count?.enrollments ?? 0 })}
                              </p>
                              <ClassStatusBadge status={item.status} />
                            </div>
                          </td>
                          <td className="hidden text-center sm:table-cell">
                            <p className="text-slate-700">{item.owner?.fullName}</p>
                            <p className="text-[13px] text-slate-500">
                              {t("admin.classes.studentCount", { count: item._count?.enrollments ?? 0 })}
                            </p>
                          </td>
                          <td className="hidden text-center sm:table-cell">
                            <ClassStatusBadge status={item.status} />
                          </td>
                          <td className="w-px whitespace-nowrap text-center">
                            <Button
                              variant="secondary"
                              size="sm"
                              trailing={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
                              aria-label={t("admin.common.viewDetailAria", { name: item.name })}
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
              <Button variant="secondary" size="sm" onClick={() => void detailQuery.refetch()}>
                {t("common.retry")}
              </Button>
            </div>
          ) : detail ? (
            <>
              <div className="rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft via-white to-white p-5">
                <div className="flex items-center gap-4">
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand text-white shadow-lg shadow-brand/20">
                    <BookOpen className="h-7 w-7" />
                  </span>
                  <div className="min-w-0">
                    <p className="mb-1 font-mono text-xs font-semibold tracking-wider text-brand">{detail.courseCode}</p>
                    <h3 className="break-words text-xl font-bold tracking-tight text-slate-900">{detail.name}</h3>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <ClassStatusBadge status={detail.status} />
                </div>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-600">
                {htmlToPlainText(detail.description) || t("admin.classes.noDescription")}
              </p>
              <div className="grid gap-3 rounded-xl border border-slate-200 p-4 text-sm">
                <div>
                  <p className="mb-1 text-xs text-slate-500">{t("admin.classes.ownerLabel")}</p>
                  <p className="font-semibold text-slate-800">{detail.owner?.fullName}</p>
                  <p className="break-words text-xs text-slate-500">{detail.owner?.email}</p>
                </div>
                <div className="flex items-center gap-2 border-t border-slate-100 pt-3 text-slate-600">
                  <Users className="h-4 w-4 text-brand" />
                  <strong className="text-slate-900">{detail._count?.enrollments ?? 0}</strong> {t("admin.classes.enrolledCount")}
                </div>
              </div>
              <AdminDetailList
                items={[
                  { label: t("admin.common.createdLabel"), value: adminDateTime(detail.createdAt) },
                  { label: t("admin.common.updatedLabel"), value: adminDateTime(detail.updatedAt) },
                ]}
              />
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
                  <strong>{detail.name}</strong> → {courseStatusLabels[status]}
                  <span className="mt-2 block">{t("admin.common.reasonPrefix", { reason: reason.trim() })}</span>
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
      <div>
        <label className={adminFieldLabelClass} htmlFor="admin-reason">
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
      </div>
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
