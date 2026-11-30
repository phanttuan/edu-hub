"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Filter,
  LoaderCircle,
  RotateCcw,
  ScrollText,
} from "lucide-react";
import AdminShell from "../components/AdminShell";
import AdminSelect from "../components/AdminSelect";
import AdminDrawer from "../components/AdminDrawer";
import {
  AdminPageHeader,
  adminButtonClass,
  adminInputClass,
  auditActionLabels,
  auditEntityLabels,
  courseStatusLabels,
  roleLabels,
  userStatusLabels,
} from "../components/admin-shared";
import { fetchAuditLogs } from "@/lib/api/admin-api";
import type { AdminAuditLog, AdminPage } from "@/lib/types/admin";
import { translate, useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

const actionLabels = auditActionLabels;
const entityLabels = auditEntityLabels;
const auditRoleLabels: Record<string, string> = roleLabels;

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

function textField(data: unknown, key: string) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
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
  return (
    <>
      {hasStatus && (
        <p className="font-medium text-slate-700">
          {t("admin.logs.statusChangePrefix")} {statusLabel(entry, entry.beforeData)}{" "}
          <span className="mx-1 text-indigo-400">→</span>{" "}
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
      {!hasStatus && !toRole && !email && !method && !reason && (
        <p className="text-sm text-slate-400">{t("admin.logs.noExtraDetails")}</p>
      )}
    </>
  );
}

export default function AuditLogsPage() {
  const { t } = useI18n();
  usePageTitle(t("admin.logs.pageTitle"));
  return (
    <AdminShell activeId="audit-logs">
      <AuditLogs />
    </AdminShell>
  );
}

function AuditLogs() {
  const { t, intlLocale } = useI18n();
  const [draft, setDraft] = useState<Filters>(emptyFilters);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<AdminPage<AdminAuditLog> | null>(null);
  const [error, setError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [selected, setSelected] = useState<AdminAuditLog | null>(null);

  useEffect(() => {
    let active = true;
    fetchAuditLogs({
      ...filters,
      search: filters.search.trim(),
      entityId: filters.entityId.trim(),
      actorId: filters.actorId.trim(),
      from: dateBound(filters.from, false),
      to: dateBound(filters.to, true),
      page,
    })
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((e) => {
        if (active) {
          setSelected(null);
          setError(e instanceof Error ? e.message : t("admin.logs.loadFailed"));
        }
      });
    return () => {
      active = false;
    };
  }, [filters, page, version, t]);

  function reload() {
    setResult(null);
    setError("");
    setVersion((v) => v + 1);
  }

  return (
    <>
      <AdminPageHeader kind="audit-logs" total={result?.meta.total} />
      <form
        className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-sm"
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
          setResult(null);
          setError("");
          setPage(1);
          setFilters({ ...draft });
        }}
      >
        <label className="min-w-56 flex-[2] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {t("admin.logs.searchLabel")}
          <input
            className={`${adminInputClass} mt-2 w-full font-normal normal-case tracking-normal`}
            maxLength={255}
            placeholder={t("admin.logs.searchPlaceholder")}
            value={draft.search}
            onChange={(e) => setDraft({ ...draft, search: e.target.value })}
          />
        </label>
        <AdminSelect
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
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {t("admin.logs.entityIdLabel")}
          <input
            className={`${adminInputClass} mt-2 w-full font-normal normal-case tracking-normal`}
            inputMode="numeric"
            pattern="[0-9]+"
            maxLength={19}
            placeholder={t("admin.logs.entityIdPlaceholder")}
            value={draft.entityId}
            onChange={(e) => setDraft({ ...draft, entityId: e.target.value })}
          />
        </label>
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {t("admin.logs.actorIdLabel")}
          <input
            className={`${adminInputClass} mt-2 w-full font-normal normal-case tracking-normal`}
            inputMode="numeric"
            pattern="[0-9]+"
            maxLength={19}
            placeholder={t("admin.logs.actorIdPlaceholder")}
            value={draft.actorId}
            onChange={(e) => setDraft({ ...draft, actorId: e.target.value })}
          />
        </label>
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {t("admin.logs.fromDate")}
          <input
            type="date"
            className={`${adminInputClass} mt-2 w-full font-normal tracking-normal`}
            value={draft.from}
            max={draft.to || undefined}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {t("admin.logs.toDate")}
          <input
            type="date"
            className={`${adminInputClass} mt-2 w-full font-normal tracking-normal`}
            value={draft.to}
            min={draft.from || undefined}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <AdminSelect
          label={t("admin.common.rowsLabel")}
          value={String(draft.limit)}
          onChange={(limit) => setDraft({ ...draft, limit: Number(limit) })}
          options={[10, 20, 50].map((value) => ({
            value: String(value),
            label: t("admin.common.rowsPerPage", { count: value }),
          }))}
        />
        <button
          type="submit"
          className="flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
        >
          <Filter className="h-4 w-4" />
          {t("admin.logs.filterBtn")}
        </button>
        <button
          type="button"
          className={`${adminButtonClass} flex min-h-11 items-center gap-2`}
          onClick={() => {
            setDraft(emptyFilters);
            setFilters({ ...emptyFilters });
            setPage(1);
            setFilterError("");
            setResult(null);
            setError("");
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t("admin.logs.clearFilterBtn")}
        </button>
        {filterError && (
          <p role="alert" className="w-full text-sm text-red-700">
            {filterError}
          </p>
        )}
      </form>
      <section
        className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm"
        aria-label={t("admin.logs.sectionAria")}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <ScrollText className="h-4 w-4 text-indigo-500" />
            {t("admin.logs.historyTitle")}
          </h2>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">
            {t("admin.logs.readOnlyBadge")}
          </span>
        </div>
        {error ? (
          <div role="alert" className="space-y-3 p-6 text-sm text-red-700">
            <p>{error}</p>
            <button className={adminButtonClass} onClick={reload}>
              {t("common.retry")}
            </button>
          </div>
        ) : !result ? (
          <div
            role="status"
            className="flex min-h-60 flex-col items-center justify-center gap-3 text-sm text-slate-500"
          >
            <LoaderCircle className="h-7 w-7 animate-spin text-indigo-500" />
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
              <div className="overflow-x-auto">
                <table className="admin-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th>{t("admin.logs.timeCol")}</th>
                      <th>{t("admin.logs.actorCol")}</th>
                      <th>{t("admin.logs.actionLabel")}</th>
                      <th>{t("admin.logs.entityLabel")}</th>
                      <th>{t("admin.logs.detailCol")}</th>
                      <th>{t("admin.logs.sourceCol")}</th>
                      <th>
                        <span className="sr-only">{t("admin.logs.viewFullSr")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((entry) => (
                      <tr
                        key={entry.id}
                        className="border-b border-slate-100 transition hover:bg-indigo-50/40"
                      >
                        <td className="min-w-40 text-xs text-slate-500">
                          {new Date(entry.occurredAt).toLocaleString(intlLocale)}
                        </td>
                        <td>
                          <p className="whitespace-nowrap font-semibold">
                            {entry.actor?.fullName || t("admin.overview.systemActor")}
                          </p>
                          {entry.actor && (
                            <p className="mt-1 text-xs text-slate-500">
                              {entry.actor.email}
                            </p>
                          )}
                        </td>
                        <td>
                          <span className="inline-block rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700">
                            {actionLabels[entry.action] ?? entry.action}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-xs">
                          {entityLabels[entry.entityType] ?? entry.entityType}
                          <p className="mt-1 font-mono text-slate-400">
                            #{entry.entityId}
                          </p>
                        </td>
                        <td className="min-w-60 max-w-sm">
                          <div className="line-clamp-3">
                            <AuditDetails entry={entry} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-xs text-slate-500">
                          <p className="font-mono">{entry.ipAddress || "—"}</p>
                          <p className="mt-1">{describeUserAgent(entry.userAgent)}</p>
                        </td>
                        <td>
                          <button
                            className="flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
                            aria-label={t("admin.logs.viewRowAria", { id: entry.id })}
                            onClick={() => setSelected(entry)}
                          >
                            {t("admin.logs.viewBtn")} <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 px-5 py-4 text-xs text-slate-500">
              <span>
                {t("admin.logs.recordsSummary", {
                  total: result.meta.total,
                  page,
                  totalPages: Math.max(1, result.meta.totalPages),
                })}
              </span>
              <div className="flex gap-2">
                <button
                  className={adminButtonClass}
                  disabled={page <= 1}
                  onClick={() => {
                    setResult(null);
                    setPage(page - 1);
                  }}
                >
                  {t("admin.common.prev")}
                </button>
                <button
                  className={adminButtonClass}
                  disabled={page >= result.meta.totalPages}
                  onClick={() => {
                    setResult(null);
                    setPage(page + 1);
                  }}
                >
                  {t("admin.common.next")}
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {selected && (
        <AdminDrawer
          title={t("admin.logs.detailDrawerTitle")}
          busy={false}
          onClose={() => setSelected(null)}
        >
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5">
            <p className="mb-2 text-xs text-indigo-500">
              {new Date(selected.occurredAt).toLocaleString(intlLocale)}
            </p>
            <h3 className="text-lg font-bold">
              {actionLabels[selected.action] ?? selected.action}
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              {entityLabels[selected.entityType] ?? selected.entityType} #{selected.entityId}
            </p>
          </div>
          <div className="space-y-1 rounded-xl border border-slate-200 p-4 text-sm">
            <p className="font-semibold">
              {selected.actor?.fullName || t("admin.overview.systemActor")}
            </p>
            {selected.actor && (
              <>
                <p className="break-words text-slate-500">
                  {selected.actor.email}
                </p>
                <p className="text-xs text-slate-400">
                  {t("admin.logs.actorIdLine", { id: selected.actor.id })}
                </p>
              </>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 p-4 text-sm">
            <AuditDetails entry={selected} />
          </div>
          <dl className="space-y-3 text-xs text-slate-500">
            <div>
              <dt>{t("admin.logs.logIdLabel")}</dt>
              <dd className="mt-1 break-all font-mono text-slate-700">
                {selected.id}
              </dd>
            </div>
            <div>
              <dt>{t("admin.logs.requestIdLabel")}</dt>
              <dd className="mt-1 break-all font-mono text-slate-700">
                {selected.requestId || "—"}
              </dd>
            </div>
            <div>
              <dt>{t("admin.logs.ipLabel")}</dt>
              <dd className="mt-1 break-all font-mono text-slate-700">
                {selected.ipAddress || "—"}
              </dd>
            </div>
            <div>
              <dt>{t("admin.logs.browserLabel")}</dt>
              <dd className="mt-1 break-words text-slate-700">
                {describeUserAgent(selected.userAgent)}
                {selected.userAgent && (
                  <span className="mt-1 block break-all font-mono text-[11px] text-slate-500">
                    {selected.userAgent}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </AdminDrawer>
      )}
    </>
  );
}
