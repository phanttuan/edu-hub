"use client";

import { useId, useState } from "react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { SubmissionDto } from "@/lib/types/submission";
import { deleteAssignmentOverride, saveAssignmentOverride } from "@/lib/api/assignment-api";
import { updateCourseGrade } from "@/lib/api/gradebook-api";
import { formatDateTime, formatScore } from "@/lib/assignment-utils";
import { toast } from "@/components/ui/Toast";
import { Button, Dialog } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import { translate, useI18n } from "@/lib/i18n";

/** NC-C3 / NC-C2: hộp thoại của trang bài tập — dùng `Dialog` chung thay cho Modal tự vẽ */

export type RowStudent = { id: string; fullName: string };

const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand-soft";

/** Giá trị cho `<input type="datetime-local">` theo giờ máy */
function toLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

/** Nhập điểm thẳng cho học viên chưa nộp (ghi vào sổ điểm) */
export function ManualGradeDialog({
  courseId,
  gradeItemId,
  maxScore,
  student,
  onClose,
  onSaved,
}: {
  courseId: string;
  gradeItemId: string;
  maxScore: string;
  student: RowStudent;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const [score, setScore] = useState("");
  const [feedback, setFeedback] = useState("");
  const [reason, setReason] = useState(() => translate("assignmentView.defaultManualReason"));
  const [saving, setSaving] = useState(false);
  const max = Number(maxScore);
  const value = Number(score.replace(",", "."));
  const invalid = score.trim() === "" || !Number.isFinite(value) || value < 0 || value > max;
  const showError = score.trim() !== "" && invalid;

  const save = async () => {
    if (invalid) return;
    setSaving(true);
    try {
      await updateCourseGrade(courseId, gradeItemId, student.id, {
        score: Math.round(value * 100) / 100,
        feedback: feedback.trim() || undefined,
        reason: reason.trim() || undefined,
      });
      toast.success(t("assignmentView.gradeSavedToast"), `${student.fullName}: ${formatScore(value)}/${formatScore(maxScore)}`);
      onSaved();
    } catch (err) {
      toast.error(t("assignmentView.gradeSaveFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      title={t("assignmentView.manualGradeModalTitle", { name: student.fullName })}
      description={t("assignmentView.manualGradeDesc")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} disabled={invalid} loading={saving}>
            {t("assignmentView.saveGradeBtn")}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[13.5px]">
        <div>
          <label htmlFor={`${ids}-score`} className="mb-1 block font-semibold text-slate-700">
            {t("assignmentView.scoreField", { max: formatScore(maxScore) })}
          </label>
          <input
            id={`${ids}-score`}
            type="number"
            min={0}
            max={max}
            step="0.01"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void save();
              }
            }}
            aria-invalid={showError || undefined}
            aria-describedby={showError ? `${ids}-score-error` : undefined}
            className={inputCls}
            data-autofocus
          />
          {showError && (
            <span id={`${ids}-score-error`} className="mt-1 block text-[12px] text-danger">
              {t("assignmentView.scoreRangeError", { max: formatScore(maxScore) })}
            </span>
          )}
        </div>
        <div>
          <label htmlFor={`${ids}-feedback`} className="mb-1 block font-semibold text-slate-700">
            {t("assignmentView.feedbackOptional")}
          </label>
          <textarea id={`${ids}-feedback`} value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={3} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`${ids}-reason`} className="mb-1 block font-semibold text-slate-700">
            {t("assignmentView.reasonInternalLabel")}
          </label>
          <input id={`${ids}-reason`} value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} className={inputCls} />
        </div>
      </div>
    </Dialog>
  );
}

/** Hạn nộp riêng cho một học viên (CS-15) */
export function OverrideDialog({
  courseId,
  assignment,
  student,
  current,
  onClose,
  onSaved,
}: {
  courseId: string;
  assignment: AssignmentDto;
  student: RowStudent;
  current: { dueAt: string | null; cutoffAt: string | null } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const [dueAt, setDueAt] = useState(toLocalInput(current?.dueAt ?? null));
  const [cutoffAt, setCutoffAt] = useState(toLocalInput(current?.cutoffAt ?? null));
  const [saving, setSaving] = useState<"" | "save" | "remove">("");

  const save = async () => {
    setSaving("save");
    try {
      await saveAssignmentOverride(courseId, assignment.id, student.id, {
        dueAt: fromLocalInput(dueAt),
        cutoffAt: assignment.allowLateSubmission ? fromLocalInput(cutoffAt) : null,
      });
      toast.success(t("assignmentView.overrideSavedToast"), t("assignmentView.overrideSavedDesc", { name: student.fullName }));
      onSaved();
    } catch (err) {
      toast.error(t("assignmentView.overrideSaveFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setSaving("");
    }
  };
  const remove = async () => {
    setSaving("remove");
    try {
      await deleteAssignmentOverride(courseId, assignment.id, student.id);
      toast.success(t("assignmentView.overrideRemovedToast"), t("assignmentView.overrideRemovedDesc", { name: student.fullName }));
      onSaved();
    } catch (err) {
      toast.error(t("assignmentView.overrideRemoveFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setSaving("");
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      title={t("assignmentView.overrideModalTitle", { name: student.fullName })}
      footer={
        <div className="flex w-full flex-wrap justify-between gap-2">
          {current ? (
            <Button variant="danger" onClick={remove} disabled={saving !== ""} loading={saving === "remove"}>
              {t("assignmentView.removeOverrideBtn")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose} disabled={saving !== ""}>
              {t("common.cancel")}
            </Button>
            <Button onClick={save} disabled={saving !== "" || (!dueAt && !cutoffAt)} loading={saving === "save"}>
              {t("assignmentView.saveOverrideBtn")}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3 text-[13.5px]">
        <p className="text-slate-600">
          {t("assignmentView.generalDuePrefix")} <b>{formatDateTime(assignment.dueAt)}</b>
          {assignment.cutoffAt && (
            <>
              {" "}
              {t("assignmentView.lateCutoffPrefix")} <b>{formatDateTime(assignment.cutoffAt)}</b>
            </>
          )}
          . {t("assignmentView.blankFollowsGeneral")}
        </p>
        <div>
          <label htmlFor={`${ids}-due`} className="mb-1 block font-semibold text-slate-700">
            {t("assignmentView.personalDueField")}
          </label>
          <input id={`${ids}-due`} type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className={inputCls} />
        </div>
        {assignment.allowLateSubmission && (
          <div>
            <label htmlFor={`${ids}-cutoff`} className="mb-1 block font-semibold text-slate-700">
              {t("assignmentView.personalCutoffField")}
            </label>
            <input
              id={`${ids}-cutoff`}
              type="datetime-local"
              value={cutoffAt}
              onChange={(e) => setCutoffAt(e.target.value)}
              className={inputCls}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** Xem bài làm văn bản của học viên */
export function StudentWorkDialog({ submission, onClose }: { submission: SubmissionDto | null; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog
      open={Boolean(submission)}
      onClose={onClose}
      size="lg"
      title={submission ? t("assignmentView.studentWorkModalTitle", { name: submission.student.fullName }) : ""}
      description={
        submission ? (
          <span className="flex flex-wrap items-center gap-2">
            {t("assignmentView.submittedAtPrefix", { date: formatDateTime(submission.submittedAt) })}
            {submission.isLate && (
              <span className="rounded-md bg-danger-soft px-1.5 py-0.5 text-[11.5px] font-semibold text-danger">
                {t("assignmentView.lateBadge")}
              </span>
            )}
          </span>
        ) : undefined
      }
    >
      {submission && <RichContent html={submission.content} />}
    </Dialog>
  );
}
