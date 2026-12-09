"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckSquare, Clock, Eye, Search, UserCog, Users } from "lucide-react";
import { Pagination } from "@/components/ui";
import { fetchQuizAttempts, type QuizAttemptListQuery } from "@/lib/api/quiz-api";
import { formatScore } from "@/lib/format-number";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { scoreToneClass } from "@/lib/quiz-utils";
import type { AttemptListFilter, QuizDto, TeacherAttemptListResponse, TeacherAttemptRowDto } from "@/lib/types/quiz";
import { Badge, Card, PAGE_SIZE, StatTile } from "../shared";

/** Chờ người dùng ngừng gõ rồi mới tìm ở máy chủ */
const SEARCH_DEBOUNCE_MS = 350;

/**
 * NC-A2 / NC-C4: bảng lượt làm bài của giáo viên — phân trang, lọc, tìm ở máy chủ qua TanStack Query
 * (giữ trang cũ trong lúc tải trang mới). `onServerTime` nhận giờ máy chủ của mỗi lần tải để tính lệch đồng hồ.
 */
export function useTeacherAttempts(courseId: string, quizId: string, enabled: boolean, onServerTime?: (iso: string) => void) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<AttemptListFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // Trang gắn với bộ lọc + từ khóa: đổi lọc / tìm thì tự về trang 1
  const pageKey = `${filter}|${search}`;
  const [pageState, setPageState] = useState({ key: pageKey, page: 1 });
  const page = pageState.key === pageKey ? pageState.page : 1;
  const setPage = (next: number) => setPageState({ key: pageKey, page: next });
  const serverTimeRef = useRef(onServerTime);
  useEffect(() => {
    serverTimeRef.current = onServerTime;
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const params: QuizAttemptListQuery = { page, limit: PAGE_SIZE, filter, search: search || undefined };
  const query = useQuery({
    queryKey: queryKeys.quiz.attempts(quizId, { ...params }),
    queryFn: async ({ signal }) => {
      const data = await fetchQuizAttempts(courseId, quizId, params, signal);
      if (data.serverTime) serverTimeRef.current?.(data.serverTime);
      return data;
    },
    enabled,
    placeholderData: keepPreviousData,
  });

  // Trang hiện tại vượt quá số trang (vd. vừa hủy lượt cuối của trang) → về trang cuối còn dữ liệu
  const totalPages = query.data?.meta.totalPages;
  useEffect(() => {
    if (totalPages === undefined || totalPages < 1 || page <= totalPages) return;
    const timer = window.setTimeout(() => setPageState({ key: pageKey, page: totalPages }), 0);
    return () => window.clearTimeout(timer);
  }, [page, pageKey, totalPages]);

  const invalidate = useCallback(
    () => queryClient.invalidateQueries({ queryKey: queryKeys.quiz.attempts(quizId) }),
    [queryClient, quizId],
  );

  return {
    query,
    filter,
    setFilter,
    searchInput,
    setSearchInput,
    search,
    page,
    setPage,
    /** Tải lại mọi trang / bộ lọc của đề này */
    invalidate,
  };
}

export type TeacherAttemptsState = ReturnType<typeof useTeacherAttempts>;

export default function QuizTeacherAttempts({
  quiz,
  data,
  state,
  isArchived,
  resultHref,
  onHistory,
  onManage,
}: {
  quiz: QuizDto;
  data: TeacherAttemptListResponse;
  state: TeacherAttemptsState;
  isArchived: boolean;
  resultHref: (attemptId: string) => string;
  onHistory: (student: { id: string; fullName: string }) => void;
  onManage: (row: TeacherAttemptRowDto) => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const { summary, items, meta } = data;
  const { filter, setFilter, searchInput, setSearchInput, setPage, query } = state;
  const max = formatScore(quiz.totalMaxScore);
  const filters: { key: AttemptListFilter; label: string; count: number }[] = [
    { key: "all", label: t("quizView.filterAll"), count: summary.enrolled },
    { key: "attempted", label: t("quizView.filterAttempted"), count: summary.attempted },
    { key: "inProgress", label: t("quizView.filterInProgress"), count: summary.inProgress },
    { key: "missing", label: t("quizView.filterMissing"), count: summary.notAttempted },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2">
        <StatTile label={t("quizView.tileStudents")} value={summary.enrolled} tone="slate" />
        <StatTile label={t("quizView.tileAttempted")} value={summary.attempted} tone="emerald" />
        <StatTile label={t("quizView.tileInProgress")} value={summary.inProgress} tone="amber" />
        <StatTile label={t("quizView.tileMissing")} value={summary.notAttempted} tone="red" />
        <StatTile label={t("quizView.tileAverage")} value={summary.averageScore !== null ? formatScore(summary.averageScore) : "—"} tone="violet" />
      </div>

      <Card title={t("quizView.studentResultsCard")} icon={Users}>
        {summary.enrolled === 0 ? (
          <p className="px-5 py-10 text-center text-[13.5px] text-muted">{t("quizView.noStudentsInCourse")}</p>
        ) : (
          <div className="overflow-x-auto" aria-busy={query.isFetching || undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("quizView.filterGroupAria")}>
                {filters.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={filter === f.key}
                    onClick={() => setFilter(f.key)}
                    className={`rounded-full px-3 py-1 text-[12.5px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft ${
                      filter === f.key ? "bg-brand text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label} <span className={filter === f.key ? "text-blue-50" : "text-slate-500"}>{f.count}</span>
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  aria-label={t("quizView.searchStudentsLabel")}
                  placeholder={t("quizView.searchStudentsPlaceholder")}
                  maxLength={100}
                  className="h-9 w-full rounded-lg border border-slate-200 pl-8 pr-3 text-[13px] outline-none focus:border-brand focus-visible:ring-4 focus-visible:ring-brand-soft"
                />
              </div>
            </div>
            <table className="w-full min-w-[1000px] text-left text-[13px]">
              <caption className="sr-only">{t("quizView.studentResultsCard")}</caption>
              <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-semibold">{t("quizView.colStudent")}</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colStatus")}</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colAttemptCount")}</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colBest")}</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colLatest")}</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colGradebookScore")}</th>
                  <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colAttemptsList")}</th>
                  <th scope="col" className="px-5 py-2.5 text-center font-semibold">{t("quizView.colException")}</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 transition-opacity ${query.isPlaceholderData ? "opacity-60" : ""}`}>
                {items.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-[13px] text-slate-500">
                      {t("quizView.noStudentsInFilter")}
                    </td>
                  </tr>
                )}
                {items.map((r) => (
                  <tr key={r.student.id} className={`align-middle ${r.inProgress ? "bg-warning-soft/40" : ""}`}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
                        <img src={r.student.avatarUrl || "/images/student.webp"} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200" />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-slate-800">{r.student.fullName}</span>
                          <span className="block truncate text-[11.5px] text-muted">{r.student.email}</span>
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      {r.inProgress ? (
                        <Badge tone="warning" fixed>
                          <Clock className="h-3.5 w-3.5" aria-hidden /> {t("quizView.badgeInProgress")}
                        </Badge>
                      ) : r.attemptCount > 0 ? (
                        <Badge tone="success" fixed>
                          <CheckSquare className="h-3.5 w-3.5" aria-hidden /> {t("quizView.badgeAttempted")}
                        </Badge>
                      ) : (
                        <Badge tone={data.window.isPastDue ? "danger" : "neutral"} fixed>
                          {data.window.isPastDue ? <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> : <Clock className="h-3.5 w-3.5" aria-hidden />}
                          {data.window.isPastDue ? t("quizView.badgeMissingOverdue") : t("quizView.badgeMissing")}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-center text-slate-700">
                      {r.attemptCount}/{quiz.maxAttempts + (r.override?.extraAttempts ?? 0)}
                    </td>
                    <td className={`px-3 py-3 text-center font-semibold ${scoreToneClass(r.bestScore, quiz.totalMaxScore)}`}>
                      {r.bestScore !== null ? `${formatScore(r.bestScore)}/${max}` : "—"}
                    </td>
                    <td className={`px-3 py-3 text-center font-semibold ${scoreToneClass(r.latestScore, quiz.totalMaxScore)}`}>
                      {r.latestScore !== null ? `${formatScore(r.latestScore)}/${max}` : "—"}
                    </td>
                    <td className={`px-3 py-3 text-center font-bold ${scoreToneClass(r.gradeScore, quiz.totalMaxScore)}`}>
                      {r.gradeScore !== null && quiz.gradeItemId ? (
                        <button
                          type="button"
                          onClick={() => onHistory({ id: r.student.id, fullName: r.student.fullName })}
                          title={r.gradeOverridden ? t("quizView.overriddenHistoryTitle") : t("quizView.viewHistoryTitle")}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 underline decoration-dotted decoration-slate-300 underline-offset-4 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
                        >
                          {r.gradeOverridden && (
                            <>
                              <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />
                              <span className="sr-only">{t("quizView.overriddenSr")}</span>
                            </>
                          )}
                          {formatScore(r.gradeScore)}/{max}
                        </button>
                      ) : r.gradeScore !== null ? (
                        `${formatScore(r.gradeScore)}/${max}`
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-5 py-3 text-center">
                      {r.attempts.length ? (
                        <div className="inline-flex flex-wrap justify-center gap-1">
                          {r.attempts.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              disabled={a.status === "IN_PROGRESS"}
                              onClick={() => router.push(resultHref(a.id))}
                              title={
                                a.status === "IN_PROGRESS"
                                  ? t("quizView.badgeInProgress")
                                  : t("quizView.attemptScoreTitle", { num: a.attemptNumber, score: formatScore(a.totalScore), max })
                              }
                              aria-label={
                                a.status === "IN_PROGRESS"
                                  ? `${t("quizView.colAttempt")} ${a.attemptNumber}: ${t("quizView.badgeInProgress")}`
                                  : t("quizView.attemptScoreTitle", { num: a.attemptNumber, score: formatScore(a.totalScore), max })
                              }
                              className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-[12px] font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50 ${
                                a.status === "IN_PROGRESS"
                                  ? "border-warning/30 bg-warning-soft text-warning"
                                  : "border-brand/40 bg-white text-brand hover:bg-brand-soft"
                              }`}
                            >
                              <Eye className="h-3.5 w-3.5" aria-hidden /> {a.attemptNumber}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-center">
                      <button
                        type="button"
                        disabled={isArchived}
                        onClick={() => onManage(r)}
                        title={t("quizView.exceptionBtnTitle")}
                        className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50 ${
                          r.override ? "border-brand bg-brand-soft text-brand" : "border-line bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <UserCog className="h-3.5 w-3.5" aria-hidden /> {r.override ? t("quizView.exceptionGranted") : t("quizView.exceptionManage")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {summary.overriddenCount > 0 && (
              <p className="flex items-center gap-1.5 border-t border-slate-100 px-5 py-2.5 text-[12px] text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-warning" aria-hidden /> {t("quizView.overriddenLegend")}
              </p>
            )}
            <Pagination meta={meta} onPageChange={setPage} disabled={query.isFetching} className="border-t border-slate-100 px-5 py-3" />
          </div>
        )}
      </Card>
    </>
  );
}
