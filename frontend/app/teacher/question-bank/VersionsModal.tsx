"use client";

import { useQuery } from "@tanstack/react-query";
import QuestionContent from "@/components/content/QuestionContent";
import { Dialog, Spinner } from "@/components/ui";
import { fetchQuestionVersions } from "@/lib/api/quiz-api";
import { formatDateAndTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import type { QuestionBankQuestionDto } from "@/lib/types/quiz";

/** Lịch sử phiên bản của một câu hỏi (CS-18) */
export default function VersionsModal({ question, onClose }: { question: QuestionBankQuestionDto; onClose: () => void }) {
  const { t } = useI18n();
  const { data: versions, error } = useQuery({
    queryKey: queryKeys.quiz.bankVersions(question.id),
    queryFn: () => fetchQuestionVersions(question.id),
  });

  return (
    <Dialog open onClose={onClose} title={t("questionBank.versionHistoryTitle")} size="lg">
      {error ? (
        <p role="alert" className="text-[13.5px] text-danger">
          {(error instanceof Error && error.message.trim()) || t("questionBank.errLoadVersions")}
        </p>
      ) : !versions ? (
        <div className="flex justify-center py-8">
          <Spinner label={t("questionBank.versionHistoryTitle")} />
        </div>
      ) : (
        <ol className="space-y-3">
          {versions.map((v) => (
            <li key={v.id} className="rounded-xl border border-line p-3">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">v{v.version}</span>
                <span className={`rounded-full px-2 py-0.5 ${v.status === "ACTIVE" ? "bg-success-soft text-success" : "bg-slate-100 text-muted"}`}>
                  {v.status === "ACTIVE" ? t("questionBank.statusActive") : t("questionBank.statusReplacedHidden")}
                </span>
                <span className="text-muted">{formatDateAndTime(v.createdAt)}</span>
                {v.usageCount > 0 && <span className="text-muted">{t("questionBank.versionUsageSuffix", { count: v.usageCount })}</span>}
              </div>
              <QuestionContent content={v.content} className="text-[13.5px] font-semibold text-slate-900" />
              <ul className="mt-1.5 space-y-0.5 text-[13px]">
                {v.choices.map((c, i) => (
                  <li key={c.id} className={c.isCorrect ? "font-semibold text-success" : "text-slate-600"}>
                    {String.fromCharCode(65 + i)}. {c.content}
                    {c.isCorrect && " ✓"}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
