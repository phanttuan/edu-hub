"use client";

import { useId, useState } from "react";
import { AlertCircle, CheckCircle2, ListChecks, Plus, Search, Trash2 } from "lucide-react";
import QuestionContent from "@/components/content/QuestionContent";
import { Pagination, Spinner, cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { QuizSkill } from "../QuizLearningTools";
import type { FieldErrors } from "./editor-shared";
import NewQuestionForm from "./NewQuestionForm";
import type { QuizEditor } from "./useQuizEditor";

/** Tab "Câu hỏi" của trình soạn đề: câu hỏi đã chọn (điểm từng câu), tạo nhanh câu hỏi, chọn từ ngân hàng */
export default function QuizQuestionsTab({ courseId, quiz, errors }: { courseId: string; quiz: QuizEditor; errors: FieldErrors }) {
  const { t } = useI18n();
  const id = useId();
  const [newOpen, setNewOpen] = useState(false);
  const locked = quiz.questionsLocked;
  const total = quiz.scoreTotal;

  return (
    <div className="space-y-5 px-6 py-5">
      {(errors.questions || errors.scores) && (
        <p role="alert" className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[13px] font-medium text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
          {errors.questions || errors.scores}
        </p>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[15px] font-bold text-slate-900">{t("lessonEditor.questionsInQuizHeading", { count: quiz.chosen.length })}</p>
          <p className="mt-0.5 text-[13px] text-slate-600">
            {t("lessonEditor.totalScoreText")}{" "}
            <span className="font-semibold text-slate-700">{Number.isInteger(total) ? total : total.toFixed(2)}</span>
          </p>
        </div>
        <button
          type="button"
          disabled={locked}
          onClick={() => setNewOpen(true)}
          className="flex items-center gap-1.5 rounded-lg border border-brand bg-brand-soft px-3.5 py-2 text-[13.5px] font-semibold text-brand hover:bg-brand-soft/70 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden /> {t("lessonEditor.newQuestionBtn")}
        </button>
      </div>

      {quiz.chosen.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-10 text-center">
          <ListChecks className="mx-auto h-8 w-8 text-slate-400" aria-hidden />
          <p className="mt-2 text-[14px] font-semibold text-slate-700">{t("lessonEditor.emptyQuizQuestionsTitle")}</p>
          <p className="mt-1 text-[13px] text-slate-600">{t("lessonEditor.emptyQuizQuestionsHint")}</p>
        </div>
      ) : (
        <ol className="space-y-3">
          {quiz.chosen.map((question, index) => (
            <li key={question.questionId} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-[12.5px] font-bold text-slate-600">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <QuestionContent content={question.content} className="text-[14px] font-semibold text-slate-900" />
                  <p className="mt-0.5 text-[12px] font-medium text-slate-600">
                    {question.questionType === "MULTIPLE" ? t("lessonEditor.multipleCorrect") : t("lessonEditor.singleCorrect")}
                  </p>
                  <ul className="mt-2 space-y-1">
                    {question.choices.map((choice, choiceIndex) => (
                      <li key={`${question.questionId}-${choiceIndex}`} className="flex items-start gap-1.5 text-[13px] text-slate-600">
                        {choice.isCorrect ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                        ) : (
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden />
                        )}
                        <span className={choice.isCorrect ? "font-medium text-slate-800" : ""}>{choice.content}</span>
                        {choice.isCorrect && (
                          <span className="ml-1 rounded bg-success-soft px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700">
                            {t("lessonEditor.correctBadge")}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                  {quiz.editDraft && question.quizQuestionId && (
                    <QuizSkill
                      courseId={courseId}
                      questionId={question.quizQuestionId}
                      skill={question.skill}
                      catalog={quiz.skillCatalog}
                      onSaved={(name) => quiz.onSkillSaved(question.questionId, name)}
                    />
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <label htmlFor={`${id}-score-${index}`} className="text-[12px] font-medium text-slate-600">
                    {t("lessonEditor.scoreInputLabel")}
                  </label>
                  <input
                    id={`${id}-score-${index}`}
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={question.maxScore}
                    disabled={locked}
                    onChange={(e) => quiz.updateScore(question.questionId, e.target.value)}
                    onBlur={() => quiz.normalizeScore(question.questionId)}
                    className="h-9 w-20 rounded-lg border border-slate-300 px-2 text-[13px] text-slate-800 outline-none focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => quiz.removeQuestion(question)}
                    aria-label={t("lessonEditor.removeFromQuizTitle")}
                    title={t("lessonEditor.removeFromQuizTitle")}
                    className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:bg-danger-soft hover:text-red-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {newOpen && (
        <NewQuestionForm
          bankSets={quiz.bankSets}
          defaultSetId={quiz.bankSetFilter !== "all" && quiz.bankSetFilter !== "unfiled" ? quiz.bankSetFilter : ""}
          onClose={() => setNewOpen(false)}
          onCreated={quiz.onQuestionCreated}
        />
      )}

      <div className="border-t border-slate-200 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[14px] font-bold text-slate-900">{t("lessonEditor.bankHeading")}</p>
          <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row">
            <select
              value={quiz.bankSetFilter}
              onChange={(e) => quiz.setBankSetFilter(e.target.value)}
              aria-label={t("lessonEditor.questionSetLabel")}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-brand"
            >
              <option value="all">{t("lessonEditor.allSets")}</option>
              <option value="unfiled">{t("lessonEditor.unfiledSet")}</option>
              {quiz.bankSets.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name} ({set.questionCount})
                </option>
              ))}
            </select>
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" aria-hidden />
              <input
                type="search"
                value={quiz.bankSearch}
                onChange={(e) => quiz.setBankSearch(e.target.value)}
                aria-label={t("lessonEditor.searchBankPlaceholder")}
                placeholder={t("lessonEditor.searchBankPlaceholder")}
                className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
              />
            </div>
          </div>
        </div>

        <div className="mt-3">
          {quiz.bankLoading ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-6 text-[13px] text-slate-600">
              <Spinner size="sm" /> {t("lessonEditor.loadingBank")}
            </div>
          ) : quiz.filteredBank.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-6 text-center text-[13px] text-slate-600">
              {quiz.bankTotal === 0 && !quiz.bankSearch.trim() && quiz.bankSetFilter === "all"
                ? t("lessonEditor.emptyBank")
                : t("lessonEditor.noBankMatch")}
            </p>
          ) : (
            <>
              <ul className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                {quiz.filteredBank.map((question) => {
                  const chosen = quiz.chosen.some((item) => item.questionId === question.id);
                  return (
                    <li key={question.id} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <QuestionContent content={question.content} className="text-[13.5px] font-medium text-slate-800" />
                        <p className="mt-0.5 text-[12px] text-slate-600">
                          {t("lessonEditor.bankItemMeta", {
                            type: question.questionType === "MULTIPLE" ? t("lessonEditor.qTypeMultiple") : t("lessonEditor.qTypeSingle"),
                            choices: question.choices.length,
                            score: question.defaultScore,
                          })}
                          {question.setName ? ` · ${question.setName}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={locked}
                        aria-pressed={chosen}
                        onClick={() => quiz.toggleBankQuestion(question)}
                        className={cn(
                          "shrink-0 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold disabled:opacity-40",
                          chosen ? "border border-slate-300 bg-white text-slate-600 hover:bg-slate-50" : "bg-brand text-white hover:bg-brand-hover",
                        )}
                      >
                        {chosen ? t("lessonEditor.unselectBtn") : t("lessonEditor.addToQuizBtn")}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {quiz.bankTotalPages > 1 && (
                <div className="mt-3">
                  <Pagination
                    meta={{ page: quiz.bankPage, limit: 20, total: quiz.bankTotal, totalPages: quiz.bankTotalPages }}
                    onPageChange={quiz.setBankPage}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
