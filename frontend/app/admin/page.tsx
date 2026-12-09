"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { GraduationCap, ScrollText, UserCheck, UserPlus, Users } from "lucide-react";
import GreetingHeader from "../components/common/GreetingHeader";
import { auditActionLabels, auditEntityLabels } from "./components/admin-shared";
import {
  Badge,
  DashboardCard,
  PanelState,
  StatGrid,
  StatTile,
  type Tone,
} from "../components/dashboard/dashboard-ui";
import { fetchAuditLogs } from "@/lib/api/admin-api";
import type { AdminDashboard } from "@/lib/api/dashboard-api";
import { dateTimeLabel, useDashboard, useTodayLabel } from "@/lib/dashboard/use-dashboard";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { useDisplayName } from "@/lib/use-display-name";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

const ACTION_LABELS = auditActionLabels;
const ENTITY_LABELS = auditEntityLabels;

function ShareRow({
  label,
  value,
  total,
  tone,
  intlLocale,
}: {
  label: string;
  value: number;
  total: number;
  tone: Tone;
  intlLocale: string;
}) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0;
  const bar: Record<Tone, string> = {
    blue: "bg-blue-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    violet: "bg-violet-500",
    rose: "bg-rose-500",
    slate: "bg-slate-400",
  };
  return (
    <li className="py-2">
      <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
        <span className="text-slate-600">{label}</span>
        <span className="font-bold tabular-nums text-slate-900">
          {value.toLocaleString(intlLocale)}
          <span className="ml-1.5 text-[12px] font-medium text-slate-500">{percent}%</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${bar[tone]}`} style={{ width: `${percent}%` }} />
      </div>
    </li>
  );
}

export default function AdminDashboardPage() {
  const { t, intlLocale } = useI18n();
  usePageTitle(t("admin.overview.pageTitle"));
  const name = useDisplayName();
  const today = useTodayLabel();
  const { data, loading, error, reload } = useDashboard<AdminDashboard>();

  // NC-C4: vài thao tác gần nhất — dùng chung bộ đệm nhật ký với trang Nhật ký kiểm toán
  const recentLogsQuery = { page: 1, limit: 6 };
  const logsQuery = useQuery({
    queryKey: queryKeys.admin.auditLogs(recentLogsQuery),
    queryFn: ({ signal }) => fetchAuditLogs(recentLogsQuery, { signal }),
    staleTime: 0,
  });
  const logs = logsQuery.data?.items ?? [];
  const logsLoading = logsQuery.isPending;
  const logsError =
    logsQuery.isError && !logsQuery.data
      ? (logsQuery.error as Error)?.message || t("admin.overview.logsLoadError")
      : "";

  const s = data?.stats;
  const format = (n: number | undefined) => (n ?? 0).toLocaleString(intlLocale);

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({ activeId: "home" });

  return (
    <>
      <GreetingHeader name={name} subtitle={t("admin.overview.subtitle")} dateLabel={today} />

      <StatGrid>
        <StatTile
          icon={Users}
          tone="blue"
          value={format(s?.users)}
          label={t("admin.overview.totalUsers")}
          hint={s ? t("admin.overview.newUsers7d", { count: format(s.newUsersLast7Days) }) : undefined}
          href="/admin/users"
          loading={loading}
        />
        <StatTile icon={UserPlus} tone="emerald" value={format(s?.students)} label={t("roles.STUDENT")} loading={loading} />
        <StatTile icon={UserCheck} tone="violet" value={format(s?.teachers)} label={t("roles.TEACHER")} loading={loading} />
        <StatTile
          icon={GraduationCap}
          tone="amber"
          value={format(s?.courses)}
          label={t("nav.courses")}
          hint={s ? t("admin.overview.enrollmentsCount", { count: format(s.activeEnrollments) }) : undefined}
          href="/admin/classes"
          loading={loading}
        />
      </StatGrid>

      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <DashboardCard title={t("nav.users")} actionHref="/admin/users" actionLabel={t("admin.overview.manageUsers")}>
          <PanelState loading={loading} error={error} empty={false} emptyTitle="" onRetry={reload} />
          {!loading && !error && s && (
            <ul className="divide-y divide-slate-100">
              <ShareRow label={t("roles.STUDENT")} value={s.students} total={s.users} tone="emerald" intlLocale={intlLocale} />
              <ShareRow label={t("roles.TEACHER")} value={s.teachers} total={s.users} tone="violet" intlLocale={intlLocale} />
              <ShareRow label={t("roles.ADMIN")} value={s.admins} total={s.users} tone="blue" intlLocale={intlLocale} />
              <ShareRow label={t("admin.overview.lockedAccounts")} value={s.lockedUsers} total={s.users} tone="rose" intlLocale={intlLocale} />
            </ul>
          )}
        </DashboardCard>

        <DashboardCard title={t("nav.courses")} actionHref="/admin/classes" actionLabel={t("admin.overview.manageCourses")}>
          <PanelState loading={loading} error={error} empty={false} emptyTitle="" onRetry={reload} />
          {!loading && !error && s && (
            <ul className="divide-y divide-slate-100">
              <ShareRow label={t("admin.courseStatus.ACTIVE")} value={s.activeCourses} total={s.courses} tone="emerald" intlLocale={intlLocale} />
              <ShareRow label={t("admin.overview.closedCoursesRow")} value={s.closedCourses} total={s.courses} tone="amber" intlLocale={intlLocale} />
              <ShareRow label={t("admin.courseStatus.ARCHIVED")} value={s.archivedCourses} total={s.courses} tone="slate" intlLocale={intlLocale} />
            </ul>
          )}
        </DashboardCard>
      </div>

      <div className="mt-5">
        <DashboardCard title={t("admin.overview.recentActions")} actionHref="/admin/audit-logs" actionLabel={t("admin.overview.viewLogs")}>
          <PanelState
            loading={logsLoading}
            error={logsError}
            empty={logs.length === 0}
            emptyTitle={t("admin.overview.emptyLogsTitle")}
            emptyHint={t("admin.overview.emptyLogsHint")}
            onRetry={() => void logsQuery.refetch()}
          />
          {!logsLoading && !logsError && logs.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {logs.map((entry) => (
                <li key={entry.id}>
                  <Link
                    href="/admin/audit-logs"
                    className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
                  >
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500">
                      <ScrollText className="h-[18px] w-[18px]" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold text-slate-800">
                        {ACTION_LABELS[entry.action] ?? entry.action}
                      </span>
                      <span className="mt-0.5 block truncate text-[12.5px] text-slate-500">
                        {entry.actor?.fullName ?? t("admin.overview.systemActor")} · {dateTimeLabel(entry.occurredAt)}
                      </span>
                    </span>
                    {/* Màn hẹp: bỏ nhãn đối tượng để dòng tên người thực hiện · thời điểm không bị cắt */}
                    <span className="hidden shrink-0 sm:inline">
                      <Badge>
                        {ENTITY_LABELS[entry.entityType] ?? entry.entityType} #{entry.entityId}
                      </Badge>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardCard>
      </div>
    </>
  );
}
