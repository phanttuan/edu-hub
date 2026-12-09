"use client";

import { useId, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, DateTimeInput, Dialog, useConfirm } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import {
  deleteQuizAttempt,
  deleteQuizOverride,
  formatQuizApiError,
  isAnswersExposedError,
  saveQuizOverride,
} from "@/lib/api/quiz-api";
import { formatDateAndTime } from "@/lib/format-date";
import { formatScore } from "@/lib/format-number";
import { useI18n } from "@/lib/i18n";
import { ATTEMPT_STATUS_LABEL, formatMinutes } from "@/lib/quiz-utils";
import type { AttemptSummaryDto, QuizDto, TeacherAttemptRowDto } from "@/lib/types/quiz";

/** ISO → giá trị ô `datetime-local` theo giờ máy */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Ngoại lệ riêng cho một học viên (thêm lượt / thêm phút / hạn riêng) và hủy lượt làm (CS-15) */
export default function QuizStudentExceptionDialog({
  courseId,
  quiz,
  row,
  onClose,
  onChanged,
}: {
  courseId: string;
  quiz: QuizDto;
  row: TeacherAttemptRowDto;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const idBase = useId();
  const [extraAttempts, setExtraAttempts] = useState(String(row.override?.extraAttempts ?? 0));
  const [extraMinutes, setExtraMinutes] = useState(String(row.override?.extraMinutes ?? 0));
  const [dueAt, setDueAt] = useState(toLocalInput(row.override?.dueAt));
  const [saving, setSaving] = useState(false);

  const confirmExposure = async (action: (acknowledged: boolean) => Promise<unknown>) => {
    try {
      await action(false);
    } catch (err) {
      if (!isAnswersExposedError(err)) throw err;
      const confirmed = await confirm({
        title: t("quizView.exposureConfirmTitle"),
        message: formatQuizApiError(err),
        confirmText: t("quizView.continueAnywayBtn"),
        tone: "warning",
      });
      if (!confirmed) return false;
      await action(true);
    }
    return true;
  };

  const save = async () => {
    const attempts = Number(extraAttempts) || 0;
    const minutes = Number(extraMinutes) || 0;
    if (attempts < 0 || attempts > 20 || minutes < 0 || minutes > 1440) {
      toast.error(t("quizView.invalidExceptionTitle"), t("quizView.invalidExceptionDesc"));
      return;
    }
    const payload = { extraAttempts: attempts, extraMinutes: minutes, dueAt: dueAt ? new Date(dueAt).toISOString() : null };
    setSaving(true);
    try {
      const saved = await confirmExposure((acknowledgeAnswerExposure) =>
        saveQuizOverride(courseId, quiz.id, row.student.id, { ...payload, acknowledgeAnswerExposure }),
      );
      if (!saved) return;
      toast.success(t("quizView.exceptionSavedToast"), row.student.fullName);
      onChanged();
    } catch (err) {
      toast.error(t("quizView.exceptionSaveFailedToast"), formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const removeOverride = async () => {
    setSaving(true);
    try {
      if (!(await confirmExposure((ack) => deleteQuizOverride(courseId, quiz.id, row.student.id, ack)))) return;
      toast.success(t("quizView.exceptionRemovedToast"), row.student.fullName);
      onChanged();
    } catch (err) {
      toast.error(t("quizView.exceptionRemoveFailedToast"), formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const cancelAttempt = async (a: AttemptSummaryDto) => {
    const ok = await confirm({
      title: t("quizView.cancelAttemptTitle", { num: a.attemptNumber, name: row.student.fullName }),
      message: t("quizView.cancelAttemptMsg"),
      confirmText: t("quizView.cancelAttemptBtn"),
      tone: "danger",
    });
    if (!ok) return;
    setSaving(true);
    try {
      if (!(await confirmExposure((ack) => deleteQuizAttempt(courseId, quiz.id, a.id, ack)))) return;
      toast.success(t("quizView.attemptCancelledToast"));
      onChanged();
    } catch (err) {
      toast.error(t("quizView.cancelAttemptFailedToast"), formatQuizApiError(err));
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-slate-300 px-3 py-2 text-[13.5px] outline-none focus:border-brand focus-visible:ring-4 focus-visible:ring-brand-soft";
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      title={t("quizView.exceptionModalTitle", { name: row.student.fullName })}
      size="md"
      footer={
        <>
          {row.override && (
            <Button variant="ghost" className="mr-auto text-danger hover:bg-danger-soft" disabled={saving} onClick={removeOverride}>
              {t("quizView.removeExceptionBtn")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t("common.close")}
          </Button>
          <Button loading={saving} onClick={save}>
            {t("quizView.saveExceptionBtn")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-[13.5px]">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`${idBase}-attempts`} className="mb-1 block font-semibold text-slate-800">
              {t("quizView.extraAttemptsField")}
            </label>
            <input
              id={`${idBase}-attempts`}
              type="number"
              min={0}
              max={20}
              value={extraAttempts}
              onChange={(e) => setExtraAttempts(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor={`${idBase}-minutes`} className="mb-1 block font-semibold text-slate-800">
              {t("quizView.extraMinutesField")}
            </label>
            <input
              id={`${idBase}-minutes`}
              type="number"
              min={0}
              max={1440}
              value={extraMinutes}
              disabled={!quiz.durationMinutes}
              onChange={(e) => setExtraMinutes(e.target.value)}
              className={`${inputCls} disabled:bg-slate-50`}
            />
          </div>
          <div>
            <label htmlFor={`${idBase}-due`} className="mb-1 block font-semibold text-slate-800">
              {t("quizView.personalDueField")}
            </label>
            <DateTimeInput id={`${idBase}-due`} type="datetime-local" value={dueAt} onChange={setDueAt} className={inputCls} />
          </div>
        </div>
        <p className="text-[12px] text-muted">
          {t("quizView.quizBaseSummary", {
            attempts: quiz.maxAttempts,
            duration: quiz.durationMinutes ? formatMinutes(quiz.durationMinutes) : t("quizView.unlimitedDuration"),
            due: formatDateAndTime(quiz.dueAt),
          })}
        </p>
        <div>
          <p className="mb-1.5 font-semibold text-slate-800">{t("quizView.attemptsHistoryHeading")}</p>
          {row.attempts.length === 0 ? (
            <p className="text-[12.5px] text-muted">{t("quizView.studentNoAttempts")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-line">
              {row.attempts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-slate-700">
                    {t("quizView.colAttempt")} {a.attemptNumber} · {ATTEMPT_STATUS_LABEL[a.status].label}
                    {a.totalScore !== null ? ` · ${formatScore(a.totalScore)}/${formatScore(quiz.totalMaxScore)}` : ""}
                  </span>
                  <button
                    type="button"
                    disabled={saving || a.status === "IN_PROGRESS"}
                    onClick={() => cancelAttempt(a)}
                    title={a.status === "IN_PROGRESS" ? t("quizView.waitSubmitBeforeCancelTitle") : t("quizView.cancelAndRefundTitle")}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-danger hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-danger-soft disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden /> {t("quizView.cancelAttemptBtn")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  );
}
