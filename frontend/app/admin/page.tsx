"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GraduationCap, ScrollText, UserCheck, UserPlus, Users } from "lucide-react";
import GreetingHeader from "../components/common/GreetingHeader";
import AdminShell from "./components/AdminShell";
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
import type { AdminAuditLog } from "@/lib/types/admin";
import { useDisplayName } from "@/lib/use-display-name";

const ACTION_LABELS: Record<string, string> = {
  USER_STATUS_CHANGED: "Đổi trạng thái tài khoản",
  COURSE_STATUS_CHANGED: "Đổi trạng thái khóa học",
};
const ENTITY_LABELS: Record<string, string> = { User: "Tài khoản", Course: "Khóa học" };

/** Một dòng tỉ lệ: nhãn · số · thanh tỉ lệ trên tổng */
function ShareRow({ label, value, total, tone }: { label: string; value: number; total: number; tone: Tone }) {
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
          {value.toLocaleString("vi-VN")}
          <span className="ml-1.5 text-[12px] font-medium text-slate-400">{percent}%</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${bar[tone]}`} style={{ width: `${percent}%` }} />
      </div>
    </li>
  );
}

/**
 * Trang tổng quan của quản trị viên (FR-117–126): số liệu toàn hệ thống (người dùng, khóa học)
 * và các thao tác quản trị gần đây. Quản lý chi tiết ở các trang Người dùng / Khóa học / Nhật ký.
 */
export default function AdminDashboardPage() {
  const name = useDisplayName();
  const today = useTodayLabel();
  const { data, loading, error, reload } = useDashboard<AdminDashboard>();

  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState("");
  const [logsAttempt, setLogsAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetchAuditLogs({ page: 1, limit: 6 })
      .then((page) => {
        if (!active) return;
        setLogs(page.items ?? []);
        setLogsError("");
      })
      .catch((err) => {
        if (active) setLogsError((err as Error)?.message || "Không tải được nhật ký quản trị.");
      })
      .finally(() => {
        if (active) setLogsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [logsAttempt]);

  const s = data?.stats;
  const format = (n: number | undefined) => (n ?? 0).toLocaleString("vi-VN");

  return (
    <AdminShell activeId="home">
      <GreetingHeader name={name} subtitle="Tổng quan người dùng và khóa học trên toàn hệ thống EduHub." dateLabel={today} />

      <StatGrid>
        <StatTile
          icon={Users}
          tone="blue"
          value={format(s?.users)}
          label="Tổng người dùng"
          hint={s ? `+${format(s.newUsersLast7Days)} trong 7 ngày qua` : undefined}
          href="/admin/users"
          loading={loading}
        />
        <StatTile icon={UserPlus} tone="emerald" value={format(s?.students)} label="Sinh viên" loading={loading} />
        <StatTile icon={UserCheck} tone="violet" value={format(s?.teachers)} label="Giáo viên" loading={loading} />
        <StatTile
          icon={GraduationCap}
          tone="amber"
          value={format(s?.courses)}
          label="Khóa học"
          hint={s ? `${format(s.activeEnrollments)} lượt tham gia` : undefined}
          href="/admin/classes"
          loading={loading}
        />
      </StatGrid>

      {/* Không items-start: hai khối cùng hàng cao bằng nhau dù số dòng khác nhau */}
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <DashboardCard title="Người dùng" actionHref="/admin/users" actionLabel="Quản lý người dùng">
          <PanelState loading={loading} error={error} empty={false} emptyTitle="" onRetry={reload} />
          {!loading && !error && s && (
            <ul className="divide-y divide-slate-100">
              <ShareRow label="Sinh viên" value={s.students} total={s.users} tone="emerald" />
              <ShareRow label="Giáo viên" value={s.teachers} total={s.users} tone="violet" />
              <ShareRow label="Quản trị viên" value={s.admins} total={s.users} tone="blue" />
              <ShareRow label="Tài khoản đang bị khóa" value={s.lockedUsers} total={s.users} tone="rose" />
            </ul>
          )}
        </DashboardCard>

        <DashboardCard title="Khóa học" actionHref="/admin/classes" actionLabel="Quản lý khóa học">
          <PanelState loading={loading} error={error} empty={false} emptyTitle="" onRetry={reload} />
          {!loading && !error && s && (
            <ul className="divide-y divide-slate-100">
              <ShareRow label="Đang hoạt động" value={s.activeCourses} total={s.courses} tone="emerald" />
              <ShareRow label="Ngừng nhận sinh viên" value={s.closedCourses} total={s.courses} tone="amber" />
              <ShareRow label="Đã lưu trữ" value={s.archivedCourses} total={s.courses} tone="slate" />
            </ul>
          )}
        </DashboardCard>
      </div>

      <div className="mt-5">
        <DashboardCard title="Thao tác quản trị gần đây" actionHref="/admin/audit-logs" actionLabel="Xem nhật ký">
          <PanelState
            loading={logsLoading}
            error={logsError}
            empty={logs.length === 0}
            emptyTitle="Chưa có thao tác quản trị nào"
            emptyHint="Việc khóa / mở khóa tài khoản và đổi trạng thái khóa học sẽ được ghi lại ở đây."
            onRetry={() => {
              setLogsLoading(true);
              setLogsAttempt((n) => n + 1);
            }}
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
                        {entry.actor?.fullName ?? "Hệ thống"} · {dateTimeLabel(entry.occurredAt)}
                      </span>
                    </span>
                    <Badge>
                      {ENTITY_LABELS[entry.entityType] ?? entry.entityType} #{entry.entityId}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DashboardCard>
      </div>
    </AdminShell>
  );
}
