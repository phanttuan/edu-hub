"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { updateCourseGradeConfig } from "@/lib/api/gradebook-api";
import { useI18n } from "@/lib/i18n";
import type { GradebookMatrixResponse } from "@/lib/types/gradebook";

type Config = GradebookMatrixResponse["config"];

const PRESETS: Array<[number, number]> = [
  [50, 50],
  [40, 60],
  [30, 70],
];

/** Cấu hình cách tính điểm tổng kết: trọng số nhóm (tổng 100%), cách gộp, tính 0 cho bài thiếu */
export function GradeConfigDialog({
  courseId,
  config,
  onClose,
  onSaved,
}: {
  courseId: string;
  config: Config;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [assignmentWeight, setAssignmentWeight] = useState(String(Number(config.assignmentWeight)));
  const [quizWeight, setQuizWeight] = useState(String(Number(config.quizWeight)));
  const [missingAsZero, setMissingAsZero] = useState(Boolean(config.missingAsZero));
  const [aggregation, setAggregation] = useState<Config["aggregation"]>(config.aggregation ?? "MEAN_OF_PERCENT");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const liveSum = Math.round(((Number(assignmentWeight) || 0) + (Number(quizWeight) || 0)) * 100) / 100;
  const pct = (v: string) => Math.min(100, Math.max(0, Number(v) || 0));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const wA = Number(assignmentWeight);
    const wQ = Number(quizWeight);
    if (!Number.isFinite(wA) || !Number.isFinite(wQ) || wA < 0 || wQ < 0) {
      setError(t("gradebook.errWeightNegative"));
      return;
    }
    const sum = Math.round((wA + wQ) * 100) / 100;
    if (sum !== 100) {
      setError(t("gradebook.errWeightSum", { sum: sum.toFixed(2) }));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await updateCourseGradeConfig(courseId, { assignmentWeight: wA, quizWeight: wQ, missingAsZero, aggregation });
      toast.success(t("gradebook.configSavedToast"));
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("gradebook.configSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    "h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 outline-none focus:border-brand focus:ring-2 focus:ring-brand-soft";

  return (
    <Dialog
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      dismissible={!saving}
      size="sm"
      title={t("gradebook.configModalTitle")}
      description={t("gradebook.configDesc")}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="grade-config-form" loading={saving}>
            {t("gradebook.saveConfigBtn")}
          </Button>
        </>
      }
    >
      <form id="grade-config-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">{t("gradebook.quickPresets")}</span>
          {PRESETS.map(([a, q]) => (
            <button
              key={`${a}-${q}`}
              type="button"
              onClick={() => {
                setAssignmentWeight(String(a));
                setQuizWeight(String(q));
                setError("");
              }}
              className="rounded-md border border-line bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-brand hover:bg-brand-soft hover:text-brand"
            >
              {a}% / {q}%
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="gb-weight-assignment" className="mb-1 block text-[13px] font-semibold text-slate-700">
              {t("gradebook.assignmentWeightField")}
            </label>
            <input
              id="gb-weight-assignment"
              type="number"
              step="0.01"
              min="0"
              max="100"
              value={assignmentWeight}
              data-autofocus
              onChange={(e) => {
                setAssignmentWeight(e.target.value);
                setError("");
              }}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="gb-weight-quiz" className="mb-1 block text-[13px] font-semibold text-slate-700">
              {t("gradebook.quizWeightField")}
            </label>
            <input
              id="gb-weight-quiz"
              type="number"
              step="0.01"
              min="0"
              max="100"
              value={quizWeight}
              onChange={(e) => {
                setQuizWeight(e.target.value);
                setError("");
              }}
              className={inputCls}
            />
          </div>
        </div>

        <div className="rounded-xl border border-line bg-slate-50 p-3">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span className="text-slate-600">{t("gradebook.totalWeightLabel")}</span>
            <span className={liveSum === 100 ? "text-emerald-700" : "text-danger"} aria-live="polite">
              {Number(liveSum.toFixed(2))}%
            </span>
          </div>
          <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200" aria-hidden>
            <div className="bg-pink-500 transition-all" style={{ width: `${pct(assignmentWeight)}%` }} />
            <div className="bg-violet-500 transition-all" style={{ width: `${pct(quizWeight)}%` }} />
          </div>
          {liveSum === 100 && (
            <p className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {t("gradebook.validHundred")}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="gb-aggregation" className="mb-1 block text-[13px] font-semibold text-slate-700">
            {t("gradebook.aggregationField")}
          </label>
          <select
            id="gb-aggregation"
            value={aggregation}
            onChange={(e) => setAggregation(e.target.value as Config["aggregation"])}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-brand"
          >
            <option value="MEAN_OF_PERCENT">{t("gradebook.aggMeanPercent")}</option>
            <option value="TOTAL_POINTS">{t("gradebook.aggTotalPoints")}</option>
          </select>
        </div>

        <div className="rounded-xl border border-line bg-slate-50 p-3 text-[13px] text-slate-700">
          <label htmlFor="gb-missing-zero" className="flex cursor-pointer items-start gap-2.5 font-bold">
            <input
              id="gb-missing-zero"
              type="checkbox"
              checked={missingAsZero}
              aria-describedby="gb-missing-zero-desc"
              onChange={(e) => setMissingAsZero(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand"
            />
            {t("gradebook.missingZeroCheckboxTitle")}
          </label>
          <p id="gb-missing-zero-desc" className="mt-0.5 pl-[26px] text-[12px] text-slate-500">
            {t("gradebook.missingZeroCheckboxDesc")}
          </p>
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}
