"use client";

import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CheckSquare, ClipboardList, History, Info, Loader2, RotateCcw, Trash2 } from "lucide-react";
import { Button, Dialog, cn, useConfirm } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { deleteCourseGrade, fetchGradeHistory, updateCourseGrade } from "@/lib/api/gradebook-api";
import { formatDateAndTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import type { GradebookItemDto, GradebookStudentRowDto, GradeHistoryEntryDto } from "@/lib/types/gradebook";
import { parseScoreInput, scoreToneClass } from "./gradebook-logic";

/** Nhận xét lưu dạng HTML → văn bản thường cho ô nhập (giữ xuống dòng) */
function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n");
  if (typeof document === "undefined") return withBreaks.replace(/<[^>]+>/g, "").trim();
  const el = document.createElement("textarea");
  el.innerHTML = withBreaks.replace(/<[^>]+>/g, "");
  return el.value.replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Hộp sửa điểm đầy đủ của một ô Sổ điểm: điểm + nhận xét + lý do sửa + lịch sử, xóa điểm / khôi phục điểm tự động.
 * Nhập nhanh trong lưới chỉ sửa điểm; mọi thứ khác làm ở đây (mở bằng Alt+Enter hoặc nút lịch sử trong ô).
 */
export function GradeEditDialog({
  courseId,
  item,
  row,
  onClose,
  onChanged,
}: {
  courseId: string;
  item: GradebookItemDto;
  row: GradebookStudentRowDto;
  onClose: () => void;
  /** Sau khi lưu / xóa thành công — tải lại sổ điểm */
  onChanged: () => void;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const cell = row.grades[item.id] ?? null;
  const student = row.student;
  const isQuiz = item.category === "QUIZ";
  const max = Number(item.maxScore);

  const [scoreInput, setScoreInput] = useState(cell ? cell.score : "");
  /** null = chưa sửa nhận xét → hiển thị nhận xét hiện có, không gửi lên máy chủ */
  const [feedbackDraft, setFeedbackDraft] = useState<string | null>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);

  const historyQuery = useQuery({
    queryKey: queryKeys.gradebook.history(courseId, item.id, student.id),
    queryFn: ({ signal }) => fetchGradeHistory(courseId, item.id, student.id, signal),
    staleTime: 0,
  });
  const historyLoading = historyQuery.isPending;
  const historyFailed = historyQuery.isError;
  const history: GradeHistoryEntryDto[] | null = historyQuery.data?.history ?? (historyFailed ? [] : null);
  const currentFeedback = historyQuery.data?.current?.feedback ? htmlToText(historyQuery.data.current.feedback) : "";
  const feedbackValue = feedbackDraft ?? currentFeedback;

  const parsed = parseScoreInput(scoreInput, max);
  const valid = parsed.ok;
  const previewOn10 = parsed.ok && max > 0 ? (parsed.value / max) * 10 : null;
  const delta = parsed.ok && cell ? parsed.value - Number(cell.score) : null;
  const step = (d: number) => {
    const base = parsed.ok ? parsed.value : 0;
    setScoreInput(Math.min(max, Math.max(0, Math.round((base + d) * 100) / 100)).toFixed(2));
    setEditError("");
  };
  const setScore = (v: string) => {
    setScoreInput(v);
    setEditError("");
  };

  const close = () => {
    if (!saving) onClose();
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!parsed.ok) {
      setEditError(parsed.reason === "range" ? t("gradebook.errScoreRange", { max }) : t("gradebook.errInvalidScore"));
      return;
    }
    setSaving(true);
    setEditError("");
    try {
      const saved = await updateCourseGrade(courseId, item.id, student.id, {
        score: parsed.value,
        ...(feedbackDraft !== null ? { feedback: feedbackDraft.trim() === "" ? null : feedbackDraft } : {}),
        ...(reasonInput.trim() ? { reason: reasonInput.trim() } : {}),
      });
      toast.success(
        t("gradebook.savedGradeToast", { score: saved.score, max: saved.maxScore, name: student.fullName }) +
          (saved.overridden ? t("gradebook.overriddenSuffix") : ""),
      );
      onChanged();
      onClose();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("gradebook.saveGradeFailed"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = await confirm(
      isQuiz
        ? {
            tone: "warning",
            title: t("gradebook.restoreAutoTitle"),
            message: t("gradebook.restoreAutoBody", { name: student.fullName }),
            confirmText: t("gradebook.restoreAutoBtn"),
          }
        : {
            tone: "danger",
            title: t("gradebook.deleteGradeTitle"),
            message: t("gradebook.deleteGradeBody", { name: student.fullName }),
            confirmText: t("gradebook.deleteGradeBtn"),
          },
    );
    if (!ok) return;
    setSaving(true);
    setEditError("");
    try {
      await deleteCourseGrade(courseId, item.id, student.id, reasonInput);
      toast.success(
        isQuiz ? t("gradebook.restoredAutoToast", { name: student.fullName }) : t("gradebook.deletedGradeToast", { name: student.fullName }),
      );
      onChanged();
      onClose();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("gradebook.deleteGradeFailed"));
    } finally {
      setSaving(false);
    }
  };

  const canDelete = cell && !(isQuiz && cell.gradingMethod === "AUTO");

  return (
    <Dialog
      open
      onClose={close}
      dismissible={!saving}
      size="md"
      title={
        <span className="flex items-center gap-3">
          <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", isQuiz ? "bg-violet-50 text-violet-600" : "bg-pink-50 text-pink-600")}>
            {isQuiz ? <CheckSquare className="h-5 w-5" aria-hidden /> : <ClipboardList className="h-5 w-5" aria-hidden />}
          </span>
          {cell ? t("gradebook.editGradeTitle") : t("gradebook.enterGradeTitle")}
        </span>
      }
      description={`${isQuiz ? t("gradebook.groupQuizzes") : t("gradebook.groupAssignments")} · ${item.title}`}
      footer={
        <>
          {canDelete && (
            <Button
              type="button"
              variant="ghost"
              icon={isQuiz ? RotateCcw : Trash2}
              onClick={() => void handleDelete()}
              disabled={saving}
              className={cn("mr-auto", isQuiz ? "text-amber-800 hover:bg-warning-soft" : "text-danger hover:bg-danger-soft")}
            >
              {isQuiz ? t("gradebook.restoreAutoBtnFull") : t("gradebook.deleteGradeBtn")}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={close} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="grade-edit-form" loading={saving} disabled={historyLoading} icon={CheckCircle2}>
            {t("gradebook.saveGradeBtn")}
          </Button>
        </>
      }
    >
      <form id="grade-edit-form" onSubmit={handleSave} className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl border border-line bg-slate-50/70 px-3.5 py-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700">
            {student.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={student.avatarUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden>{student.fullName.slice(0, 2).toUpperCase()}</span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-slate-900">{student.fullName}</p>
            <p className="truncate text-[12px] text-slate-500">{student.email}</p>
          </div>
          <div className="text-right">
            <p className="text-[11.5px] font-semibold text-slate-500">{t("gradebook.currentScoreLabel")}</p>
            {cell ? (
              <>
                <p className="text-[16px] font-extrabold tabular-nums text-slate-800">
                  {cell.score}
                  <span className="text-[12px] font-semibold text-slate-600"> / {max}</span>
                </p>
                <p className="text-[11px] text-slate-600">
                  {cell.gradingMethod === "AUTO" ? t("gradebook.methodAuto") : t("gradebook.methodManual")} · {formatDateAndTime(cell.gradedAt)}
                </p>
              </>
            ) : (
              <p className="text-[13px] font-semibold text-slate-500">{t("gradebook.noScoreYet")}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="grade-score-input" className="mb-1.5 block text-[13px] font-semibold text-slate-700">
            {t("gradebook.newScoreLabel")} <span className="text-danger">*</span>
          </label>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => step(-0.25)}
              aria-label={t("gradebook.decreaseQuarterAria")}
              className="grid w-11 shrink-0 place-items-center rounded-xl border border-line text-[18px] font-bold text-slate-600 transition hover:bg-slate-50"
            >
              −
            </button>
            <div
              className={cn(
                "flex flex-1 items-center rounded-xl border bg-white px-3.5 transition focus-within:ring-2",
                editError ? "border-danger/40 focus-within:ring-danger-soft" : "border-slate-300 focus-within:border-brand focus-within:ring-brand-soft",
              )}
            >
              <input
                id="grade-score-input"
                type="number"
                inputMode="decimal"
                step="0.25"
                min="0"
                max={item.maxScore}
                value={scoreInput}
                data-autofocus
                aria-invalid={!!editError || undefined}
                onChange={(e) => setScore(e.target.value)}
                className="h-12 w-full min-w-0 bg-transparent text-[22px] font-extrabold tabular-nums text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <span className="shrink-0 text-[15px] font-semibold text-slate-500">/ {max}</span>
            </div>
            <button
              type="button"
              onClick={() => step(0.25)}
              aria-label={t("gradebook.increaseQuarterAria")}
              className="grid w-11 shrink-0 place-items-center rounded-xl border border-line text-[18px] font-bold text-slate-600 transition hover:bg-slate-50"
            >
              +
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="text-slate-500">
              {t("gradebook.convertedOn10")}{" "}
              <strong className={cn("tabular-nums", previewOn10 !== null ? scoreToneClass(previewOn10.toFixed(2)) : "text-slate-500")}>
                {valid && previewOn10 !== null ? previewOn10.toFixed(2) : "–"}
              </strong>
              {delta !== null && delta !== 0 && (
                <span
                  className={cn(
                    "ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-bold",
                    delta > 0 ? "bg-success-soft text-emerald-700" : "bg-danger-soft text-danger",
                  )}
                >
                  {t("gradebook.deltaVsCurrent", { delta: `${delta > 0 ? "+" : ""}${delta.toFixed(2)}` })}
                </span>
              )}
            </span>
            <span className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setScore("0.00")}
                className="rounded-md border border-line px-2 py-0.5 font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setScore(max.toFixed(2))}
                className="rounded-md border border-line px-2 py-0.5 font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                {t("gradebook.maxBtn")}
              </button>
            </span>
          </div>
        </div>

        {isQuiz && (
          <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-[12.5px] text-amber-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>{t("gradebook.quizOverrideWarning")}</span>
          </p>
        )}

        <div>
          <label htmlFor="grade-feedback-input" className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-slate-700">
            {t("gradebook.feedbackField")}
            <span className="text-[11.5px] font-normal text-slate-600">{t("gradebook.visibleToStudent")}</span>
          </label>
          <textarea
            id="grade-feedback-input"
            value={feedbackValue}
            onChange={(e) => setFeedbackDraft(e.target.value)}
            rows={3}
            disabled={historyLoading || historyFailed}
            placeholder={historyFailed ? t("gradebook.feedbackLoadFailedPlaceholder") : t("gradebook.feedbackPlaceholder")}
            className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand-soft disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
          />
        </div>

        {cell && (
          <div>
            <label htmlFor="grade-reason-input" className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-slate-700">
              {t("gradebook.editReasonField")}
              <span className="text-[11.5px] font-normal text-slate-600">{t("gradebook.savedToHistory")}</span>
            </label>
            <input
              id="grade-reason-input"
              type="text"
              value={reasonInput}
              maxLength={255}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder={t("gradebook.editReasonPlaceholder")}
              className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-[13.5px] text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand-soft"
            />
          </div>
        )}

        {(cell || historyLoading || (history?.length ?? 0) > 0) && <GradeHistoryList history={history} loading={historyLoading} />}

        {editError && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3.5 py-2.5 text-[12.5px] font-medium text-danger">
            {editError}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** Lịch sử điểm rút gọn trong hộp sửa điểm (mới nhất ở trên) */
function GradeHistoryList({ history, loading }: { history: GradeHistoryEntryDto[] | null; loading: boolean }) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="grade-history-heading">
      <h3 id="grade-history-heading" className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
        <History className="h-4 w-4 text-brand" aria-hidden />
        {t("gradebook.historyHeading")}
        {history && <span className="font-normal text-slate-500">({history.length})</span>}
      </h3>
      {loading ? (
        <p className="flex items-center gap-2 rounded-xl border border-line px-3.5 py-3 text-[12.5px] text-slate-600">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> {t("common.loading")}
        </p>
      ) : !history || history.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-3.5 py-3 text-center text-[12.5px] text-slate-600">{t("gradebook.noChangesYet")}</p>
      ) : (
        <div className="max-h-52 overflow-y-auto pl-2 pr-1">
          <ol className="relative ml-1 space-y-2 border-l-2 border-slate-100 py-0.5 pl-4">
            {history.map((h, idx) => {
              const removed = h.newScore === null;
              const first = h.oldScore === null;
              const d = first || removed ? null : Number(h.newScore) - Number(h.oldScore);
              return (
                <li key={h.id} className="relative">
                  <span
                    aria-hidden
                    className={cn(
                      "absolute -left-[23px] top-3 h-2.5 w-2.5 rounded-full border-2 border-white ring-2",
                      idx === 0 ? "bg-brand ring-brand-soft" : "bg-slate-300 ring-slate-100",
                    )}
                  />
                  <div className="rounded-xl border border-line px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[13px] font-bold tabular-nums text-slate-800">
                        {removed ? (
                          <>
                            <span className="text-slate-500 line-through decoration-slate-300">{h.oldScore}</span>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-600">{t("gradebook.scoreRemovedBadge")}</span>
                          </>
                        ) : first ? (
                          <>{t("gradebook.firstGradedPrefix", { score: h.newScore ?? "" })}</>
                        ) : (
                          <>
                            <span className="text-slate-500 line-through decoration-slate-300">{h.oldScore}</span>
                            <span className="text-slate-500" aria-hidden>
                              →
                            </span>
                            {h.newScore}
                          </>
                        )}
                        {d !== null && d !== 0 && (
                          <span className={cn("rounded-md px-1.5 py-0.5 text-[10.5px] font-bold", d > 0 ? "bg-success-soft text-emerald-700" : "bg-danger-soft text-danger")}>
                            {d > 0 ? "+" : ""}
                            {d.toFixed(2)}
                          </span>
                        )}
                      </span>
                      <span className="text-[11.5px] tabular-nums text-slate-600">{formatDateAndTime(h.changedAt)}</span>
                    </div>
                    <p className="mt-0.5 text-[12px] text-slate-500">
                      <span className="font-semibold text-slate-600">{h.actorName}</span>
                      {h.reason ? ` · ${h.reason}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
