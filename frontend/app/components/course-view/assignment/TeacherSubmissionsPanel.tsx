"use client";

import { useId } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus, Eye, Paperclip, PencilLine, Search, Users } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { SubmissionDto, SubmissionFileDto, SubmissionListFilter, TeacherSubmissionRow } from "@/lib/types/submission";
import { formatDateTime, formatScore, timeRemainingLabel } from "@/lib/assignment-utils";
import { Pagination, Spinner, cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Card, StatTile, StateBadge } from "./assignment-ui";
import type { RowStudent } from "./AssignmentDialogs";
import type { SubmissionListState } from "./use-submission-list";

type OverrideValue = { dueAt: string | null; cutoffAt: string | null };

export interface TeacherSubmissionsActions {
  onViewWork: (s: SubmissionDto) => void;
  onPreviewFile: (f: SubmissionFileDto) => void;
  onHistory: (student: RowStudent, submissionId: string | null) => void;
  onManualGrade: (student: RowStudent) => void;
  onOverride: (student: RowStudent, current: OverrideValue | null) => void;
}

/**
 * Bảng bài nộp theo học viên của giáo viên (NC-A2): số liệu cả lớp từ `summary`, lọc / tìm / phân trang ở máy chủ.
 */
export default function TeacherSubmissionsPanel({
  assignment,
  gradeHref,
  isArchived,
  now,
  list,
  actions,
}: {
  assignment: AssignmentDto;
  gradeHref: (submissionId: string) => string;
  isArchived: boolean;
  now: number;
  list: SubmissionListState;
  actions: TeacherSubmissionsActions;
}) {
  const { t } = useI18n();
  const searchId = useId();
  const { data, isFetching, isError, error } = list.query;
  if (!data) {
    return isError ? (
      <p role="alert" className="rounded-xl border border-red-200 bg-danger-soft p-5 text-[13.5px] text-danger">
        {(error as Error)?.message || t("assignmentView.listLoadFailed")}
      </p>
    ) : (
      <div className="grid place-items-center rounded-2xl bg-white py-12">
        <Spinner label={t("assignmentView.loadingSubmissions")} />
      </div>
    );
  }

  const { summary, items, meta, window: listWindow } = data;
  const filters: { key: SubmissionListFilter; label: string; count: number }[] = [
    { key: "all", label: t("assignmentView.filterAll"), count: summary.enrolled },
    { key: "ungraded", label: t("assignmentView.filterUngraded"), count: summary.ungraded },
    { key: "graded", label: t("assignmentView.filterGraded"), count: summary.graded },
    { key: "late", label: t("assignmentView.filterLate"), count: summary.late },
    { key: "missing", label: t("assignmentView.filterMissing"), count: summary.notSubmitted },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2">
        <StatTile label={t("assignmentView.tileStudents")} value={summary.enrolled} tone="slate" />
        <StatTile label={t("assignmentView.tileSubmitted")} value={summary.submitted} tone="emerald" />
        <StatTile label={t("assignmentView.tileLate")} value={summary.late} tone="amber" />
        <StatTile label={t("assignmentView.tileMissing")} value={summary.notSubmitted} tone="red" />
        <StatTile label={t("assignmentView.tileGraded")} value={summary.graded} tone="sky" />
      </div>

      <Card title={t("assignmentView.studentSubmissionsCard")} icon={Users}>
        {summary.enrolled === 0 ? (
          <p className="px-5 py-10 text-center text-[13.5px] text-muted">{t("assignmentView.noStudentsInCourse")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-2.5">
              <div role="group" aria-label={t("assignmentView.filterGroupLabel")} className="flex flex-wrap gap-1.5">
                {filters.map((f) => {
                  const active = list.filter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => list.setFilter(f.key)}
                      className={cn(
                        "rounded-full px-3 py-1 text-[12.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft",
                        active ? "bg-brand text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                      )}
                    >
                      {f.label} <span className={active ? "text-blue-50" : "text-slate-500"}>{f.count}</span>
                    </button>
                  );
                })}
              </div>
              <div className="relative ml-auto w-full sm:w-64">
                <label htmlFor={searchId} className="sr-only">
                  {t("assignmentView.searchStudentsLabel")}
                </label>
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  id={searchId}
                  type="search"
                  value={list.searchInput}
                  onChange={(e) => list.setSearchInput(e.target.value)}
                  placeholder={t("assignmentView.searchStudentsPlaceholder")}
                  maxLength={100}
                  className="h-9 w-full rounded-lg border border-slate-300 pl-8 pr-3 text-[13px] focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-soft"
                />
              </div>
            </div>
            <div className={cn("overflow-x-auto transition-opacity", isFetching && "opacity-70")} aria-busy={isFetching || undefined}>
              <table className="w-full min-w-[860px] text-left text-[13px]">
                <caption className="sr-only">{t("assignmentView.studentSubmissionsCard")}</caption>
                <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 font-semibold">{t("assignmentView.colStudent")}</th>
                    <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colStatus")}</th>
                    <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colSubmittedAt")}</th>
                    <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colWork")}</th>
                    <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colScore")}</th>
                    <th scope="col" className="px-5 py-2.5 text-center font-semibold">{t("assignmentView.colGrading")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[13px] text-slate-500">
                        {t("assignmentView.noStudentsInFilter")}
                      </td>
                    </tr>
                  )}
                  {items.map((row) => (
                    <SubmissionRow
                      key={row.student.id}
                      row={row}
                      assignment={assignment}
                      isPastDueDefault={listWindow.isPastDue}
                      gradeHref={gradeHref}
                      isArchived={isArchived}
                      now={now}
                      actions={actions}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination meta={meta} onPageChange={list.setPage} disabled={isFetching} className="border-t border-slate-100 px-5 py-3" />
          </>
        )}
      </Card>
    </>
  );
}

function SubmissionRow({
  row,
  assignment,
  isPastDueDefault,
  gradeHref,
  isArchived,
  now,
  actions,
}: {
  row: TeacherSubmissionRow;
  assignment: AssignmentDto;
  isPastDueDefault: boolean;
  gradeHref: (submissionId: string) => string;
  isArchived: boolean;
  now: number;
  actions: TeacherSubmissionsActions;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { student, submission: s, grade: g, override, isPastDue } = row;
  const lateBy = s?.isLate ? timeRemainingLabel(override?.dueAt ?? assignment.dueAt, s, now) : null;
  const scoreText = g ? `${formatScore(g.score)}/${formatScore(assignment.maxScore)}` : "—";

  return (
    <tr className={cn("align-middle", s?.isLate && "bg-amber-50/40")}>
      <td className="px-5 py-3">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
          <img src={student.avatarUrl || "/images/student.webp"} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200" />
          <span className="min-w-0">
            <span className="block truncate font-semibold text-slate-800">{student.fullName}</span>
            <span className="block truncate text-[11.5px] text-muted">{student.email}</span>
            {override && (
              <span className="mt-0.5 block truncate text-[11.5px] font-semibold text-sky-700">
                {t("assignmentView.personalDueLine", { due: formatDateTime(override.dueAt ?? assignment.dueAt) })}
                {override.cutoffAt ? t("assignmentView.personalCutoffSuffix", { cutoff: formatDateTime(override.cutoffAt) }) : ""}
              </span>
            )}
          </span>
        </div>
      </td>
      <td className="px-3 py-3 text-center">
        <StateBadge submission={s} isPastDue={isPastDue ?? isPastDueDefault} fixed />
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">
        {s ? (
          <>
            {formatDateTime(s.submittedAt)}
            {lateBy && <span className="block text-[11.5px] font-semibold text-danger">{lateBy.text}</span>}
            {s.firstSubmittedAt && s.firstSubmittedAt !== s.submittedAt && (
              <span className="block text-[11.5px] text-slate-500">
                {t("assignmentView.firstSubmittedInline", { date: formatDateTime(s.firstSubmittedAt) })}
              </span>
            )}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-3 py-3 text-center">
        {s ? (
          <div className="inline-flex flex-col items-stretch gap-1.5">
            {s.content && (
              <button
                type="button"
                onClick={() => actions.onViewWork(s)}
                className="inline-flex h-8 w-[176px] items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden /> {t("assignmentView.viewWorkBtn")}
              </button>
            )}
            {s.file && (
              <button
                type="button"
                onClick={() => s.file && actions.onPreviewFile(s.file)}
                title={s.file.fileName}
                className="inline-flex h-8 w-[176px] items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-brand-soft px-2.5 text-[12px] font-semibold text-brand hover:bg-blue-50"
              >
                <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{s.file.fileName}</span>
              </button>
            )}
          </div>
        ) : (
          <span className="text-slate-500">—</span>
        )}
      </td>
      <td className="px-3 py-3 text-center font-semibold text-slate-800">
        {g && assignment.gradeItemId ? (
          <button
            type="button"
            onClick={() => actions.onHistory(student, s?.id ?? null)}
            title={t("assignmentView.viewGradeHistoryTitle")}
            className="rounded-md px-1.5 py-0.5 underline decoration-dotted decoration-slate-300 underline-offset-4 transition hover:bg-slate-100"
          >
            {scoreText}
          </button>
        ) : (
          scoreText
        )}
      </td>
      <td className="px-5 py-3 text-center">
        {s ? (
          <button
            type="button"
            onClick={() => router.push(gradeHref(s.id))}
            className={cn(
              "inline-flex h-9 w-[124px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[12.5px] font-semibold transition",
              s.status === "GRADED" ? "border border-brand/40 bg-white text-brand hover:bg-brand-soft" : "bg-brand text-white hover:bg-brand-hover",
            )}
          >
            <PencilLine className="h-3.5 w-3.5" aria-hidden />{" "}
            {s.status === "GRADED" ? t("assignmentView.editScoreBtn") : t("assignmentView.gradeNowBtn")}
          </button>
        ) : !g && assignment.gradeItemId && assignment.status !== "DRAFT" && !isArchived ? (
          <button
            type="button"
            onClick={() => actions.onManualGrade(student)}
            className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <PencilLine className="h-3.5 w-3.5" aria-hidden /> {t("assignmentView.enterScoreBtn")}
          </button>
        ) : (
          <span className="text-slate-500">—</span>
        )}
        {!isArchived && assignment.status !== "CLOSED" && (
          <button
            type="button"
            onClick={() => actions.onOverride(student, override ?? null)}
            className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline"
          >
            <CalendarPlus className="h-3.5 w-3.5" aria-hidden /> {override ? t("assignmentView.editOverrideLink") : t("assignmentView.addOverrideLink")}
          </button>
        )}
      </td>
    </tr>
  );
}
