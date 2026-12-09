"use client";

import { useState } from "react";
import Link from "next/link";
import { Award, BookOpen, CheckCircle2, ChevronDown, ChevronRight, EyeOff } from "lucide-react";
import AccessDenied from "@/app/components/common/AccessDenied";
import { ActivityIcon, activityKindLabel, Badge, PanelState, StatTile } from "@/app/components/dashboard/dashboard-ui";
import { fetchStudentGrades, type StudentCourseGrades } from "@/lib/api/dashboard-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { dateLabel, scoreLabel, usePageData } from "@/lib/dashboard/use-dashboard";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

function CourseGradesCard({ c }: { c: StudentCourseGrades }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const status =
    c.course.status === "ACTIVE"
      ? null
      : c.course.status === "CLOSED"
        ? t("courseStatus.CLOSED")
        : t("courseStatus.ARCHIVED");

  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-4 text-left sm:p-5"
      >
        {open ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 text-[15px] font-bold text-slate-900 sm:truncate">{c.course.name}</span>
            {status && <Badge>{status}</Badge>}
          </span>
          <span className="mt-0.5 block text-[12.5px] text-slate-500">
            {t("studentGrades.gradedRatio", {
              graded: c.gradedCount,
              total: c.itemCount,
              assignWeight: scoreLabel(c.assignmentWeight),
              quizWeight: scoreLabel(c.quizWeight),
            })}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block text-[20px] font-extrabold tabular-nums text-slate-900">
            {c.finalScore !== null ? scoreLabel(c.finalScore) : "—"}
            <span className="text-[12.5px] font-medium text-slate-600"> /10</span>
          </span>
          <span className="block max-w-[8.5rem] text-balance text-[11.5px] text-slate-600 sm:max-w-none">
            {c.weightNormalized ? t("studentGrades.finalNormalized") : t("studentGrades.finalLabel")}
          </span>
        </span>
      </button>
      {open && (
        <div className="border-t border-slate-100 px-4 pb-4 sm:px-5">
          <div className="flex flex-wrap gap-x-6 gap-y-1 py-3 text-[12.5px] text-slate-600">
            <span>
              {t("studentGrades.assignmentAvg")} <b>{c.assignmentAvg !== null ? `${scoreLabel(c.assignmentAvg)}/10` : "—"}</b>
            </span>
            <span>
              {t("studentGrades.quizAvg")} <b>{c.quizAvg !== null ? `${scoreLabel(c.quizAvg)}/10` : "—"}</b>
            </span>
            <Link href={`/student/content/courses/${c.course.id}?tab=grades`} className="font-semibold text-brand hover:underline">
              {t("studentGrades.viewInCourse")}
            </Link>
          </div>
          {c.items.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-slate-500">{t("studentGrades.noGradeItems")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {c.items.map((item) => (
                <li key={item.gradeItemId} className="flex items-center gap-3 py-2.5">
                  <ActivityIcon kind={item.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-slate-800" title={item.title}>
                      {item.title}
                    </span>
                    <span className="block text-[12px] text-slate-500">
                      {activityKindLabel(item.kind)} · {t("studentGrades.duePrefix", { date: dateLabel(item.dueAt) })}
                      {item.gradedAt && ` · ${t("studentGrades.gradedDatePrefix", { date: dateLabel(item.gradedAt) })}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    {item.pendingRelease ? (
                      <span
                        className="inline-flex items-center gap-1 text-[12.5px] text-slate-500"
                        title={t("studentGrades.unreleasedTooltip")}
                      >
                        <EyeOff className="h-3.5 w-3.5" aria-hidden /> {t("studentGrades.unreleasedLabel")}
                      </span>
                    ) : item.score !== null ? (
                      <>
                        <span className="block text-[15px] font-extrabold tabular-nums text-emerald-700">
                          {scoreLabel(item.score)}
                          <span className="text-[12px] font-medium text-slate-600"> / {scoreLabel(item.maxScore)}</span>
                        </span>
                        <span className="block text-[11.5px] text-slate-600">{scoreLabel(item.scoreOn10 ?? "0")}/10</span>
                      </>
                    ) : (
                      <span className="text-[12.5px] text-slate-600">{t("studentGrades.noScoreYet")}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export default function StudentGradesPage() {
  const { t } = useI18n();
  usePageTitle([t("studentGrades.pageTitle")]);
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = usePageData(fetchStudentGrades);
  const q = search.trim().toLowerCase();
  const courses = (data?.courses ?? []).filter(
    (c) => !q || c.course.name.toLowerCase().includes(q),
  );
  const errorMessage = error ? (error as Error).message || t("studentGrades.loadFailed") : "";
  const gradedTotal = (data?.courses ?? []).reduce((s, c) => s + c.gradedCount, 0);

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "grades",
    searchPlaceholder: t("studentGrades.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  return (
    <>
      <div className="mb-5">
        <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">{t("studentGrades.pageTitle")}</h1>
        <p className="mt-1 text-[13.5px] text-slate-500">
          {t("studentGrades.subtitle")}
        </p>
      </div>

      {isForbiddenError(error) ? (
        <AccessDenied variant="inline" message={errorMessage} backHref="/student" backLabel={t("common.backToOverview")} />
      ) : (
        <>
          {/* 3 ô thống kê: lấp đủ hàng ở màn rộng (lưới 4 cột chung bị hụt một ô); màn hẹp ô điểm TB chiếm cả hàng */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 [&>*:first-child]:col-span-2 sm:[&>*:first-child]:col-span-1">
            <StatTile
              icon={Award}
              tone="emerald"
              value={data?.averageScore != null ? scoreLabel(data.averageScore) : "—"}
              label={t("studentGrades.statAvgFinal")}
              hint={
                data
                  ? data.averageCourseCount > 0
                    ? t("studentGrades.avgCourseCountHint", { count: data.averageCourseCount })
                    : t("studentGrades.noScoredCoursesHint")
                  : undefined
              }
              loading={loading}
            />
            <StatTile icon={BookOpen} tone="blue" value={data?.courses.length ?? 0} label={t("studentGrades.statCourses")} loading={loading} />
            <StatTile icon={CheckCircle2} tone="violet" value={gradedTotal} label={t("studentGrades.statGradedItems")} loading={loading} />
          </div>
          <div className="mt-5 space-y-3">
            {(loading || error || courses.length === 0) && (
              <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
                <PanelState
                  loading={loading}
                  error={errorMessage}
                  empty={courses.length === 0}
                  emptyTitle={q ? t("studentGrades.emptyFiltered") : t("studentGrades.emptyAll")}
                  onRetry={reload}
                />
              </div>
            )}
            {!loading && !error && courses.map((c) => <CourseGradesCard key={c.course.id} c={c} />)}
          </div>
        </>
      )}
    </>
  );
}
