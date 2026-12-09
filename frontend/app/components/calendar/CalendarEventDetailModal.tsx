"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  Edit2,
  Flag,
  Hourglass,
  Link2,
  ListChecks,
  Loader2,
  MapPin,
  RotateCcw,
  Star,
  Tag,
  Timer,
  Trash2,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { deleteCalendarEvent, updateCalendarEvent } from "@/lib/api/calendar-api";
import { Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { formatScore } from "@/lib/format-number";
import { calendarCourseLabel, deadlineActionLabel, eventSpan } from "./calendar-helpers";
import { fmtDayLong as fmtDate, fmtTime, kindOf, type EventKind as Kind } from "./calendar-model";
import RichContent from "@/components/content/RichContent";

interface CalendarEventDetailModalProps {
  event: CalendarEventDto | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (event: CalendarEventDto) => void;
  onDeleted: (eventId: string) => void;
  onTaskToggled?: (updated: CalendarEventDto) => void;
  activityHref?: (event: CalendarEventDto) => string | null;
  courseHref?: (courseId: string) => string;
  openedAt?: number;
  role?: "TEACHER" | "STUDENT";
}

const KIND_STYLE: Record<Kind, { badge: string; icon: LucideIcon }> = {
  ASSIGNMENT: { badge: "bg-rose-50 text-rose-700", icon: ClipboardList },
  QUIZ: { badge: "bg-violet-50 text-violet-700", icon: ListChecks },
  COURSE: { badge: "bg-brand-soft text-brand", icon: Users },
  PERSONAL: { badge: "bg-emerald-50 text-emerald-700", icon: User },
  TASK: { badge: "bg-amber-50 text-amber-800", icon: CheckCircle2 },
};

/** Màu nhãn trạng thái (nền sáng của Dialog) */
const TONE = {
  neutral: "bg-slate-100 text-slate-600",
  success: "bg-success-soft text-emerald-700",
  danger: "bg-danger-soft text-rose-700",
  warning: "bg-warning-soft text-amber-700",
} as const;

function timeText(evt: CalendarEventDto): string {
  const s = new Date(evt.startAt);
  const e = new Date(evt.endAt);
  if (evt.withoutDuration || s.getTime() === e.getTime()) return `${fmtDate(s)}, ${fmtTime(s)}`;
  if (s.toDateString() === e.toDateString()) return `${fmtDate(s)}, ${fmtTime(s)} – ${fmtTime(e)}`;
  return `${fmtDate(s)}, ${fmtTime(s)} → ${fmtDate(e)}, ${fmtTime(e)}`;
}

export default function CalendarEventDetailModal({
  event,
  isOpen,
  onClose,
  onEdit,
  onDeleted,
  onTaskToggled,
  activityHref,
  courseHref,
  openedAt,
  role,
}: CalendarEventDetailModalProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<"delete" | "toggle" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [prevId, setPrevId] = useState<string | null>(null);
  if ((event?.id ?? null) !== prevId) {
    setPrevId(event?.id ?? null);
    setConfirmDelete(false);
    setError(null);
  }

  if (!isOpen || !event) return null;

  const kind = kindOf(event);
  const style = KIND_STYLE[kind];
  const HeaderIcon = style.icon;
  const isDeadline = kind === "ASSIGNMENT" || kind === "QUIZ";
  const act = event.activity;
  const due = new Date(event.startAt).getTime();
  const isPastDue = isDeadline && openedAt !== undefined && openedAt > 0 && due < openedAt;
  const isClosed = event.sourceStatus === "CLOSED";
  const linkedCourse = event.course ?? event.tagCourse;
  const courseLink = linkedCourse && courseHref ? courseHref(linkedCourse.id) : null;
  const linked = event.linkedActivity ?? null;
  const linkedHref =
    linked && event.courseId && courseHref
      ? `${courseHref(event.courseId)}/${linked.type === "LESSON" ? "lessons" : linked.type === "ASSIGNMENT" ? "assignments" : "quizzes"}/${linked.id}`
      : null;
  const sourceHref = isDeadline && activityHref ? activityHref(event) : linkedHref;
  const canManage = event.canEdit && event.sourceType === "MANUAL";
  const displayTitle = act?.title ?? event.title;
  const span = eventSpan(event);
  const showSpan = span.multiDay || (isDeadline && Boolean(act));

  const handleToggleTask = async () => {
    if (event.itemType !== "TASK" || busy) return;
    try {
      setBusy("toggle");
      setError(null);
      const updated = await updateCalendarEvent(event.id, { isCompleted: !event.isCompleted });
      onTaskToggled?.(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("calendar.detail.updateStatusFailed"));
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    try {
      setBusy("delete");
      setError(null);
      await deleteCalendarEvent(event.id);
      onDeleted(event.id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t("calendar.detail.deleteFailed"));
      setConfirmDelete(false);
    } finally {
      setBusy(null);
    }
  };

  const my = act?.my;
  const pendingOverdue =
    isPastDue && !isClosed && Boolean(my) && (kind === "ASSIGNMENT" ? my?.state === "NOT_SUBMITTED" : my?.state !== "ATTEMPTED");

  const statusChip = (() => {
    if (!isDeadline) return null;
    if (isClosed) return { text: t("calendar.detail.statusClosed"), cls: TONE.neutral };
    if (act?.my) {
      const m = act.my;
      if (kind === "ASSIGNMENT") {
        if (m.state === "GRADED") return { text: t("calendar.detail.statusGraded"), cls: TONE.success };
        if (m.state === "SUBMITTED") {
          return {
            text: m.isLate ? t("calendar.detail.statusSubmittedLate") : t("calendar.detail.statusSubmitted"),
            cls: TONE.success,
          };
        }
        return isPastDue
          ? {
              text: act.allowLateSubmission ? t("calendar.detail.statusOverdueLate") : t("calendar.detail.statusOverdue"),
              cls: TONE.danger,
            }
          : { text: t("calendar.detail.statusNotSubmitted"), cls: TONE.neutral };
      }
      if (m.inProgress) return { text: t("calendar.detail.statusInProgress"), cls: TONE.warning };
      if (m.state === "ATTEMPTED") {
        return {
          text: t("calendar.detail.statusAttempted", { used: m.attemptsUsed, max: act.maxAttempts ?? "?" }),
          cls: TONE.success,
        };
      }
      return isPastDue
        ? { text: t("calendar.detail.statusOverdue"), cls: TONE.danger }
        : { text: t("calendar.detail.statusNotAttempted"), cls: TONE.neutral };
    }
    return isPastDue
      ? { text: t("calendar.detail.statusPastDue"), cls: TONE.neutral }
      : { text: t("calendar.detail.statusOpen"), cls: TONE.neutral };
  })();

  const goLabel = (() => {
    if (!isDeadline) {
      if (!linked) return "";
      return linked.type === "LESSON"
        ? t("calendar.detail.goToLesson")
        : linked.type === "ASSIGNMENT"
          ? t("calendar.detail.goToAssignment")
          : t("calendar.detail.goToQuiz");
    }
    if (event.sourceStatus === "CLOSED") return t("calendar.detail.goToActivity");
    return deadlineActionLabel(event, role ?? "STUDENT");
  })();

  const overview: { icon: LucideIcon; label: string; value: string }[] = [];
  if (act) {
    if (act.maxScore) overview.push({ icon: Star, label: t("calendar.detail.maxScoreLabel"), value: formatScore(act.maxScore) });
    if (kind === "QUIZ") {
      overview.push({
        icon: Timer,
        label: t("calendar.detail.timeLimitLabel"),
        value: act.durationMinutes ? t("calendar.detail.minutesVal", { mins: act.durationMinutes }) : t("common.unlimited"),
      });
      overview.push({
        icon: RotateCcw,
        label: t("calendar.detail.attemptsLabel"),
        value: t("calendar.detail.attemptsVal", { count: act.maxAttempts ?? 1 }),
      });
    } else {
      overview.push({
        icon: Hourglass,
        label: t("calendar.detail.lateSubLabel"),
        value: act.allowLateSubmission ? t("calendar.detail.allowed") : t("calendar.detail.notAllowed"),
      });
    }
  }

  const footer = (
    <>
      <div className="mr-auto flex items-center gap-2">
        {canManage && !confirmDelete && (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-danger transition hover:bg-danger-soft"
          >
            <Trash2 className="h-4 w-4" aria-hidden /> {t("common.delete")}
          </button>
        )}
        {kind === "TASK" && event.canEdit && (
          <button
            type="button"
            onClick={handleToggleTask}
            disabled={busy !== null}
            aria-pressed={event.isCompleted}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
          >
            {busy === "toggle" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : event.isCompleted ? (
              <Circle className="h-4 w-4" aria-hidden />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
            )}
            {event.isCompleted ? t("calendar.detail.markUndoneBtn") : t("calendar.detail.markDoneBtn")}
          </button>
        )}
      </div>
      {canManage && (
        <button
          type="button"
          onClick={() => {
            onClose();
            onEdit(event);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <Edit2 className="h-4 w-4" aria-hidden /> {t("common.edit")}
        </button>
      )}
      {!sourceHref && kind === "COURSE" && courseLink && (
        <Link
          href={courseLink}
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand bg-white px-3.5 py-2 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
        >
          <BookOpen className="h-4 w-4" aria-hidden /> {t("calendar.detail.openCourseBtn")}
        </Link>
      )}
      {sourceHref ? (
        <Link
          href={sourceHref}
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-brand-hover"
        >
          {goLabel} <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        !canManage &&
        !(kind === "COURSE" && courseLink) && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            {t("common.close")}
          </button>
        )
      )}
    </>
  );

  // NC-C2: dùng Dialog chung (giữ tiêu điểm, Esc, aria-modal, khóa cuộn) — loại mục / trạng thái hiện thành nhãn màu
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={<span className={event.isCompleted ? "line-through opacity-80" : undefined}>{displayTitle}</span>}
      description={
        <span className="flex flex-wrap items-center gap-2 text-[12px] font-semibold">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 ${style.badge}`}>
            <HeaderIcon className="h-3.5 w-3.5" aria-hidden />
            {t(`calendar.kinds.${kind}`)}
          </span>
          {statusChip && <span className={`rounded-full px-2 py-0.5 ${statusChip.cls}`}>{statusChip.text}</span>}
          {kind === "TASK" && (
            <span className={`rounded-full px-2 py-0.5 ${event.isCompleted ? TONE.success : TONE.neutral}`}>
              {event.isCompleted ? t("calendar.detail.taskDone") : t("calendar.detail.taskTodo")}
            </span>
          )}
        </span>
      }
      footer={footer}
    >
      {error && (
        <p role="alert" className="mb-4 flex items-center gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger-hover">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {error}
        </p>
      )}

      <ul className="space-y-2.5 text-[13.5px] text-slate-700">
        {showSpan ? (
          <>
            <SpanLine
              icon={Clock}
              label={t("calendar.detail.startLabel")}
              hint={isDeadline ? (kind === "QUIZ" ? t("calendar.detail.openQuizHint") : t("calendar.detail.openAssignHint")) : undefined}
              date={span.start}
            />
            <SpanLine
              icon={Flag}
              label={t("calendar.detail.endLabel")}
              hint={isDeadline ? (kind === "QUIZ" ? t("calendar.detail.dueQuizHint") : t("calendar.detail.dueAssignHint")) : undefined}
              date={span.end}
              danger={pendingOverdue}
            />
          </>
        ) : (
          <InfoLine icon={Clock}>
            <span className={`font-semibold ${isPastDue && !isClosed ? "text-rose-600" : "text-slate-800"}`}>{timeText(event)}</span>
          </InfoLine>
        )}
        {linkedCourse && (
          <InfoLine icon={kind === "PERSONAL" || kind === "TASK" ? Tag : BookOpen}>
            {kind === "PERSONAL" || kind === "TASK" ? t("calendar.detail.taggedWithPrefix") : ""}
            {courseLink ? (
              <Link href={courseLink} onClick={onClose} className="font-semibold text-brand hover:underline">
                {calendarCourseLabel(linkedCourse)}
              </Link>
            ) : (
              <span className="font-semibold text-slate-800">{calendarCourseLabel(linkedCourse)}</span>
            )}
          </InfoLine>
        )}
        {event.location && <InfoLine icon={MapPin}>{event.location}</InfoLine>}
        {linked && (
          <InfoLine icon={Link2}>
            {linked.type === "LESSON"
              ? t("calendar.modal.linkLesson")
              : linked.type === "ASSIGNMENT"
                ? t("calendar.modal.linkAssignment")
                : t("calendar.modal.linkQuiz")}
            :{" "}
            {linkedHref ? (
              <Link href={linkedHref} onClick={onClose} className="font-semibold text-brand hover:underline">
                {linked.title}
              </Link>
            ) : (
              <span className="font-semibold text-slate-800">{linked.title}</span>
            )}
            {linked.status === "DRAFT" && (
              <span className="ml-1.5 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">
                {t("calendar.detail.draftBadge")}
              </span>
            )}
          </InfoLine>
        )}
      </ul>

      {overview.length > 0 && (
        <div className={`mt-4 grid gap-2 ${overview.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {overview.map((o) => (
            <div key={o.label} className="rounded-xl border border-slate-200 px-3 py-2">
              <p className="flex items-center gap-1 text-[11.5px] font-semibold text-slate-500">
                <o.icon className="h-3.5 w-3.5" aria-hidden /> {o.label}
              </p>
              <p className="mt-0.5 text-[13px] font-bold tabular-nums text-slate-800">{o.value}</p>
            </div>
          ))}
        </div>
      )}

      {act?.stats && (
        <div className="mt-3 rounded-xl border border-slate-200 px-3.5 py-3">
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="font-semibold text-slate-600">
              {kind === "ASSIGNMENT" ? t("calendar.detail.studentsSubmitted") : t("calendar.detail.studentsAttempted")}
            </span>
            <span className="font-bold tabular-nums text-slate-800">
              {act.stats.done}/{act.stats.total}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${act.stats.total ? Math.round((act.stats.done / act.stats.total) * 100) : 0}%` }}
            />
          </div>
        </div>
      )}

      {(act?.descriptionHtml || event.description) && (
        <div className="mt-4">
          <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-500">
            {isDeadline ? t("calendar.detail.activityDescHeading") : t("calendar.detail.notesHeading")}
          </p>
          {act?.descriptionHtml ? (
            <RichContent
              html={act.descriptionHtml}
              className="max-h-64 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 !text-[13.5px] leading-relaxed text-slate-700"
            />
          ) : (
            <p className="whitespace-pre-wrap rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-[13.5px] leading-relaxed text-slate-700">
              {event.description}
            </p>
          )}
        </div>
      )}

      {confirmDelete && (
        <div role="alert" className="mt-4 rounded-xl border border-danger/20 bg-danger-soft/70 p-3.5">
          <p className="text-[13px] font-semibold text-rose-800">
            {kind === "TASK" ? t("calendar.detail.confirmDeleteTask") : t("calendar.detail.confirmDeleteEvent")}{" "}
            {t("calendar.detail.irreversibleNote")}
          </p>
          <div className="mt-2.5 flex gap-2">
            <button
              type="button"
              onClick={handleDelete}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-danger px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-danger-hover disabled:opacity-60"
            >
              {busy === "delete" && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {kind === "TASK" ? t("calendar.detail.deleteTaskBtn") : t("calendar.detail.deleteEventBtn")}
            </button>
            <button
              type="button"
              data-autofocus
              onClick={() => setConfirmDelete(false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              {t("calendar.detail.noBtn")}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function InfoLine({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function SpanLine({
  icon,
  label,
  hint,
  date,
  danger,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  date: Date;
  danger?: boolean;
}) {
  return (
    <InfoLine icon={icon}>
      <span className="text-slate-500">
        {label}
        {hint && <span className="text-slate-500"> ({hint})</span>}:
      </span>{" "}
      <span className={`whitespace-nowrap font-semibold ${danger ? "text-rose-600" : "text-slate-800"}`}>
        {fmtDate(date)}, {fmtTime(date)}
      </span>
    </InfoLine>
  );
}
