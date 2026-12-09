"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Activity, CheckCircle2, Clock, Cpu, Sparkles } from "lucide-react";
import { useShellPage } from "@/app/components/common/AppShell";
import {
  Badge,
  DashboardCard,
  PanelState,
  StatGrid,
  StatTile,
  type Tone,
} from "@/app/components/dashboard/dashboard-ui";
import { Pagination } from "@/components/ui";
import { fetchAdminAiUsage } from "@/lib/api/admin-api";
import { dateTimeLabel } from "@/lib/dashboard/use-dashboard";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import type { AdminAiFeature, AdminAiStatus } from "@/lib/types/admin";
import { usePageTitle } from "@/lib/use-page-title";
import AdminSelect from "../components/AdminSelect";
import { useDebouncedValue } from "../components/use-debounced-value";

const LIMIT = 20;

const STATUS_TONE: Record<AdminAiStatus, Tone> = {
  SUCCESS: "emerald",
  STARTED: "blue",
  FAILED: "rose",
  REJECTED: "amber",
  INTERRUPTED: "slate",
};

export default function AdminAiUsagePage() {
  const { t, intlLocale } = useI18n();
  usePageTitle(t("admin.aiUsage.pageTitle"));

  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [feature, setFeature] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const debouncedSearch = useDebouncedValue(search, 300);

  const queryParams = {
    days,
    feature: feature || undefined,
    status: status || undefined,
    search: debouncedSearch.trim() || undefined,
    page,
    limit: LIMIT,
  };

  const usageQuery = useQuery({
    queryKey: queryKeys.admin.aiUsage(queryParams),
    queryFn: ({ signal }) => fetchAdminAiUsage(queryParams, { signal }),
    placeholderData: keepPreviousData,
  });

  useShellPage({
    activeId: "ai-usage",
    searchValue: search,
    onSearchChange: (val) => {
      setSearch(val);
      setPage(1);
    },
    searchPlaceholder: t("admin.aiUsage.searchPlaceholder"),
  });

  const data = usageQuery.data;
  const summary = data?.summary;
  const logs = data?.logs.items ?? [];
  const meta = data?.logs.meta;
  const loading = usageQuery.isPending;
  const error =
    usageQuery.isError && !data
      ? (usageQuery.error as Error)?.message || t("admin.aiUsage.loadError")
      : "";

  const fmt = (n: number | undefined | null) => (n ?? 0).toLocaleString(intlLocale);
  const fmtMs = (ms: number | undefined | null) =>
    ms == null || ms <= 0 ? "—" : ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
  const featureLabel = (f: AdminAiFeature) => t(`admin.aiUsage.features.${f}`);
  const statusLabel = (s: AdminAiStatus) => t(`admin.aiUsage.statuses.${s}`);

  const totalFailed = (summary?.failed ?? 0) + (summary?.rejected ?? 0) + (summary?.interrupted ?? 0);
  const totalTokens = (summary?.totalInputTokens ?? 0) + (summary?.totalOutputTokens ?? 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-black tracking-tight text-slate-900">
            {t("admin.header.aiUsageTitle")}
          </h1>
          <p className="mt-0.5 text-[14px] text-slate-500">{t("admin.header.aiUsageDesc")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdminSelect
            variant="toolbar"
            label={t("admin.aiUsage.pageTitle")}
            value={String(days)}
            onChange={(val) => {
              setDays(Number(val) as 7 | 30 | 90);
              setPage(1);
            }}
            options={[
              { value: "7", label: t("admin.aiUsage.days7") },
              { value: "30", label: t("admin.aiUsage.days30") },
              { value: "90", label: t("admin.aiUsage.days90") },
            ]}
          />
          <AdminSelect
            variant="toolbar"
            label={t("admin.aiUsage.colFeature")}
            value={feature}
            onChange={(val) => {
              setFeature(val);
              setPage(1);
            }}
            options={[
              { value: "", label: t("admin.aiUsage.allFeatures") },
              { value: "GV_1", label: featureLabel("GV_1") },
              { value: "GV_2", label: featureLabel("GV_2") },
              { value: "AI_3", label: featureLabel("AI_3") },
              { value: "AI_1", label: featureLabel("AI_1") },
            ]}
          />
          <AdminSelect
            variant="toolbar"
            label={t("admin.aiUsage.colStatus")}
            value={status}
            onChange={(val) => {
              setStatus(val);
              setPage(1);
            }}
            options={[
              { value: "", label: t("admin.aiUsage.allStatuses") },
              { value: "SUCCESS", label: statusLabel("SUCCESS") },
              { value: "FAILED", label: statusLabel("FAILED") },
              { value: "REJECTED", label: statusLabel("REJECTED") },
              { value: "INTERRUPTED", label: statusLabel("INTERRUPTED") },
              { value: "STARTED", label: statusLabel("STARTED") },
            ]}
          />
        </div>
      </div>

      <StatGrid>
        <StatTile
          icon={Sparkles}
          tone="blue"
          value={fmt(summary?.total)}
          label={t("admin.aiUsage.totalRequests")}
          loading={loading}
        />
        <StatTile
          icon={CheckCircle2}
          tone="emerald"
          value={summary ? `${summary.successRate}%` : "0%"}
          label={t("admin.aiUsage.successRate")}
          hint={
            summary
              ? t("admin.aiUsage.successHint", {
                  succeeded: fmt(summary.succeeded),
                  failed: fmt(totalFailed),
                })
              : undefined
          }
          loading={loading}
        />
        <StatTile
          icon={Clock}
          tone="amber"
          value={fmtMs(summary?.avgDurationMs)}
          label={t("admin.aiUsage.avgLatency")}
          loading={loading}
        />
        <StatTile
          icon={Cpu}
          tone="violet"
          value={fmt(totalTokens)}
          label={t("admin.aiUsage.totalTokens")}
          hint={
            summary
              ? t("admin.aiUsage.tokensHint", {
                  input: fmt(summary.totalInputTokens),
                  output: fmt(summary.totalOutputTokens),
                })
              : undefined
          }
          loading={loading}
        />
      </StatGrid>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <DashboardCard title={t("admin.aiUsage.byFeatureTitle")}>
          <PanelState
            loading={loading}
            error={error}
            empty={!loading && !error && (data?.byFeature.length ?? 0) === 0}
            emptyTitle={t("admin.aiUsage.emptyTitle")}
            emptyHint={t("admin.aiUsage.emptyHint")}
            onRetry={() => void usageQuery.refetch()}
          />
          {!loading && !error && (data?.byFeature.length ?? 0) > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-100 text-[11.5px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">{t("admin.aiUsage.colFeature")}</th>
                    <th className="py-2 px-2 text-right font-semibold">{t("admin.aiUsage.colCalls")}</th>
                    <th className="py-2 px-2 text-right font-semibold">{t("admin.aiUsage.colSuccess")}</th>
                    <th className="py-2 px-2 text-right font-semibold">{t("admin.aiUsage.colLatency")}</th>
                    <th className="py-2 pl-2 text-right font-semibold">{t("admin.aiUsage.colTokens")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data!.byFeature.map((row) => (
                    <tr key={row.feature}>
                      <td className="py-2.5 pr-3 font-medium text-slate-800">{featureLabel(row.feature)}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-slate-900">{fmt(row.total)}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-emerald-700">{fmt(row.succeeded)}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-slate-600">{fmtMs(row.avgDurationMs)}</td>
                      <td className="py-2.5 pl-2 text-right tabular-nums text-slate-600">
                        {fmt(row.inputTokens)} / {fmt(row.outputTokens)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashboardCard>

        <DashboardCard title={t("admin.aiUsage.byModelTitle")}>
          <PanelState
            loading={loading}
            error={error}
            empty={!loading && !error && (data?.byModel.length ?? 0) === 0}
            emptyTitle={t("admin.aiUsage.emptyTitle")}
            emptyHint={t("admin.aiUsage.emptyHint")}
            onRetry={() => void usageQuery.refetch()}
          />
          {!loading && !error && (data?.byModel.length ?? 0) > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-100 text-[11.5px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-semibold">{t("admin.aiUsage.colModel")}</th>
                    <th className="py-2 px-2 text-right font-semibold">{t("admin.aiUsage.colCalls")}</th>
                    <th className="py-2 px-2 text-right font-semibold">{t("admin.aiUsage.colLatency")}</th>
                    <th className="py-2 pl-2 text-right font-semibold">{t("admin.aiUsage.colTokens")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data!.byModel.map((row) => (
                    <tr key={`${row.provider}:${row.model}`}>
                      <td className="py-2.5 pr-3">
                        <div className="font-mono text-[12.5px] font-semibold text-slate-800">{row.model}</div>
                        <div className="text-[11.5px] text-slate-500">{row.provider}</div>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-slate-900">{fmt(row.total)}</td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-slate-600">{fmtMs(row.avgDurationMs)}</td>
                      <td className="py-2.5 pl-2 text-right tabular-nums text-slate-600">
                        {fmt(row.inputTokens)} / {fmt(row.outputTokens)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DashboardCard>
      </div>

      <DashboardCard
        title={t("admin.aiUsage.logsTitle")}
        count={meta?.total}
      >
        <PanelState
          loading={loading}
          error={error}
          empty={!loading && !error && logs.length === 0}
          emptyTitle={t("admin.aiUsage.emptyTitle")}
          emptyHint={t("admin.aiUsage.emptyHint")}
          onRetry={() => void usageQuery.refetch()}
        />
        {!loading && !error && logs.length > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-100 text-[11.5px] uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-3 font-semibold">{t("admin.aiUsage.colTime")}</th>
                    <th className="py-2.5 px-2 font-semibold">{t("admin.aiUsage.colUser")}</th>
                    <th className="py-2.5 px-2 font-semibold">{t("admin.aiUsage.colFeature")}</th>
                    <th className="py-2.5 px-2 font-semibold">{t("admin.aiUsage.colModel")}</th>
                    <th className="py-2.5 px-2 font-semibold">{t("admin.aiUsage.colStatus")}</th>
                    <th className="py-2.5 px-2 text-right font-semibold">{t("admin.aiUsage.colLatency")}</th>
                    <th className="py-2.5 pl-2 text-right font-semibold">{t("admin.aiUsage.colTokens")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap py-2.5 pr-3 text-[12px] tabular-nums text-slate-600">
                        {dateTimeLabel(entry.createdAt)}
                      </td>
                      <td className="py-2.5 px-2">
                        {entry.user ? (
                          <div>
                            <div className="font-medium text-slate-800">{entry.user.fullName}</div>
                            <div className="text-[11.5px] text-slate-500">{entry.user.email}</div>
                          </div>
                        ) : (
                          <span className="text-slate-500">{t("admin.aiUsage.systemUser")}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-medium text-slate-800">{featureLabel(entry.feature)}</div>
                        <div className="font-mono text-[11px] text-slate-500">{entry.promptVersion}</div>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="font-mono text-[12px] text-slate-800">{entry.resolvedModel || entry.model}</div>
                        <div className="text-[11px] text-slate-500">{entry.provider}</div>
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={STATUS_TONE[entry.status]}>{statusLabel(entry.status)}</Badge>
                          {entry.errorCode && (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-rose-600">
                              <Activity className="h-3 w-3" />
                              {entry.errorCode}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-2.5 px-2 text-right tabular-nums text-slate-700">
                        {fmtMs(entry.durationMs)}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pl-2 text-right tabular-nums text-slate-600">
                        {entry.inputTokens != null || entry.outputTokens != null
                          ? `${fmt(entry.inputTokens)} / ${fmt(entry.outputTokens)}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {meta && meta.totalPages > 1 && (
              <div className="mt-4">
                <Pagination meta={meta} onPageChange={setPage} />
              </div>
            )}
          </>
        )}
      </DashboardCard>
    </div>
  );
}
