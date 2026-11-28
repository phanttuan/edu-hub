"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileText,
  FileUp,
  FolderDown,
  Info,
  MessageSquareText,
  Loader2,
  Lock,
  Paperclip,
  Pencil,
  PencilLine,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
  CalendarPlus,
  Megaphone,
  EyeOff,
} from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type {
  MySubmissionResponse,
  SubmissionDto,
  SubmissionFileDto,
  TeacherSubmissionListResponse,
} from "@/lib/types/submission";
import {
  deleteAssignment,
  deleteAssignmentOverride,
  fetchAssignmentDetail,
  releaseAssignmentGrades,
  reopenAssignment,
  saveAssignmentOverride,
} from "@/lib/api/assignment-api";
import { updateCourseGrade } from "@/lib/api/gradebook-api";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import {
  downloadAllSubmissions,
  fetchAssignmentSubmissions,
  fetchMySubmission,
  removeSubmission,
} from "@/lib/api/submission-api";
import { triggerResourceDownload } from "@/lib/api/resource-api";
import {
  BLOCK_REASON_TEXT,
  formatDateTime,
  formatDateTimeLong,
  formatScore,
  submissionStateLabel,
  submissionTypesLabel,
  timeRemainingLabel,
  type SubmissionStateTone,
} from "@/lib/assignment-utils";
import { fileTypeLabel, formatFileSize } from "@/lib/lesson-types";
import { toast } from "@/app/components/common/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import RichContent from "@/components/content/RichContent";
import DocumentPreview from "@/components/resource/DocumentPreview";
import Modal from "@/app/teacher/components/Modal";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { StudentGradeHistoryButton, TeacherGradeHistoryModal } from "./ActivityGradeHistory";

interface AssignmentViewProps {
  courseId: string;
  assignmentId: string;
  role: CourseRole;
  backHref: string;
}

const TONE_BADGE: Record<SubmissionStateTone, string> = {
  neutral: "bg-slate-100 text-slate-600 border-slate-200",
  success: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  danger: "bg-red-50 text-red-700 border-red-200",
  info: "bg-sky-50 text-sky-700 border-sky-200",
};

const REMAIN_TONE: Record<"neutral" | "success" | "warning" | "danger", string> = {
  neutral: "text-slate-800",
  success: "text-emerald-700",
  warning: "text-amber-700",
  danger: "text-red-600",
};

function Card({
  title,
  icon: Icon,
  children,
  className = "",
  aside,
  centerTitle,
}: {
  title?: string;
  icon?: typeof FileText;
  children: React.ReactNode;
  className?: string;
  aside?: React.ReactNode;
  centerTitle?: boolean;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200/90 bg-white shadow-xs ${className}`}>
      {title && (
        <h2 className={`flex items-center gap-2 border-b border-slate-100 px-5 py-3.5 text-[14px] font-bold text-slate-800 ${centerTitle ? "justify-center" : ""}`}>
          {Icon && <Icon className="h-4 w-4 text-brand" />}
          {title}
          {aside && <span className="ml-auto">{aside}</span>}
        </h2>
      )}
      {children}
    </section>
  );
}

function InfoRow({ icon: Icon, label, value }: { icon: typeof FileText; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <span className="w-28 shrink-0 text-[13px] text-slate-500">{label}</span>
      <span className="min-w-0 flex-1 break-words text-[13.5px] font-medium tabular-nums text-slate-800">{value}</span>
    </div>
  );
}

function StatusRow({ label, children, highlight }: { label: string; children: React.ReactNode; highlight?: boolean }) {
  return (
    <div className={`grid gap-1 px-5 py-3 sm:grid-cols-[200px_1fr] sm:gap-6 ${highlight ? "bg-amber-50/60" : ""}`}>
      <span className="text-[13px] font-semibold text-slate-600">{label}</span>
      <div className="min-w-0 text-[13.5px] text-slate-800">{children}</div>
    </div>
  );
}

function StateBadge({ submission, isPastDue, fixed }: { submission: SubmissionDto | null | undefined; isPastDue?: boolean; fixed?: boolean }) {
  const s = submissionStateLabel(submission, { isPastDue: Boolean(isPastDue) });
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-semibold ${TONE_BADGE[s.tone]} ${
        fixed ? "w-[148px] justify-center" : ""
      }`}
    >
      {s.tone === "success" || s.tone === "info" ? (
        <CheckCircle2 className="h-3.5 w-3.5" />
      ) : s.tone === "warning" ? (
        <AlertTriangle className="h-3.5 w-3.5" />
      ) : s.tone === "danger" ? (
        <XCircle className="h-3.5 w-3.5" />
      ) : (
        <Clock className="h-3.5 w-3.5" />
      )}
      {s.label}
    </span>
  );
}

