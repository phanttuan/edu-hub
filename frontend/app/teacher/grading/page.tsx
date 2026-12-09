"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import AccessDenied from "@/app/components/common/AccessDenied";
import { ActivityIcon, activityHref, Badge, PanelState } from "@/app/components/dashboard/dashboard-ui";
import { fetchTeacherGrading, type GradingQueueItem } from "@/lib/api/dashboard-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { dateLabel, dateTimeLabel, usePageData } from "@/lib/dashboard/use-dashboard";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

function GradingRow({ item }: { item: GradingQueueItem }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const assignmentHref = activityHref("teacher", { kind: "ASSIGNMENT", id: item.id, course: item.course });
  return (
    <li className="py-1">
      <div className="flex items-center gap-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? t("gradingQueue.collapseAria", { title: item.title }) : t("gradingQueue.expandAria", { title: item.title })}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <ActivityIcon kind="ASSIGNMENT" />
        {/* Màn hẹp: tiêu đề / thông tin được xuống dòng thay vì bị cắt cụt, nhãn số bài nằm dưới */}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          <Link href={assignmentHref} className="min-w-0 flex-1 hover:text-brand">
            <span className="block text-[14px] font-semibold text-slate-800 sm:truncate" title={item.title}>
              {item.title}
            </span>
            <span className="block text-[12.5px] text-slate-500 sm:truncate">
              {item.course.courseCode} · {item.course.name} · {t("gradingQueue.duePrefix", { time: dateTimeLabel(item.dueAt) })} ·{" "}
              {t("gradingQueue.oldestWaitPrefix", { date: dateLabel(item.oldestSubmittedAt) })}
            </span>
          </Link>
          <span className="flex shrink-0 flex-wrap gap-1.5 sm:justify-end">
            {item.late > 0 && <Badge tone="amber">{t("gradingQueue.lateBadge", { count: item.late })}</Badge>}
            <Badge tone="rose">{t("gradingQueue.pendingBadge", { count: item.pending })}</Badge>
          </span>
        </div>
      </div>
      {open && (
        <ul className="mb-2 ml-11 divide-y divide-slate-100 rounded-xl border border-slate-100">
          {item.submissions.map((s) => (
            <li key={s.id}>
              <Link
                href={`${assignmentHref}/submissions/${s.id}`}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-[13px] hover:bg-slate-50"
              >
                <span className="min-w-0 truncate font-medium text-slate-700">{s.student.fullName}</span>
                <span className="flex shrink-0 items-center gap-2 text-[12px] text-slate-500">
                  {t("gradingQueue.submittedPrefix", { time: dateTimeLabel(s.submittedAt) })}
                  {s.isLate && <Badge tone="amber">{t("gradingQueue.lateShort")}</Badge>}
                  <span className="font-semibold text-brand">{t("gradingQueue.gradeAction")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function TeacherGradingPage() {
  const { t, locale } = useI18n();
  usePageTitle([t("gradingQueue.pageTitle")]);
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const { data, loading, error, reload } = usePageData(fetchTeacherGrading);

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of data?.assignments ?? []) map.set(a.course.id, `${a.course.courseCode} · ${a.course.name}`);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], locale));
  }, [data, locale]);

  const q = search.trim().toLowerCase();
  const items = (data?.assignments ?? []).filter(
    (a) =>
      (courseFilter === "ALL" || a.course.id === courseFilter) &&
      (!q ||
        `${a.title} ${a.course.courseCode} ${a.course.name} ${a.submissions.map((s) => s.student.fullName).join(" ")}`
          .toLowerCase()
          .includes(q)),
  );
  const pending = items.reduce((s, a) => s + a.pending, 0);
  const errorMessage = error ? (error as Error).message || t("gradingQueue.loadFailed") : "";

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "grading",
    searchPlaceholder: t("gradingQueue.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">{t("gradingQueue.pageTitle")}</h1>
          <p className="mt-1 text-[13.5px] text-slate-500">
            {t("gradingQueue.subtitle")}
          </p>
        </div>
        {courses.length > 1 && (
          <label className="flex w-full items-center gap-2 text-[13px] text-slate-600 sm:w-auto">
            <span className="shrink-0 whitespace-nowrap">{t("dashboard.courseFilterLabel")}</span>
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px] sm:max-w-[360px]"
            >
              <option value="ALL">{t("dashboard.allCoursesOption")}</option>
              {courses.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isForbiddenError(error) ? (
        <AccessDenied variant="inline" message={errorMessage} backHref="/teacher" backLabel={t("common.backToOverview")} />
      ) : (
        <section className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5">
          <h2 className="mb-2 flex items-center gap-2 text-[16px] font-extrabold tracking-tight text-slate-900">
            {t("gradingQueue.sectionTitle")}
            {pending > 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-bold tabular-nums text-slate-600">{pending}</span>
            )}
          </h2>
          <PanelState
            loading={loading}
            error={errorMessage}
            empty={items.length === 0}
            emptyTitle={q || courseFilter !== "ALL" ? t("gradingQueue.emptyFiltered") : t("gradingQueue.emptyAll")}
            emptyHint={t("gradingQueue.emptyHint")}
            onRetry={reload}
          />
          {!loading && !error && items.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {items.map((item) => (
                <GradingRow key={item.id} item={item} />
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}
