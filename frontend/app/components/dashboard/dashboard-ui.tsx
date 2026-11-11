"use client";

import Link from "next/link";
import {
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  FileText,
  Inbox,
  Loader2,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import type { DashboardActivityKind, DashboardEvent } from "@/lib/api/dashboard-api";
import { eventTimeLabel } from "@/lib/dashboard/use-dashboard";

/**
 * Bộ thành phần dùng chung cho trang tổng quan của cả 3 vai trò (sinh viên / giáo viên / quản trị):
 * cùng một kiểu thẻ số liệu, khung khối, dòng danh sách và trạng thái tải / lỗi / trống,
 * để ba trang nhìn như một sản phẩm.
 */

export type Tone = "blue" | "emerald" | "amber" | "violet" | "rose" | "slate";

const TONE_BOX: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-600",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  violet: "bg-violet-50 text-violet-600",
  rose: "bg-rose-50 text-rose-600",
  slate: "bg-slate-100 text-slate-500",
};

/* ───────────────────────── Thẻ số liệu ───────────────────────── */

export function StatGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">{children}</div>;
}

export function StatTile({
  icon: Icon,
  tone,
  value,
  label,
  hint,
  href,
  loading = false,
}: {
  icon: LucideIcon;
  tone: Tone;
  /** Số liệu chính; chuỗi để hiển thị được "8.5", "—" */
  value: string | number;
  label: string;
  /** Dòng phụ nhỏ dưới nhãn (vd. "+3 trong 7 ngày") */
  hint?: string;
  /** Có thì cả thẻ là liên kết tới trang chi tiết */
  href?: string;
  loading?: boolean;
}) {
  const body = (
    <>
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${TONE_BOX[tone]}`}>
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-[24px] font-extrabold leading-none tabular-nums text-slate-900">
          {loading ? <span className="inline-block h-6 w-10 animate-pulse rounded bg-slate-200 align-middle" /> : value}
        </span>
        <span className="mt-1.5 block text-[13px] leading-snug text-slate-500">{label}</span>
        {hint && !loading && <span className="mt-0.5 block text-[11.5px] font-medium text-slate-400">{hint}</span>}
      </span>
    </>
  );
  const box = "flex items-center gap-3.5 rounded-2xl border border-slate-200/70 bg-white p-4";
  return href ? (
    <Link
      href={href}
      className={`${box} transition hover:border-blue-200 hover:shadow-sm focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-100`}
    >
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/* ───────────────────────── Khung khối ───────────────────────── */

export function DashboardCard({
  title,
  count,
  actionHref,
  actionLabel = "Xem tất cả",
  children,
}: {
  title: string;
  /** Số nhỏ cạnh tiêu đề (tổng số mục, kể cả các mục không hiển thị hết) */
  count?: number;
  actionHref?: string;
  actionLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[16px] font-extrabold tracking-tight text-slate-900">
          {title}
          {count !== undefined && count > 0 && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-bold tabular-nums text-slate-600">
              {count}
            </span>
          )}
        </h2>
        {actionHref && (
          <Link href={actionHref} className="shrink-0 text-[13px] font-semibold text-blue-600 hover:text-blue-700">
            {actionLabel} <span aria-hidden>→</span>
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** Trạng thái chung của một khối dữ liệu: đang tải / lỗi (kèm thử lại) / trống. Trả null khi có dữ liệu để hiển thị. */
export function PanelState({
  loading,
  error,
  empty,
  emptyTitle,
  emptyHint,
  onRetry,
}: {
  loading: boolean;
  error?: string;
  empty: boolean;
  emptyTitle: string;
  emptyHint?: string;
  onRetry?: () => void;
}) {
  if (loading) {
    return (
      <p className="flex items-center justify-center gap-2 py-8 text-[13px] text-slate-500" aria-busy="true">
        <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden /> Đang tải…
      </p>
    );
  }
  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 py-6 text-center" role="alert">
        <p className="text-[13px] text-slate-600">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Thử lại
          </button>
        )}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="flex flex-col items-center gap-1.5 py-8 text-center">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400">
          <Inbox className="h-5 w-5" aria-hidden />
        </span>
        <p className="mt-1 text-[13.5px] font-semibold text-slate-700">{emptyTitle}</p>
        {emptyHint && <p className="max-w-[280px] text-[12.5px] text-slate-500">{emptyHint}</p>}
      </div>
    );
  }
  return null;
}

/* ───────────────────────── Dòng danh sách ───────────────────────── */

const KIND_META: Record<DashboardActivityKind, { label: string; tone: Tone; Icon: LucideIcon }> = {
  ASSIGNMENT: { label: "Bài tập", tone: "blue", Icon: FileText },
  QUIZ: { label: "Bài kiểm tra", tone: "violet", Icon: ClipboardCheck },
};

export const activityKindLabel = (kind: DashboardActivityKind) => KIND_META[kind].label;

export function ActivityIcon({ kind }: { kind: DashboardActivityKind }) {
  const meta = KIND_META[kind];
  return (
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONE_BOX[meta.tone]}`}>
      <meta.Icon className="h-[18px] w-[18px]" aria-hidden />
    </span>
  );
}

