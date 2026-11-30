"use client";

import { useState } from "react";
import QuestionContent from "@/components/content/QuestionContent";
import { Button, Dialog, useConfirm } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { formatQuizApiError, regradeQuizQuestion } from "@/lib/api/quiz-api";
import { useI18n } from "@/lib/i18n";
import type { QuizQuestionDto, RegradeMode } from "@/lib/types/quiz";

/** Chấm lại một câu của đề đã có lượt làm: đổi đáp án / cho điểm tất cả / bỏ câu (CS-11) */
export default function QuizRegradeDialog({
  courseId,
  quizId,
  question,
  onClose,
  onDone,
}: {
  courseId: string;
  quizId: string;
  question: QuizQuestionDto;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const snapshot = question.questionSnapshot;
  const [mode, setMode] = useState<RegradeMode>("CHANGE_ANSWER");
  const [correct, setCorrect] = useState<string[]>(() => snapshot.choices.filter((c) => c.isCorrect).map((c) => c.id));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const single = snapshot.questionType === "SINGLE";
  const choices = [...snapshot.choices].sort((a, b) => a.orderIndex - b.orderIndex);

  const regradeOptions: { value: RegradeMode; label: string; hint: string }[] = [
    { value: "CHANGE_ANSWER", label: t("quizView.regradeChangeAnswerLabel"), hint: t("quizView.regradeChangeAnswerHint") },
    { value: "CREDIT_ALL", label: t("quizView.regradeCreditAllLabel"), hint: t("quizView.regradeCreditAllHint") },
    { value: "DROP", label: t("quizView.regradeDropLabel"), hint: t("quizView.regradeDropHint") },
  ];

  const toggle = (id: string) =>
    setCorrect((prev) => (single ? [id] : prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    const label = regradeOptions.find((o) => o.value === mode)!.label.toLocaleLowerCase(locale);
    const ok = await confirm({
      title: t("quizView.regradeConfirmTitle"),
      message: t("quizView.regradeConfirmMsg", { mode: label }),
      confirmText: t("quizView.regradeConfirmBtn"),
      tone: "warning",
    });
    if (!ok) return;
    setSaving(true);
    try {
      const result = await regradeQuizQuestion(courseId, quizId, question.id, {
        mode,
        ...(mode === "CHANGE_ANSWER" ? { correctChoiceIds: correct } : {}),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      });
      toast.success(
        t("quizView.regradedToast"),
        `${t("quizView.regradedDesc", { regraded: result.regradedAttempts, changed: result.changedAttempts })}${
          result.manualGradesKept ? t("quizView.regradedManualKeptSuffix", { kept: result.manualGradesKept }) : ""
        }.`,
      );
      onDone();
    } catch (err) {
      toast.error(t("quizView.regradeFailedToast"), formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      title={t("quizView.regradeModalTitle", { index: question.orderIndex })}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button loading={saving} disabled={mode === "CHANGE_ANSWER" && correct.length === 0} onClick={submit}>
            {t("quizView.regradeConfirmBtn")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-[13.5px]">
        <QuestionContent content={snapshot.content} className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700" />
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold text-slate-800">{t("quizView.regradeModeLegend")}</legend>
          {regradeOptions.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-start gap-2 rounded-lg border border-line px-3 py-2 font-semibold text-slate-800 hover:bg-slate-50">
              <input type="radio" name="regrade-mode" className="mt-1" checked={mode === o.value} onChange={() => setMode(o.value)} />
              <span className="flex flex-col">
                {o.label}
                <span className="text-[12.5px] font-normal text-muted">{o.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {mode === "CHANGE_ANSWER" && (
          <fieldset className="space-y-1.5">
            <legend className="mb-1 font-semibold text-slate-800">
              {t("quizView.newCorrectAnswerLegend")} {single ? t("quizView.selectOneHint") : t("quizView.selectMultiHint")}
            </legend>
            {choices.map((c, i) => (
              <label key={c.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50">
                <input
                  type={single ? "radio" : "checkbox"}
                  name="regrade-correct"
                  className="mt-1"
                  checked={correct.includes(c.id)}
                  onChange={() => toggle(c.id)}
                />
                <span className="text-slate-700">
                  <b className="mr-1">{String.fromCharCode(65 + i)}.</b>
                  {c.content}
                  {c.isCorrect && <span className="ml-1.5 text-[11.5px] font-semibold text-success">{t("quizView.currentCorrectTag")}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <label className="block">
          <span className="mb-1 block font-semibold text-slate-800">{t("quizView.noteOptionalField")}</span>
          <input
            value={reason}
            maxLength={200}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("quizView.regradeNotePlaceholder")}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-brand focus-visible:ring-4 focus-visible:ring-brand-soft"
          />
        </label>
        <p className="text-[12px] text-muted">{t("quizView.regradeBankHint")}</p>
      </div>
    </Dialog>
  );
}