function SubmissionFileRow({ file, onPreview }: { file: SubmissionFileDto; onPreview: (f: SubmissionFileDto) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-brand ring-1 ring-slate-200">
        <FileText className="h-4.5 w-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onPreview(file)}
          className="block max-w-full truncate text-left text-[13.5px] font-semibold text-brand hover:underline"
        >
          {file.fileName}
        </button>
        <span className="text-[11.5px] text-slate-500">
          {fileTypeLabel(file.fileName, file.mimeType)} · {formatFileSize(file.fileSizeBytes)}
        </span>
      </span>
      <button
        type="button"
        onClick={() => onPreview(file)}
        title={t("assignmentView.previewTitle")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
      >
        <Eye className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={async () => {
          setBusy(true);
          await triggerResourceDownload(file.id, file.fileName).catch(() =>
            toast.error(t("assignmentView.downloadErrorTitle"), t("assignmentView.tryLater")),
          );
          setBusy(false);
        }}
        title={t("assignmentView.downloadTitle")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      </button>
    </div>
  );
}

function OnlineTextPreview({ html }: { html: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <div className={`rounded-xl border border-slate-200 bg-white px-4 py-3 ${expanded ? "" : "max-h-40 overflow-hidden"}`}>
        <RichContent html={html} className="!text-[13.5px]" />
      </div>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mt-1.5 text-[12.5px] font-semibold text-brand hover:underline"
      >
        {expanded ? t("assignmentView.collapse") : t("assignmentView.expandFull")}
      </button>
    </div>
  );
}

const PAGE_SIZE = 10;

function pageNumbers(current: number, count: number): (number | "…")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const pages = new Set([1, count, current - 1, current, current + 1].filter((p) => p >= 1 && p <= count));
  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

function Pagination({
  page,
  pageCount,
  from,
  to,
  total,
  onChange,
}: {
  page: number;
  pageCount: number;
  from: number;
  to: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const { t } = useI18n();
  const btn = "grid h-8 min-w-8 place-items-center rounded-lg px-2 text-[12.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
      <p className="text-[12.5px] text-slate-500">
        {t("assignmentView.showingStudents", { from, to, total })}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label={t("assignmentView.prevPageAria")} className={`${btn} text-slate-600 hover:bg-slate-100`}>
          <ChevronLeft className="h-4 w-4" />
        </button>
        {pageNumbers(page, pageCount).map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="px-1 text-slate-400">…</span>
          ) : (
            <button
              key={p}
              type="button"
              onClick={() => onChange(p)}
              aria-current={p === page ? "page" : undefined}
              className={`${btn} ${p === page ? "bg-brand text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {p}
            </button>
          ),
        )}
        <button type="button" disabled={page >= pageCount} onClick={() => onChange(page + 1)} aria-label={t("assignmentView.nextPageAria")} className={`${btn} text-slate-600 hover:bg-slate-100`}>
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function StatTile({ label, value, tone }: { label: string; value: number; tone: "slate" | "emerald" | "amber" | "red" | "sky" }) {
  const cls = {
    slate: "bg-slate-50 text-slate-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    red: "bg-red-50 text-red-700",
    sky: "bg-sky-50 text-sky-700",
  }[tone];
  return (
    <div className={`rounded-xl px-4 py-3 text-center ${cls}`}>
      <p className="text-[22px] font-extrabold leading-none">{value}</p>
      <p className="mt-1 text-[12px] font-medium opacity-80">{label}</p>
    </div>
  );
}

function toLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

type RowStudent = { id: string; fullName: string };

function ManualGradeDialog({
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
  const [score, setScore] = useState("");
  const [feedback, setFeedback] = useState("");
  const [reason, setReason] = useState(() => translate("assignmentView.defaultManualReason"));
  const [saving, setSaving] = useState(false);
  const max = Number(maxScore);
  const value = Number(score.replace(",", "."));
  const invalid = score.trim() === "" || !Number.isFinite(value) || value < 0 || value > max;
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
    <Modal open onClose={onClose} title={t("assignmentView.manualGradeModalTitle", { name: student.fullName })} widthClass="max-w-[480px]">
      <div className="space-y-3 text-[13.5px]">
        <p className="text-slate-600">{t("assignmentView.manualGradeDesc")}</p>
        <label className="block">
          <span className="mb-1 block font-semibold text-slate-700">{t("assignmentView.scoreField", { max: formatScore(maxScore) })}</span>
          <input
            type="number"
            min={0}
            max={max}
            step="0.01"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none"
            autoFocus
          />
          {score.trim() !== "" && invalid && (
            <span className="mt-1 block text-[12px] text-red-600">{t("assignmentView.scoreRangeError", { max: formatScore(maxScore) })}</span>
          )}
        </label>
        <label className="block">
          <span className="mb-1 block font-semibold text-slate-700">{t("assignmentView.feedbackOptional")}</span>
          <textarea
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none"
          />
        </label>
        <label className="block">
          <span className="mb-1 block font-semibold text-slate-700">{t("assignmentView.reasonInternalLabel")}</span>
          <input
            value={reason}
            maxLength={255}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none"
          />
        </label>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50">
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={invalid || saving}
            onClick={save}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("assignmentView.saveGradeBtn")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function OverrideDialog({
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
  const [dueAt, setDueAt] = useState(toLocalInput(current?.dueAt ?? null));
  const [cutoffAt, setCutoffAt] = useState(toLocalInput(current?.cutoffAt ?? null));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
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
      setSaving(false);
    }
  };
  const remove = async () => {
    setSaving(true);
    try {
      await deleteAssignmentOverride(courseId, assignment.id, student.id);
      toast.success(t("assignmentView.overrideRemovedToast"), t("assignmentView.overrideRemovedDesc", { name: student.fullName }));
      onSaved();
    } catch (err) {
      toast.error(t("assignmentView.overrideRemoveFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={t("assignmentView.overrideModalTitle", { name: student.fullName })} widthClass="max-w-[480px]">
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
        <label className="block">
          <span className="mb-1 block font-semibold text-slate-700">{t("assignmentView.personalDueField")}</span>
          <input
            type="datetime-local"
            value={dueAt}
            onChange={(e) => setDueAt(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none"
          />
        </label>
        {assignment.allowLateSubmission && (
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-700">{t("assignmentView.personalCutoffField")}</span>
            <input
              type="datetime-local"
              value={cutoffAt}
              onChange={(e) => setCutoffAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand focus:outline-none"
            />
          </label>
        )}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {current ? (
            <button
              type="button"
              disabled={saving}
              onClick={remove}
              className="rounded-lg border border-red-200 px-4 py-2 font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
            >
              {t("assignmentView.removeOverrideBtn")}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600 hover:bg-slate-50">
              {t("common.cancel")}
            </button>
            <button
              type="button"
              disabled={saving || (!dueAt && !cutoffAt)}
              onClick={save}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("assignmentView.saveOverrideBtn")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export default function AssignmentView({ courseId, assignmentId, role, backHref }: AssignmentViewProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf(role, courseId);
  const { course } = useCourseContent(courseId);

  const [assignment, setAssignment] = useState<AssignmentDto | null>(null);
  const [mine, setMine] = useState<MySubmissionResponse | null>(null);
  const [teacherData, setTeacherData] = useState<TeacherSubmissionListResponse | null>(null);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const [previewFile, setPreviewFile] = useState<SubmissionFileDto | null>(null);
  const [viewing, setViewing] = useState<SubmissionDto | null>(null);
  const [filter, setFilter] = useState<"all" | "ungraded" | "graded" | "late" | "missing">("all");
  const [page, setPage] = useState(1);
  const [historyFor, setHistoryFor] = useState<{ student: { id: string; fullName: string }; submissionId: string | null } | null>(null);
  const [zipping, setZipping] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [gradeFor, setGradeFor] = useState<RowStudent | null>(null);
  const [overrideFor, setOverrideFor] = useState<{
    student: RowStudent;
    current: { dueAt: string | null; cutoffAt: string | null } | null;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<"" | "reopen" | "delete" | "release">("");

  const handleDownloadAll = async () => {
    if (!assignment) return;
    setZipping(true);
    try {
      const total = await downloadAllSubmissions(courseId, assignmentId);
      toast.success(t("assignmentView.downloadingZipToast"), t("assignmentView.downloadingZipDesc", { count: total }));
    } catch (err) {
      toast.error(t("assignmentView.downloadZipFailedToast"), (err as Error)?.message || t("assignmentView.tryLater"));
    } finally {
      setZipping(false);
    }
  };
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      Promise.all([
        fetchAssignmentDetail(courseId, assignmentId),
        role === "STUDENT" ? fetchMySubmission(courseId, assignmentId) : fetchAssignmentSubmissions(courseId, assignmentId),
      ])
        .then(([a, extra]) => {
          setAssignment(a);
          if (role === "STUDENT") setMine(extra as MySubmissionResponse);
          else setTeacherData(extra as TeacherSubmissionListResponse);
          setError("");
        })
        .catch((err) => {
          setForbidden(isForbiddenError(err));
          setError((err as Error)?.message || translate("assignmentView.loadFailed"));
        }),
    [courseId, assignmentId, role],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const topic = course?.modules.find((m) => m.id === assignment?.moduleId);
  const isArchived = course?.status === "ARCHIVED";
  const submission = mine?.submission ?? null;
  const grade = mine?.grade ?? null;
  const window_ = role === "STUDENT" ? mine?.window : teacherData?.window;
  const remaining = useMemo(() => {
    void locale;
    return assignment ? timeRemainingLabel(mine?.window.dueAt ?? assignment.dueAt, submission, now) : null;
  }, [assignment, submission, now, mine, locale]);

  const submitHref = `${coursePath}/assignments/${assignmentId}/submit`;

  const handleRemove = async () => {
    const ok = await confirm({
      title: t("assignmentView.removeConfirmTitle"),
      message: (
        <>
          {t("assignmentView.removeConfirmBody")}
          {window_?.isPastDue && assignment?.allowLateSubmission && <> {t("assignmentView.removeConfirmLateWarn")}</>}
        </>
      ),
      confirmText: t("assignmentView.removeConfirmBtn"),
      tone: "danger",
    });
    if (!ok) return;
    setRemoving(true);
    try {
      await removeSubmission(courseId, assignmentId);
      toast.success(t("assignmentView.removedToast"), t("assignmentView.removedDesc"));
      await load();
    } catch (err) {
      toast.error(t("assignmentView.removeFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setRemoving(false);
    }
  };

  const handleReopen = async () => {
    if (!assignment) return;
    setBusyAction("reopen");
    try {
      await reopenAssignment(courseId, assignmentId);
      toast.success(t("assignmentView.reopenedToast"), t("assignmentView.reopenedDesc"));
      await load();
    } catch (err) {
      toast.error(t("assignmentView.reopenFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setBusyAction("");
    }
  };

  const handleDelete = async () => {
    if (!assignment) return;
    const ok = await confirm({
      title: t("assignmentView.deleteConfirmTitle"),
      message: t("assignmentView.deleteConfirmBody", { title: assignment.title }),
      confirmText: t("assignmentView.deleteConfirmBtn"),
      tone: "danger",
    });
    if (!ok) return;
    setBusyAction("delete");
    try {
      await deleteAssignment(courseId, assignmentId);
      toast.success(t("assignmentView.deletedToast"));
      router.push(`${coursePath}#module-section-${assignment.moduleId}`);
    } catch (err) {
      toast.error(t("assignmentView.deleteFailedToast"), (err as Error)?.message || t("common.retry"));
      setBusyAction("");
    }
  };

  const handleRelease = async () => {
    if (!assignment) return;
    const graded = teacherData?.summary.graded ?? 0;
    const ok = await confirm({
      title: t("assignmentView.releaseConfirmTitle"),
      message: t("assignmentView.releaseConfirmBody", { count: graded }),
      confirmText: t("assignmentView.releaseConfirmBtn"),
    });
    if (!ok) return;
    setBusyAction("release");
    try {
      const res = await releaseAssignmentGrades(courseId, assignmentId);
      toast.success(t("assignmentView.releasedToast"), t("assignmentView.releasedDesc", { count: res.notifiedCount }));
      await load();
    } catch (err) {
      toast.error(t("assignmentView.releaseFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setBusyAction("");
    }
  };

  const gradesPending = Boolean(assignment?.manualGradeRelease && !assignment.gradesReleasedAt);

  const heroStats = (): HeroStat[] => {
    if (!assignment) return [];
    const stats: HeroStat[] = [
      { dot: "amber", label: t("assignmentView.statDue", { date: formatDateTime(assignment.dueAt) }) },
      { dot: "violet", label: t("assignmentView.statPoints", { score: formatScore(assignment.maxScore) }) },
      { dot: "sky", label: submissionTypesLabel(assignment) },
    ];
    if (assignment.allowLateSubmission) {
      stats.push({
        dot: "emerald",
        label: assignment.cutoffAt
          ? t("assignmentView.statLateCutoff", { date: formatDateTime(assignment.cutoffAt) })
          : t("assignmentView.statAllowLate"),
      });
    }
    if (role === "STUDENT" && assignment.hasPersonalDeadline) stats.push({ dot: "sky", label: t("assignmentView.statPersonalDue") });
    if (role === "TEACHER" && gradesPending) stats.push({ dot: "amber", label: t("assignmentView.statGradesHidden") });
    if (role === "STUDENT" && submission) {
      stats.push(
        submission.isLate
          ? { dot: "rose", label: t("assignmentView.statSubmittedLate") }
          : { icon: Check, highlight: true, label: t("assignmentView.statSubmitted") },
      );
    }
    if (role === "TEACHER" && teacherData) {
      stats.push({
        dot: "slate",
        label: t("assignmentView.statSubmittedRatio", {
          submitted: teacherData.summary.submitted,
          enrolled: teacherData.summary.enrolled,
        }),
      });
    }
    if (isArchived) {
      stats.push({
        dot: "slate",
        label: role === "TEACHER" ? t("assignmentView.statArchivedTeacher") : t("assignmentView.statArchivedStudent"),
      });
    }
    return stats;
  };

  const heroStatus = (() => {
    if (!assignment) return undefined;
    const caption = t("assignmentView.statusCaption");
    if (assignment.status === "DRAFT") return { caption, label: t("assignmentView.statusDraft"), tone: "amber" as const };
    if (assignment.status === "CLOSED") return { caption, label: t("assignmentView.statusClosed"), tone: "slate" as const };
    if (role === "STUDENT" && mine?.window.reason === "COURSE_CLOSED") {
      return { caption, label: t("assignmentView.statusCourseClosed"), tone: "slate" as const };
    }
    if (new Date(assignment.openAt).getTime() > now) return { caption, label: t("assignmentView.statusNotOpen"), tone: "amber" as const };
    if (new Date(assignment.dueAt).getTime() < now) {
      const cutoffAt = assignment.cutoffAt ? new Date(assignment.cutoffAt).getTime() : null;
      return assignment.allowLateSubmission && (cutoffAt === null || cutoffAt >= now)
        ? { caption, label: t("assignmentView.statusLateOpen"), tone: "amber" as const }
        : { caption, label: t("assignmentView.statusExpired"), tone: "slate" as const };
    }
    return { caption, label: t("assignmentView.statusOpen"), tone: "emerald" as const };
  })();

  const heroActions =
    role === "TEACHER" ? (
      <>
        {assignment && assignment.status !== "CLOSED" && !isArchived && (
          <HeroButton
            variant="solid"
            href={`/teacher/content/courses/${courseId}/lessons/new?section=${assignment.moduleId}&type=ASSIGNMENT&assignmentId=${assignment.id}`}
          >
            <Pencil className="h-4 w-4" /> {t("assignmentView.editBtn")}
          </HeroButton>
        )}
        {assignment && assignment.status === "CLOSED" && !isArchived && (
          <HeroButton variant="solid" onClick={handleReopen} disabled={busyAction !== ""}>
            {busyAction === "reopen" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} {t("assignmentView.reopenBtn")}
          </HeroButton>
        )}
        {assignment && gradesPending && assignment.status !== "DRAFT" && !isArchived && (
          <HeroButton onClick={handleRelease} disabled={busyAction !== ""}>
            {busyAction === "release" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />} {t("assignmentView.releaseBtn")}
          </HeroButton>
        )}
        {teacherData && teacherData.rows.some((r) => r.submission?.file) && (
          <HeroButton onClick={handleDownloadAll} disabled={zipping}>
            {zipping ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderDown className="h-4 w-4" />} {t("assignmentView.downloadAllZipBtn")}
          </HeroButton>
        )}
        {assignment && !isArchived && (
          <HeroButton onClick={handleDelete} disabled={busyAction !== ""}>
            {busyAction === "delete" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} {t("assignmentView.deleteBtn")}
          </HeroButton>
        )}
        <HeroButton href={`${coursePath}#module-section-${assignment?.moduleId ?? ""}`}>
          <ArrowLeft className="h-4 w-4" /> {t("assignmentView.backToCourse")}
        </HeroButton>
      </>
    ) : (
      <HeroButton href={`${coursePath}#module-section-${assignment?.moduleId ?? ""}`}>
        <ArrowLeft className="h-4 w-4" /> {t("assignmentView.backToCourse")}
      </HeroButton>
    );

  const renderStudentActions = () => {
    if (!mine || !assignment) return null;
    const { window } = mine;

    if (!window.canSubmit) {
      const reason = window.reason ? BLOCK_REASON_TEXT[window.reason] : t("assignmentView.cannotSubmitNow");
      const Icon = window.reason === "GRADED" ? ShieldCheck : Lock;
      return (
        <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-[13.5px] text-slate-700">
          <Icon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-500" />
          <span>{reason}</span>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {window.wouldBeLate && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-900">
            <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600" />
            <span>{submission ? t("assignmentView.lateSubmitBannerEdit") : t("assignmentView.lateSubmitBannerNew")}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {submission ? (
            <>
              <button
                type="button"
                onClick={() => router.push(submitHref)}
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover"
              >
                <PencilLine className="h-4 w-4" /> {t("assignmentView.editSubmissionBtn")}
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={handleRemove}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
              >
                {removing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {t("assignmentView.removeSubmissionBtn")}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => router.push(submitHref)}
              className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover"
            >
              <Send className="h-4 w-4" /> {t("assignmentView.submitBtn")}
            </button>
          )}
        </div>
        {submission && <p className="text-center text-[12.5px] text-slate-500">{t("assignmentView.editTimestampHint")}</p>}
      </div>
    );
  };

  const renderStudentStatus = () => {
    if (!assignment || !mine) return null;
    return (
      <Card title={t("assignmentView.submissionStatusCard")} icon={ClipboardList}>
        <div className="divide-y divide-slate-100">
          <StatusRow label={t("assignmentView.submissionStatusCard")}>
            <StateBadge submission={submission} isPastDue={mine.window.isPastDue} />
          </StatusRow>
          <StatusRow label={t("assignmentView.gradingStatusRow")}>
            {mine.gradeHidden ? (
              <span className="flex items-center gap-1.5 text-slate-600">
                <EyeOff className="h-4 w-4 text-slate-400" /> {t("assignmentView.gradesPendingNote")}
              </span>
            ) : grade ? (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold text-sky-700">
                  {t("assignmentView.gradedScoreText", { score: formatScore(grade.score), max: formatScore(assignment.maxScore) })}
                </span>
                <StudentGradeHistoryButton courseId={courseId} category="ASSIGNMENT" sourceId={assignmentId} />
              </span>
            ) : (
              <span className="text-slate-600">{t("assignmentView.ungradedText")}</span>
            )}
          </StatusRow>
          {grade && (
            <StatusRow label={t("assignmentView.teacherFeedbackRow")} highlight>
              {grade.feedback ? (
                <div className="rounded-xl border border-sky-200 bg-white px-4 py-3">
                  <RichContent html={grade.feedback} className="!text-[13.5px]" />
                  {grade.gradedAt && (
                    <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-400">
                      <MessageSquareText className="h-3.5 w-3.5" /> {t("assignmentView.gradedAtPrefix", { date: formatDateTime(grade.gradedAt) })}
                    </p>
                  )}
                </div>
              ) : (
                <span className="text-slate-400">{t("assignmentView.noFeedbackText")}</span>
              )}
            </StatusRow>
          )}
          <StatusRow label={t("assignmentView.dueRow")}>
            {formatDateTimeLong(mine.window.dueAt ?? assignment.dueAt)}
            {(mine.window.hasPersonalDeadline ?? assignment.hasPersonalDeadline) && (
              <span className="ml-2 rounded-md bg-sky-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-sky-700">
                {t("assignmentView.statPersonalDue")}
              </span>
            )}
          </StatusRow>
          {assignment.allowLateSubmission && (mine.window.cutoffAt ?? assignment.cutoffAt) && (
            <StatusRow label={t("assignmentView.lateCutoffRow")}>{formatDateTimeLong(mine.window.cutoffAt ?? assignment.cutoffAt)}</StatusRow>
          )}
          <StatusRow label={t("assignmentView.timeRemainingRow")} highlight={remaining?.tone === "danger" && !submission}>
            {remaining && <span className={`font-semibold ${REMAIN_TONE[remaining.tone]}`}>{remaining.text}</span>}
          </StatusRow>
          <StatusRow label={t("assignmentView.lastModifiedRow")}>
            {submission ? (
              <span className="flex flex-wrap items-center gap-2">
                {formatDateTimeLong(submission.submittedAt)}
                {submission.isLate && (
                  <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-red-600">
                    {t("assignmentView.lateBadge")}
                  </span>
                )}
              </span>
            ) : (
              "—"
            )}
          </StatusRow>
          {submission && submission.firstSubmittedAt && submission.firstSubmittedAt !== submission.submittedAt && (
            <StatusRow label={t("assignmentView.firstSubmittedRow")}>{formatDateTimeLong(submission.firstSubmittedAt)}</StatusRow>
          )}
          {(assignment.allowTextSubmission || submission?.content) && (
            <StatusRow label={t("assignmentView.textSubmissionRow")}>
              {submission?.content ? <OnlineTextPreview html={submission.content} /> : <span className="text-slate-400">{t("assignmentView.noneYet")}</span>}
            </StatusRow>
          )}
          {(assignment.allowFileSubmission || submission?.file) && (
            <StatusRow label={t("assignmentView.attachmentRow")}>
              {submission?.file ? (
                <SubmissionFileRow file={submission.file} onPreview={setPreviewFile} />
              ) : (
                <span className="text-slate-400">{t("assignmentView.noneYet")}</span>
              )}
            </StatusRow>
          )}
        </div>
        <div className="border-t border-slate-100 px-5 py-4">{renderStudentActions()}</div>
      </Card>
    );
  };

  const renderTeacherTable = () => {
    if (!assignment || !teacherData) return null;
    const { summary, rows } = teacherData;
    const ungraded = rows.filter((r) => r.submission && !r.grade).length;
    const gradeHref = (id: string) => `${coursePath}/assignments/${assignmentId}/submissions/${id}`;
    const filters: { key: typeof filter; label: string; count: number }[] = [
      { key: "all", label: t("assignmentView.filterAll"), count: rows.length },
      { key: "ungraded", label: t("assignmentView.filterUngraded"), count: ungraded },
      { key: "graded", label: t("assignmentView.filterGraded"), count: summary.graded },
      { key: "late", label: t("assignmentView.filterLate"), count: summary.late },
      { key: "missing", label: t("assignmentView.filterMissing"), count: summary.notSubmitted },
    ];
    const visibleRows = rows.filter(({ submission: s, grade: g }) => {
      if (filter === "ungraded") return s && !g;
      if (filter === "graded") return Boolean(g);
      if (filter === "late") return s?.isLate;
      if (filter === "missing") return !s;
      return true;
    });
    const pageCount = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE));
    const currentPage = Math.min(page, pageCount);
    const pagedRows = visibleRows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
    return (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <StatTile label={t("assignmentView.tileStudents")} value={summary.enrolled} tone="slate" />
          <StatTile label={t("assignmentView.tileSubmitted")} value={summary.submitted} tone="emerald" />
          <StatTile label={t("assignmentView.tileLate")} value={summary.late} tone="amber" />
          <StatTile label={t("assignmentView.tileMissing")} value={summary.notSubmitted} tone="red" />
          <StatTile label={t("assignmentView.tileGraded")} value={summary.graded} tone="sky" />
        </div>

        <Card title={t("assignmentView.studentSubmissionsCard")} icon={Users} centerTitle>
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">{t("assignmentView.noStudentsInCourse")}</p>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-4 py-2.5">
                {filters.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => {
                      setFilter(f.key);
                      setPage(1);
                    }}
                    className={`rounded-full px-3 py-1 text-[12.5px] font-semibold transition ${
                      filter === f.key ? "bg-brand text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label} <span className={filter === f.key ? "text-blue-100" : "text-slate-400"}>{f.count}</span>
                  </button>
                ))}
              </div>
              <table className="w-full min-w-[860px] text-left text-[13px]">
                <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">{t("assignmentView.colStudent")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colStatus")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colSubmittedAt")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colWork")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("assignmentView.colScore")}</th>
                    <th className="px-5 py-2.5 text-center font-semibold">{t("assignmentView.colGrading")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-[13px] text-slate-400">
                        {t("assignmentView.noStudentsInFilter")}
                      </td>
                    </tr>
                  )}
                  {pagedRows.map(({ student, submission: s, grade: g, override, isPastDue }) => {
                    const lateBy = s?.isLate ? timeRemainingLabel(override?.dueAt ?? assignment.dueAt, s, now) : null;
                    return (
                      <tr key={student.id} className={`align-middle ${s?.isLate ? "bg-amber-50/40" : ""}`}>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2.5">
                            {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
                            <img
                              src={student.avatarUrl || "/images/student.webp"}
                              alt=""
                              className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200"
                            />
                            <span className="min-w-0">
                              <span className="block truncate font-semibold text-slate-800">{student.fullName}</span>
                              <span className="block truncate text-[11.5px] text-slate-500">{student.email}</span>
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
                          <StateBadge submission={s} isPastDue={isPastDue ?? teacherData.window.isPastDue} fixed />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">
                          {s ? (
                            <>
                              {formatDateTime(s.submittedAt)}
                              {lateBy && <span className="block text-[11.5px] font-semibold text-red-600">{lateBy.text}</span>}
                              {s.firstSubmittedAt && s.firstSubmittedAt !== s.submittedAt && (
                                <span className="block text-[11.5px] text-slate-400">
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
                                  onClick={() => setViewing(s)}
                                  className="inline-flex h-8 w-[176px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Eye className="h-3.5 w-3.5 shrink-0" /> {t("assignmentView.viewWorkBtn")}
                                </button>
                              )}
                              {s.file && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewFile(s.file)}
                                  title={s.file.fileName}
                                  className="inline-flex h-8 w-[176px] items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/60 px-2.5 text-[12px] font-semibold text-brand hover:bg-blue-50"
                                >
                                  <Paperclip className="h-3.5 w-3.5 shrink-0" />
                                  <span className="min-w-0 truncate">{s.file.fileName}</span>
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center font-semibold text-slate-800">
                          {g && assignment.gradeItemId ? (
                            <button
                              type="button"
                              onClick={() => setHistoryFor({ student, submissionId: s?.id ?? null })}
                              title={t("assignmentView.viewGradeHistoryTitle")}
                              className="rounded-md px-1.5 py-0.5 underline decoration-dotted decoration-slate-300 underline-offset-4 transition hover:bg-slate-100"
                            >
                              {formatScore(g.score)}/{formatScore(assignment.maxScore)}
                            </button>
                          ) : g ? (
                            `${formatScore(g.score)}/${formatScore(assignment.maxScore)}`
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-5 py-3 text-center">
                          {s ? (
                            <button
                              type="button"
                              onClick={() => router.push(gradeHref(s.id))}
                              className={`inline-flex h-9 w-[124px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-[12.5px] font-semibold transition ${
                                s.status === "GRADED"
                                  ? "border border-brand/40 bg-white text-brand hover:bg-blue-50"
                                  : "bg-brand text-white hover:bg-brand-hover"
                              }`}
                            >
                              <PencilLine className="h-3.5 w-3.5" />{" "}
                              {s.status === "GRADED" ? t("assignmentView.editScoreBtn") : t("assignmentView.gradeNowBtn")}
                            </button>
                          ) : !g && assignment.gradeItemId && assignment.status !== "DRAFT" && !isArchived ? (
                            <button
                              type="button"
                              onClick={() => setGradeFor(student)}
                              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <PencilLine className="h-3.5 w-3.5" /> {t("assignmentView.enterScoreBtn")}
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                          {!isArchived && assignment.status !== "CLOSED" && (
                            <button
                              type="button"
                              onClick={() => setOverrideFor({ student, current: override ?? null })}
                              className="mt-1.5 inline-flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline"
                            >
                              <CalendarPlus className="h-3.5 w-3.5" />{" "}
                              {override ? t("assignmentView.editOverrideLink") : t("assignmentView.addOverrideLink")}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {visibleRows.length > PAGE_SIZE && (
                <Pagination
                  page={currentPage}
                  pageCount={pageCount}
                  from={(currentPage - 1) * PAGE_SIZE + 1}
                  to={Math.min(currentPage * PAGE_SIZE, visibleRows.length)}
                  total={visibleRows.length}
                  onChange={setPage}
                />
              )}
            </div>
          )}
        </Card>
      </>
    );
  };

  return (
    <CourseShell
      course={course}
      courseId={courseId}
      role={role}
      backHref={backHref}
      activeModuleId={assignment?.moduleId}
      pageTitle={assignment?.title}
    >
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: ClipboardList,
            primary: course?.name ?? t("assignmentView.fallbackCourse"),
            primaryHref: coursePath,
            secondary: topic?.title,
            secondaryHref: topic ? `${coursePath}#module-section-${topic.id}` : undefined,
          }}
          title={assignment?.title ?? t("assignmentView.brandAssignment")}
          stats={heroStats()}
          brandTag={t("assignmentView.brandAssignment")}
          status={heroStatus}
          actions={heroActions}
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel={t("assignmentView.backToCourse")} />
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">{error}</div>
        ) : !assignment ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <Card title={t("assignmentView.instructionsCard")} icon={FileText}>
                {assignment.description ? (
                  <RichContent html={assignment.description} className="px-5 py-4 !text-[14.5px] text-slate-700" />
                ) : assignment.descriptionHidden ? (
                  <p className="px-5 py-6 text-[13.5px] italic text-slate-500">
                    {t("assignmentView.hiddenUntilOpen", { date: formatDateTime(assignment.openAt) })}
                  </p>
                ) : (
                  <p className="px-5 py-6 text-[13.5px] italic text-slate-400">{t("assignmentView.noDescription")}</p>
                )}
              </Card>

              {role === "STUDENT" ? renderStudentStatus() : renderTeacherTable()}
              {historyFor && assignment.gradeItemId && (
                <TeacherGradeHistoryModal
                  courseId={courseId}
                  gradeItemId={assignment.gradeItemId}
                  category="ASSIGNMENT"
                  student={historyFor.student}
                  activityTitle={assignment.title}
                  editHref={
                    historyFor.submissionId
                      ? `${coursePath}/assignments/${assignmentId}/submissions/${historyFor.submissionId}`
                      : `${coursePath}?tab=grades`
                  }
                  editLabel={historyFor.submissionId ? t("assignmentView.openGradingPage") : t("assignmentView.editInGradebook")}
                  onClose={() => setHistoryFor(null)}
                />
              )}
            </div>

            <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
              <Card title={t("assignmentView.infoCard")} icon={Info}>
                <div className="py-2">
                  <InfoRow icon={CalendarDays} label={t("assignmentView.infoOpenAt")} value={formatDateTime(assignment.openAt)} />
                  <InfoRow
                    icon={CalendarClock}
                    label={assignment.hasPersonalDeadline ? t("assignmentView.infoPersonalDue") : t("assignmentView.dueRow")}
                    value={formatDateTime(assignment.dueAt)}
                  />
                  {assignment.allowLateSubmission && assignment.cutoffAt && (
                    <InfoRow icon={CalendarClock} label={t("assignmentView.lateCutoffRow")} value={formatDateTime(assignment.cutoffAt)} />
                  )}
                  {role === "TEACHER" && assignment.manualGradeRelease && (
                    <InfoRow
                      icon={Megaphone}
                      label={t("assignmentView.infoGradeRelease")}
                      value={
                        assignment.gradesReleasedAt ? (
                          <span className="text-emerald-700">{t("assignmentView.infoReleasedAt", { date: formatDateTime(assignment.gradesReleasedAt) })}</span>
                        ) : (
                          <span className="text-amber-700">{t("assignmentView.infoManualHidden")}</span>
                        )
                      }
                    />
                  )}
                  <InfoRow icon={Award} label={t("assignmentView.infoMaxScore")} value={t("assignmentView.statPoints", { score: formatScore(assignment.maxScore) })} />
                  <InfoRow icon={FileUp} label={t("assignmentView.infoSubmissionType")} value={submissionTypesLabel(assignment)} />
                  <InfoRow
                    icon={Clock}
                    label={t("assignmentView.infoLatePolicy")}
                    value={
                      assignment.allowLateSubmission ? (
                        <span className="text-emerald-700">
                          {assignment.cutoffAt
                            ? t("assignmentView.infoLateAllowedCutoff", { date: formatDateTime(assignment.cutoffAt) })
                            : t("assignmentView.infoLateAllowed")}
                        </span>
                      ) : (
                        <span className="text-slate-700">{t("assignmentView.infoLateDisallowed")}</span>
                      )
                    }
                  />
                  {topic && <InfoRow icon={ClipboardList} label={t("assignmentView.infoTopic")} value={topic.title} />}
                </div>
              </Card>

              {role === "STUDENT" && assignment.allowFileSubmission && mine && (
                <Card title={t("assignmentView.fileRulesCard")} icon={ShieldCheck}>
                  <ul className="space-y-2 px-5 py-4 text-[13px] text-slate-600">
                    {[
                      t("assignmentView.fileRuleSingle"),
                      t("assignmentView.fileRuleMaxSize", { size: formatFileSize(mine.rules.maxFileBytes) }),
                      t("assignmentView.fileRuleBlocked", { exts: mine.rules.blockedExtensions.slice(0, 6).join(", ") }),
                      t("assignmentView.fileRulePrivate"),
                    ].map((rule, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </aside>
          </div>
        )}
      </main>

      {gradeFor && assignment?.gradeItemId && (
        <ManualGradeDialog
          courseId={courseId}
          gradeItemId={assignment.gradeItemId}
          maxScore={assignment.maxScore}
          student={gradeFor}
          onClose={() => setGradeFor(null)}
          onSaved={() => {
            setGradeFor(null);
            void load();
          }}
        />
      )}
      {overrideFor && assignment && (
        <OverrideDialog
          courseId={courseId}
          assignment={assignment}
          student={overrideFor.student}
          current={overrideFor.current}
          onClose={() => setOverrideFor(null)}
          onSaved={() => {
            setOverrideFor(null);
            void load();
          }}
        />
      )}

      <DocumentPreview
        resourceId={previewFile?.id ?? null}
        isOpen={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        initialFileName={previewFile?.fileName}
        initialFileSize={previewFile?.fileSizeBytes}
        initialMimeType={previewFile?.mimeType}
      />

      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={viewing ? t("assignmentView.studentWorkModalTitle", { name: viewing.student.fullName }) : ""}
        widthClass="max-w-[860px]"
      >
        {viewing && (
          <div className="space-y-3">
            <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-500">
              {t("assignmentView.submittedAtPrefix", { date: formatDateTime(viewing.submittedAt) })}
              {viewing.isLate && (
                <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-red-600">
                  {t("assignmentView.lateBadge")}
                </span>
              )}
            </p>
            <div className="max-h-[65vh] overflow-y-auto rounded-xl border border-slate-200 px-5 py-4">
              <RichContent html={viewing.content} />
            </div>
          </div>
        )}
      </Modal>
    </CourseShell>
  );
}