/** Đường dẫn tới trang bài tập / đề kiểm tra trong khóa học */
export function activityHref(
  audience: "student" | "teacher",
  item: { kind: DashboardActivityKind; id: string; course: { id: string } },
): string {
  return `/${audience}/content/courses/${item.course.id}/${item.kind === "ASSIGNMENT" ? "assignments" : "quizzes"}/${item.id}`;
}

/** Một dòng bấm được trong danh sách của trang tổng quan: biểu tượng · tiêu đề + dòng phụ · phần bên phải */
export function RowLink({
  href,
  leading,
  title,
  subtitle,
  trailing,
}: {
  href: string;
  leading: React.ReactNode;
  title: string;
  subtitle: React.ReactNode;
  trailing?: React.ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 transition hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none"
      >
        {leading}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-slate-800" title={title}>
            {title}
          </span>
          <span className="mt-0.5 block truncate text-[12.5px] text-slate-500">{subtitle}</span>
        </span>
        {trailing && <span className="shrink-0">{trailing}</span>}
      </Link>
    </li>
  );
}

/** Huy hiệu nhỏ; `urgent` → đỏ (sắp / quá hạn), còn lại xám */
export function Badge({ children, tone = "slate" }: { children: React.ReactNode; tone?: Tone }) {
  const cls: Record<Tone, string> = {
    blue: "bg-blue-50 text-blue-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    violet: "bg-violet-50 text-violet-700",
    rose: "bg-rose-50 text-rose-600",
    slate: "bg-slate-100 text-slate-600",
  };
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${cls[tone]}`}>
      {children}
    </span>
  );
}

/* ───────────────────────── Lịch sắp tới ───────────────────────── */

/** Sự kiện / việc cần làm trong vài ngày tới (hạn bài tập, đề kiểm tra đã có danh sách riêng) */
export function EventsCard({
  audience,
  events,
  loading,
  error,
  onRetry,
}: {
  audience: "student" | "teacher";
  events: DashboardEvent[];
  loading: boolean;
  error?: string;
  onRetry?: () => void;
}) {
  const now = new Date();
  return (
    <DashboardCard title="Lịch sắp tới" actionHref={`/${audience}/schedule`} actionLabel="Mở lịch">
      <PanelState
        loading={loading}
        error={error}
        empty={events.length === 0}
        emptyTitle="Không có sự kiện nào trong 7 ngày tới"
        onRetry={onRetry}
      />
      {!loading && !error && events.length > 0 && (
        <ul>
          {events.map((ev) => (
            <RowLink
              key={ev.id}
              href={`/${audience}/schedule?event=${ev.id}`}
              leading={
                <span
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONE_BOX[ev.itemType === "TASK" ? "emerald" : "amber"]}`}
                >
                  {ev.itemType === "TASK" ? (
                    <CheckSquare className="h-[18px] w-[18px]" aria-hidden />
                  ) : (
                    <CalendarDays className="h-[18px] w-[18px]" aria-hidden />
                  )}
                </span>
              }
              title={ev.title}
              subtitle={
                <>
                  {eventTimeLabel(ev.startAt, now)}
                  {ev.course ? ` · ${ev.course.courseCode}` : ev.scope === "PERSONAL" ? " · Cá nhân" : ""}
                </>
              }
            />
          ))}
        </ul>
      )}
    </DashboardCard>
  );
}
