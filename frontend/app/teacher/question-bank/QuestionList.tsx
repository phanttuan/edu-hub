"use client";

import { FileQuestion, History, Pencil, Plus, RotateCcw, Sparkles, Target, Trash2 } from "lucide-react";
import QuestionContent from "@/components/content/QuestionContent";
import { Button, EmptyState, Pagination, SkeletonList } from "@/components/ui";
import { BLOOM_META } from "@/lib/learning-objectives";
import { formatScore } from "@/lib/format-number";
import { useI18n } from "@/lib/i18n";
import type { QuestionBankPage, QuestionBankQuestionDto } from "@/lib/types/quiz";

const iconBtn =
  "grid h-8 w-8 place-items-center rounded-lg border border-line text-slate-500 hover:bg-slate-50 hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft";
const chip = "rounded-full px-2 py-0.5 text-[11.5px] font-semibold";

/** Danh sách một trang câu hỏi + phân trang (NC-A2) */
export default function QuestionList({
  data,
  loading,
  fetching,
  showingHidden,
  filtered,
  onPageChange,
  onCreate,
  onEdit,
  onHide,
  onRestore,
  onShowVersions,
}: {
  data: QuestionBankPage | undefined;
  loading: boolean;
  fetching: boolean;
  showingHidden: boolean;
  /** Đang lọc / tìm kiếm → lời nhắn trạng thái rỗng khác */
  filtered: boolean;
  onPageChange: (page: number) => void;
  onCreate: () => void;
  onEdit: (question: QuestionBankQuestionDto) => void;
  onHide: (question: QuestionBankQuestionDto) => void;
  onRestore: (question: QuestionBankQuestionDto) => void;
  onShowVersions: (question: QuestionBankQuestionDto) => void;
}) {
  const { t } = useI18n();

  if (loading && !data) return <SkeletonList rows={4} label={t("questionBank.loadingQuestions")} />;

  if (!data || data.items.length === 0) {
    return (
      <EmptyState
        icon={FileQuestion}
        title={showingHidden ? t("questionBank.emptyHiddenTitle") : t("questionBank.emptyActiveTitle")}
        description={filtered ? t("questionBank.emptyFilteredSub") : t("questionBank.emptyInitialSub")}
        action={
          <Button icon={Plus} onClick={onCreate}>
            {t("questionBank.createQuestionBtn")}
          </Button>
        }
      />
    );
  }

  return (
    <div aria-busy={fetching || undefined}>
      <ul className={`space-y-3 transition-opacity ${fetching ? "opacity-60" : ""}`}>
        {data.items.map((question) => (
          <li key={question.id} className="rounded-xl border border-line bg-white p-4 transition hover:border-slate-300 hover:shadow-xs">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <QuestionContent content={question.content} className="text-[14px] font-semibold leading-relaxed text-slate-900" />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className={`${chip} bg-brand-soft text-brand`}>
                    {question.questionType === "MULTIPLE" ? t("questionBank.typeMultiple") : t("questionBank.typeSingle")}
                  </span>
                  <span className={`${chip} bg-slate-100 text-slate-600`}>
                    {t("questionBank.pointsBadge", { score: formatScore(question.defaultScore) })}
                  </span>
                  <span className={`${chip} bg-slate-100 text-slate-600`}>v{question.version}</span>
                  <span className={`${chip} bg-slate-100 text-slate-600`}>{t("questionBank.choicesBadge", { count: question.choices.length })}</span>
                  <span className={`${chip} ${question.usageCount > 0 ? "bg-success-soft text-success" : "bg-warning-soft text-amber-700"}`}>
                    {question.usageCount > 0
                      ? t("questionBank.usedInQuizzesBadge", { count: question.usageCount })
                      : t("questionBank.unusedBadge")}
                  </span>
                  {question.sourceLesson && (
                    <span
                      title={t("questionBank.sourceLessonTitle", { title: question.sourceLesson.title })}
                      className={`${chip} inline-flex max-w-[260px] items-center gap-1 bg-slate-100 text-slate-600`}
                    >
                      <Sparkles className="h-3 w-3 shrink-0 text-slate-500" aria-hidden />
                      <span className="truncate">{question.sourceLesson.title}</span>
                    </span>
                  )}
                  {question.objective && (
                    <span
                      title={t("questionBank.objectiveTitle", { content: question.objective.content })}
                      className={`${chip} inline-flex items-center gap-1 ring-1 ring-inset ${BLOOM_META[question.objective.bloomLevel].badge}`}
                    >
                      <Target className="h-3 w-3 shrink-0" aria-hidden />
                      {BLOOM_META[question.objective.bloomLevel].label}
                    </span>
                  )}
                  {question.setName && <span className={`${chip} bg-slate-100 text-slate-700 ring-1 ring-inset ring-line`}>{question.setName}</span>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {question.version > 1 && (
                  <button
                    type="button"
                    onClick={() => onShowVersions(question)}
                    title={t("questionBank.versionHistoryTitle")}
                    aria-label={t("questionBank.versionHistoryTitle")}
                    className={iconBtn}
                  >
                    <History className="h-4 w-4" aria-hidden />
                  </button>
                )}
                {showingHidden ? (
                  <Button variant="secondary" size="sm" icon={RotateCcw} onClick={() => onRestore(question)} title={t("questionBank.restoreQuestionTitle")}>
                    {t("questionBank.restoreBtn")}
                  </Button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onEdit(question)}
                      title={t("questionBank.editQuestionTitle")}
                      aria-label={t("questionBank.editQuestionTitle")}
                      className={iconBtn}
                    >
                      <Pencil className="h-4 w-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => onHide(question)}
                      title={t("questionBank.hideQuestionTitle")}
                      aria-label={t("questionBank.hideQuestionTitle")}
                      className={`${iconBtn} hover:border-red-200 hover:bg-danger-soft hover:text-danger`}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Pagination meta={data.meta} onPageChange={onPageChange} disabled={fetching} className="mt-4" />
    </div>
  );
}
