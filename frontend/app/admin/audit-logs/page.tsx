"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Filter,
  LoaderCircle,
  RotateCcw,
  ScrollText,
  Search,
} from "lucide-react";
import { DateTimeInput } from "@/components/ui";
import AdminSelect from "../components/AdminSelect";
import AdminDrawer from "../components/AdminDrawer";
import {
  AdminDetailList,
  AdminListCard,
  AdminPageHeader,
  adminToolbarInputClass,
  auditActionLabels,
  auditEntityLabels,
  courseStatusLabels,
  roleLabels,
  userStatusLabels,
} from "../components/admin-shared";
import { fetchAuditLogs } from "@/lib/api/admin-api";
import { Button } from "@/components/ui/Button";
import { Pagination } from "@/components/ui/Pagination";
import { queryKeys } from "@/lib/query/keys";
import type { AdminAuditLog } from "@/lib/types/admin";
import { translate, useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { formatDate } from "@/lib/format-date";
import { useShellPage } from "@/app/components/common/AppShell";

const actionLabels = auditActionLabels;
const entityLabels = auditEntityLabels;
const auditRoleLabels: Record<string, string> = roleLabels;

/** Ô ngày có nhãn hiển thị ngay trong ô (cùng chiều cao 40px với các ô lọc khác) */
const dateFieldClass =
  "flex h-10 min-w-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-[13px] transition hover:border-slate-400 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20";

type Filters = {
  search: string;
  action: string;
  entityType: string;
  entityId: string;
  actorId: string;
  from: string;
  to: string;
  limit: number;
};

const emptyFilters: Filters = {
  search: "",
  action: "",
  entityType: "",
  entityId: "",
  actorId: "",
  from: "",
  to: "",
  limit: 20,
};

function describeUserAgent(ua: string | null): string {
  if (!ua) return "—";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : translate("admin.logs.browserOther");
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

/** "HH:mm:ss" — nhật ký cần tới giây để đối chiếu các sự kiện liền nhau */
function clockWithSeconds(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

function textField(data: unknown, key: string) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

function hasField(data: unknown, key: string) {
  return !!data && typeof data === "object" && !Array.isArray(data) && key in data;
}

function boolField(data: unknown, key: string) {
  if (!hasField(data, key)) return null;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "boolean" ? value : null;
}

function statusLabel(entry: AdminAuditLog, data: unknown) {
  const status = textField(data, "status");
  if (!status) return "—";
  const labels: Record<string, string> =
    entry.entityType === "User"
      ? userStatusLabels
      : entry.entityType === "Course"
        ? courseStatusLabels
        : {};
  return labels[status] ?? status;
}

function dateBound(date: string, end: boolean) {
  return date
    ? new Date(`${date}T${end ? "23:59:59.999" : "00:00:00.000"}`).toISOString()
    : undefined;
}

function AuditDetails({ entry }: { entry: AdminAuditLog }) {
  const { t } = useI18n();
  const hasStatus = textField(entry.beforeData, "status") || textField(entry.afterData, "status");
  const fromRole = textField(entry.beforeData, "role");
  const toRole = textField(entry.afterData, "role");
  const reason = textField(entry.afterData, "reason");
  const email = textField(entry.afterData, "email");
  const method = textField(entry.afterData, "method");
  // COURSE_UPDATED chỉ ghi các trường thực sự thay đổi (name/description/joinEnabled).
  const nameFrom = textField(entry.beforeData, "name");
  const nameTo = textField(entry.afterData, "name");
  const descriptionChanged = hasField(entry.afterData, "description");
  const joinFrom = boolField(entry.beforeData, "joinEnabled");
  const joinTo = boolField(entry.afterData, "joinEnabled");
  const joinLabel = (value: boolean | null) =>
    value === null ? "—" : value ? t("admin.logs.joinOn") : t("admin.logs.joinOff");
  const hasCourseChange = nameTo !== null || descriptionChanged || joinTo !== null;
  return (
    <>
      {nameTo !== null && (
        <p className="font-medium text-slate-700 break-words">
          {t("admin.logs.courseNameChange", { from: nameFrom ?? "—", to: nameTo })}
        </p>
      )}
      {descriptionChanged && (
        <p className="text-sm text-slate-600">{t("admin.logs.courseDescriptionChanged")}</p>
      )}
      {joinTo !== null && (
        <p className="text-sm text-slate-600">
          {t("admin.logs.joinEnabledChange", { from: joinLabel(joinFrom), to: joinLabel(joinTo) })}
        </p>
      )}
      {hasStatus && (
        <p className="font-medium text-slate-700">
          {t("admin.logs.statusChangePrefix")} {statusLabel(entry, entry.beforeData)}{" "}
          <span className="mx-1 text-brand-soft">→</span>{" "}
          {statusLabel(entry, entry.afterData)}
        </p>
      )}
      {toRole && (
        <p className="font-medium text-slate-700">
          {t("admin.logs.roleChangePrefix")} {fromRole ? `${auditRoleLabels[fromRole] ?? fromRole} → ` : ""}
          {auditRoleLabels[toRole] ?? toRole}
        </p>
      )}
      {email && <p className="text-sm text-slate-600">{t("admin.logs.emailPrefix", { email })}</p>}
      {method && (
        <p className="text-sm text-slate-600">
          {t("admin.logs.loginMethodPrefix", {
            method:
              method === "GOOGLE"
                ? t("admin.logs.methodGoogle")
                : method === "PASSWORD"
                  ? t("admin.logs.methodPassword")
                  : method,
          })}
        </p>
      )}
      {reason && (
        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-500">
          {t("admin.common.reasonPrefix", { reason })}
        </p>
      )}
      {!hasStatus && !toRole && !email && !method && !reason && !hasCourseChange && (
        <p className="text-sm text-slate-500">{t("admin.logs.noExtraDetails")}</p>
      )}
    </>
  );
}

export default function AuditLogsPage() {
  const { t } = useI18n();
  usePageTitle(t("admin.logs.pageTitle"));
  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({ activeId: "audit-logs" });

  return (
    <>
      <AuditLogs />
    </>
  );
}

function AuditLogs() {
  const { t, intlLocale } = useI18n();
  const [draft, setDraft] = useState<Filters>(emptyFilters);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [filterError, setFilterError] = useState("");
  const [selected, setSelected] = useState<AdminAuditLog | null>(null);

  // NC-C4: nhật ký qua TanStack Query — đổi trang giữ dữ liệu cũ tới khi trang mới về; thao tác quản trị
  // (khóa người dùng, đổi trạng thái lớp…) xóa đệm `queryKeys.admin.all` nên nhật ký tự tải lại khi quay về.
  const params = {
    ...filters,
    search: filters.search.trim(),
    entityId: filters.entityId.trim(),
    actorId: filters.actorId.trim(),
    from: dateBound(filters.from, false),
    to: dateBound(filters.to, true),
    page,
  };
  const list = useQuery({
    queryKey: queryKeys.admin.auditLogs(params),
    queryFn: ({ signal }) => fetchAuditLogs(params, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const result = list.data ?? null;
  const error =
    list.isError && !list.data
      ? list.error instanceof Error
        ? list.error.message
        : t("admin.logs.loadFailed")
      : "";
  const reload = () => void list.refetch();

  return (
    <>
      <AdminPageHeader kind="audit-logs" />
      <AdminListCard
        title={t("admin.logs.historyTitle")}
        totalText={
          result ? t("admin.header.logsCount", { count: result.meta.total.toLocaleString(intlLocale) }) : undefined
        }
        busy={list.isFetching}
        toolbar={
          <form
            className="space-y-3"
            aria-label={t("admin.logs.filterAria")}
            onSubmit={(event) => {
              event.preventDefault();
              if (draft.from && draft.to && draft.from > draft.to) {
                setFilterError(t("admin.logs.dateOrderErr"));
                return;
              }
              if ([draft.actorId, draft.entityId].some((v) => v.trim() && !/^\d+$/.test(v.trim()))) {
                setFilterError(t("admin.logs.numericIdErr"));
                return;
              }
              setFilterError("");
              setPage(1);
              setFilters({ ...draft });
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <div className="relative sm:col-span-2 lg:col-span-5">
                <Search
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="search"
                  aria-label={t("admin.logs.searchLabel")}
                  className={`${adminToolbarInputClass} w-full pl-9`}
                  maxLength={255}
                  placeholder={t("admin.logs.searchPlaceholder")}
                  value={draft.search}
                  onChange={(e) => setDraft({ ...draft, search: e.target.value })}
                />
              </div>
              <AdminSelect
                variant="toolbar"
                className="min-w-0 lg:col-span-3"
                label={t("admin.logs.actionLabel")}
                value={draft.action}
                onChange={(action) => setDraft({ ...draft, action })}
                options={[
                  { value: "", label: t("admin.logs.allActions") },
                  ...Object.keys(actionLabels).map((value) => ({
                    value,
                    label: actionLabels[value],
                  })),
                ]}
              />
              <AdminSelect
                variant="toolbar"
                className="min-w-0 lg:col-span-2"
                label={t("admin.logs.entityLabel")}
                value={draft.entityType}
                onChange={(entityType) => setDraft({ ...draft, entityType })}
                options={[
                  { value: "", label: t("admin.logs.allEntities") },
                  ...Object.keys(entityLabels).map((value) => ({
                    value,
                    label: entityLabels[value],
                  })),
                ]}
              />
              <AdminSelect
                variant="toolbar"
                className="min-w-0 lg:col-span-2"
                label={t("admin.common.rowsLabel")}
                value={String(draft.limit)}
                onChange={(limit) => setDraft({ ...draft, limit: Number(limit) })}
                options={[10, 20, 50].map((value) => ({
                  value: String(value),
                  label: t("admin.common.rowsPerPage", { count: value }),
                }))}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className={`${dateFieldClass} w-full sm:w-60`}>
                <span className="whitespace-nowrap text-slate-500">{t("admin.logs.fromDate")}</span>
                <DateTimeInput
                  className="min-w-0 flex-1 bg-transparent text-slate-700 outline-none"
                  value={draft.from}
                  max={draft.to || undefined}
                  onChange={(from) => setDraft({ ...draft, from })}
                />
              </label>
              <label className={`${dateFieldClass} w-full sm:w-60`}>
                <span className="whitespace-nowrap text-slate-500">{t("admin.logs.toDate")}</span>
                <DateTimeInput
                  className="min-w-0 flex-1 bg-transparent text-slate-700 outline-none"
                  value={draft.to}
                  min={draft.from || undefined}
                  onChange={(to) => setDraft({ ...draft, to })}
                />
              </label>
              <input
                aria-label={t("admin.logs.entityIdLabel")}
                title={t("admin.logs.entityIdLabel")}
                className={`${adminToolbarInputClass} min-w-[150px] flex-1`}
                inputMode="numeric"
                pattern="[0-9]+"
                maxLength={19}
                placeholder={t("admin.logs.entityIdLabel")}
                value={draft.entityId}
                onChange={(e) => setDraft({ ...draft, entityId: e.target.value })}
              />
              <input
                aria-label={t("admin.logs.actorIdLabel")}
                title={t("admin.logs.actorIdLabel")}
                className={`${adminToolbarInputClass} min-w-[150px] flex-1`}
                inputMode="numeric"
                pattern="[0-9]+"
                maxLength={19}
                placeholder={t("admin.logs.actorIdLabel")}
                value={draft.actorId}
                onChange={(e) => setDraft({ ...draft, actorId: e.target.value })}
              />
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  icon={RotateCcw}
                  onClick={() => {
                    setDraft(emptyFilters);
                    setFilters({ ...emptyFilters });
                    setPage(1);
                    setFilterError("");
                  }}
                >
                  {t("admin.logs.clearFilterBtn")}
                </Button>
                <Button type="submit" icon={Filter}>
                  {t("admin.logs.filterBtn")}
                </Button>
              </div>
            </div>
            {filterError && (
              <p role="alert" className="text-sm text-red-700">
                {filterError}
              </p>
            )}
          </form>
        }
      >
        {error ? (
          <div role="alert" className="space-y-3 p-6 text-sm text-red-700">
            <p>{error}</p>
            <Button variant="secondary" size="sm" onClick={reload}>
              {t("common.retry")}
            </Button>
          </div>
        ) : !result ? (
          <div
            role="status"
            className="flex min-h-60 flex-col items-center justify-center gap-3 text-sm text-slate-500"
          >
            <LoaderCircle className="h-7 w-7 animate-spin text-brand" />
            {t("admin.common.loadingData")}
          </div>
        ) : (
          <>
            {!result.items.length ? (
              <div className="flex min-h-60 flex-col items-center justify-center gap-3 px-5 text-center">
                <ScrollText className="h-9 w-9 text-slate-300" />
                <p className="font-semibold text-slate-700">
                  {t("admin.logs.emptyTitle")}
                </p>
                <p className="text-sm text-slate-500">
                  {t("admin.logs.emptyHint")}
                </p>
              </div>
            ) : (
              <div className={`relative overflow-x-auto transition-opacity ${list.isPlaceholderData ? "opacity-60" : ""}`}>
                <table className="admin-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className="text-center">{t("admin.logs.timeCol")}</th>
                      <th scope="col">{t("admin.logs.actorCol")}</th>
                      <th scope="col" className="text-center">{t("admin.logs.actionLabel")}</th>
                      <th scope="col" className="text-center">{t("admin.logs.entityLabel")}</th>
                      <th scope="col">{t("admin.logs.detailCol")}</th>
                      <th scope="col" className="text-center">{t("admin.logs.sourceCol")}</th>
                      <th scope="col" className="text-center">
                        <span className="sr-only">{t("admin.logs.viewFullSr")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((entry) => (
                      <tr
                        key={entry.id}
                        className="transition-colors hover:bg-slate-50/70"
                      >
                        <td className="whitespace-nowrap text-center text-xs">
                          <p className="font-semibold tabular-nums text-slate-700">{clockWithSeconds(entry.occurredAt)}</p>
                          <p className="mt-1 tabular-nums text-slate-500">{formatDate(entry.occurredAt)}</p>
                        </td>
                        <td>
                          <p className="whitespace-nowrap font-semibold">
                            {entry.actor?.fullName || t("admin.overview.systemActor")}
                          </p>
                          {entry.actor && (
                            <p className="mt-1 whitespace-nowrap text-xs text-slate-500">
                              {entry.actor.email}
                            </p>
                          )}
                        </td>
                        <td className="text-center">
                          <span className="inline-block whitespace-nowrap rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs font-medium text-brand">
                            {actionLabels[entry.action] ?? entry.action}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-center text-xs">
                          {entityLabels[entry.entityType] ?? entry.entityType}
                          <p className="mt-1 font-mono text-slate-500">
                            #{entry.entityId}
                          </p>
                        </td>
                        <td className="min-w-60 max-w-sm">
                          <div className="line-clamp-3">
                            <AuditDetails entry={entry} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-center text-xs text-slate-500">
                          <p className="font-mono">{entry.ipAddress || "—"}</p>
                          <p className="mt-1">{describeUserAgent(entry.userAgent)}</p>
                        </td>
                        <td className="text-center">
                          <Button
                            variant="secondary"
                            size="sm"
                            trailing={<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />}
                            aria-label={t("admin.logs.viewRowAria", { id: entry.id })}
                            onClick={() => setSelected(entry)}
                          >
                            {t("admin.logs.viewBtn")}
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
        )}
      </AdminListCard>

      {selected && (
        <AdminDrawer
          title={t("admin.logs.detailDrawerTitle")}
          busy={false}
          onClose={() => setSelected(null)}
        >
          <div className="rounded-2xl border border-brand/20 bg-gradient-to-br from-brand-soft via-white to-white p-5">
            <p className="mb-2 text-xs font-semibold tabular-nums text-brand">
              {clockWithSeconds(selected.occurredAt)}, {formatDate(selected.occurredAt)}
            </p>
            <h3 className="break-words text-xl font-bold tracking-tight text-slate-900">
              {actionLabels[selected.action] ?? selected.action}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {entityLabels[selected.entityType] ?? selected.entityType} #{selected.entityId}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-4 text-sm">
            <p className="mb-1 text-xs text-slate-500">{t("admin.logs.actorCol")}</p>
            <p className="font-semibold text-slate-800">
              {selected.actor?.fullName || t("admin.overview.systemActor")}
            </p>
            {selected.actor && (
              <p className="break-words text-xs text-slate-500">
                {selected.actor.email} · {t("admin.logs.actorIdLine", { id: selected.actor.id })}
              </p>
            )}
          </div>
          <div className="space-y-1 rounded-xl bg-slate-50 p-4 text-sm">
            <AuditDetails entry={selected} />
          </div>
          <AdminDetailList
            items={[
              { label: t("admin.logs.logIdLabel"), value: selected.id, mono: true },
              { label: t("admin.logs.requestIdLabel"), value: selected.requestId || "—", mono: true },
              { label: t("admin.logs.ipLabel"), value: selected.ipAddress || "—", mono: true },
              { label: t("admin.logs.browserLabel"), value: describeUserAgent(selected.userAgent) },
            ]}
          />
          {selected.userAgent && (
            <p className="break-all rounded-xl bg-slate-50 p-3 font-mono text-[11px] leading-relaxed text-slate-500">
              {selected.userAgent}
            </p>
          )}
        </AdminDrawer>
      )}
    </>
  );
}
