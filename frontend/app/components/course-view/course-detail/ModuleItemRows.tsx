"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CheckSquare, Circle, ClipboardList, Download, ExternalLink, Eye, EyeOff, FileText, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { ResourceDto, LessonDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import { triggerResourceDownload } from "@/lib/api/resource-api";
import { LESSON_TYPE_META, fileTypeLabel } from "@/lib/lesson-types";
import { formatFileSize, formatScore } from "@/lib/format-number";
import { formatDateAndTime } from "@/lib/format-date";
import { submissionStateLabel } from "@/lib/assignment-utils";
import RichContent from "@/components/content/RichContent";
import { KebabMenu, cn, type KebabMenuItem } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { useI18n } from "@/lib/i18n";
import type { CourseRole } from "../CourseShell";
import type { ContentActions } from "./useContentActions";
import { HiddenPill, MetaChip, RowShell, StatePill } from "./RowShell";
import type { NativeDragHandlers } from "./useNativeDrag";

/** Bối cảnh chung của mọi dòng trong trang chi tiết khóa học */
export interface RowContext {
  courseId: string;
  coursePath: string;
  role: CourseRole;
  editMode: boolean;
  isArchived: boolean;
  /** Mốc thời gian mở trang — so hạn nộp ổn định trong một lần xem */
  openedAt: number;
  actions: ContentActions;
  onPreview: (resource: ResourceDto) => void;
}

interface RowProps {
  ctx: RowContext;
  draggable: boolean;
  drag: NativeDragHandlers;
  /** Tay nắm sắp xếp (chỉ có khi được kéo) */
  handle: ReactNode;
  lifted: boolean;
  /** Mục menu Lên / Xuống */
  moveItems: KebabMenuItem[];
}

const TITLE_LINK = "text-[15px] font-semibold leading-snug text-brand hover:underline";

export function LessonRow({ ctx, lesson, draggable, drag, handle, lifted, moveItems }: RowProps & { lesson: LessonDto }) {
  const { t } = useI18n();
  const router = useRouter();
  const { role, editMode, isArchived, actions } = ctx;
  const meta = LESSON_TYPE_META[lesson.type] ?? LESSON_TYPE_META.PAGE;
  const Icon = meta.icon;
  const settings = lesson.settings ?? {};
  const hidden = lesson.status !== "PUBLISHED";
  const viewHref = `${ctx.coursePath}/lessons/${lesson.id}`;
  const editHref = `/teacher/content/courses/${ctx.courseId}/lessons/${lesson.id}/edit`;
  const file = lesson.type === "FILE" ? lesson.resources?.[0] : undefined;
  const fileInfo = file
    ? [settings.showSize !== false && formatFileSize(file.fileSizeBytes), settings.showType !== false && fileTypeLabel(file.fileName, file.mimeType)]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <RowShell draggable={draggable} hidden={hidden} drag={drag} lifted={lifted}>
      {handle}
      {lesson.type === "LABEL" ? (
        <div className="min-w-0 flex-1">
          <RichContent html={lesson.content} />
        </div>
      ) : (
        <>
          <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", meta.iconClass, hidden && "opacity-60")}>
            <Icon className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">{meta.label}</p>
            <Link href={viewHref} className={TITLE_LINK}>
              {lesson.title}
            </Link>
            {fileInfo && <span className="ml-2 text-[12px] text-slate-600">{fileInfo}</span>}
            {lesson.type === "URL" && lesson.externalUrl && (
              <a
                href={lesson.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-0.5 flex w-fit max-w-full items-center gap-1 truncate text-[12px] text-sky-700 hover:underline"
              >
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{lesson.externalUrl}</span>
              </a>
            )}
            {settings.showDescription && lesson.description && (
              <RichContent html={lesson.description} className="mt-1.5 !text-[13.5px] text-slate-600" />
            )}
            {lesson.type === "FOLDER" && settings.folderDisplay === "INLINE" && (lesson.resources?.length ?? 0) > 0 && (
              <ul className="mt-2 space-y-1 rounded-lg border border-slate-200 bg-white p-2">
                {lesson.resources!.map((r) => (
                  <li key={r.id} className="flex items-center gap-2 text-[13px]">
                    <FileText className="h-4 w-4 shrink-0 text-sky-600" aria-hidden />
                    <button
                      type="button"
                      onClick={() => ctx.onPreview(r)}
                      className="min-w-0 flex-1 truncate text-left text-brand hover:underline"
                    >
                      {r.fileName}
                    </button>
                    <span className="text-[11.5px] text-slate-600">{formatFileSize(r.fileSizeBytes)}</span>
                    <button
                      type="button"
                      onClick={() => triggerResourceDownload(r.id, r.fileName).catch(() => toast.error(t("courseDetail.errDownloadFile")))}
                      aria-label={t("courseDetail.downloadFileAria", { name: r.fileName })}
                      className="grid h-6 w-6 place-items-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <div className="flex shrink-0 items-center gap-1.5">
        {role === "STUDENT" && lesson.type !== "LABEL" && isArchived && lesson.isCompleted && (
          <span className="inline-flex select-none items-center gap-1.5 rounded-lg border border-emerald-200 bg-success-soft px-2.5 py-1 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
            <span>{t("courseDetail.completed")}</span>
          </span>
        )}
        {role === "STUDENT" && lesson.type !== "LABEL" && !isArchived && (
          <button
            type="button"
            onClick={() => actions.toggleStudentProgress(lesson)}
            aria-pressed={!!lesson.isCompleted}
            title={lesson.isCompleted ? t("courseDetail.unmarkDoneTitle") : t("courseDetail.markDone")}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition",
              lesson.isCompleted ? "border-emerald-200 bg-success-soft text-emerald-700" : "border-slate-200 text-slate-600 hover:border-slate-400",
            )}
          >
            {lesson.isCompleted ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />
                <span>{t("courseDetail.completed")}</span>
              </>
            ) : (
              <>
                <Circle className="h-4 w-4 text-slate-300" aria-hidden />
                <span>{t("courseDetail.markDone")}</span>
              </>
            )}
          </button>
        )}

        {role === "TEACHER" && (
          <>
            {hidden && <HiddenPill label={t("courseDetail.hiddenFromStudents")} />}
            {editMode && (
              <KebabMenu
                items={[
                  { label: t("courseDetail.view"), icon: Eye, onClick: () => router.push(viewHref), hidden: lesson.type === "LABEL" },
                  { label: t("courseDetail.edit"), icon: Pencil, onClick: () => router.push(editHref) },
                  {
                    label: hidden ? t("courseDetail.showToStudents") : t("courseDetail.hideFromStudentsMenu"),
                    icon: hidden ? Eye : EyeOff,
                    onClick: () => actions.toggleLessonPublish(lesson),
                  },
                  ...moveItems,
                  { label: t("courseDetail.moveToTrashMenu"), icon: Trash2, tone: "danger", onClick: () => actions.deleteLessonToTrash(lesson) },
                ]}
              />
            )}
          </>
        )}
      </div>
    </RowShell>
  );
}

export function AssignmentRow({ ctx, assignment, draggable, drag, handle, lifted, moveItems }: RowProps & { assignment: AssignmentDto }) {
  const { t } = useI18n();
  const router = useRouter();
  const { role, editMode, actions } = ctx;
  const hidden = assignment.status === "DRAFT";
  const editHref = `/teacher/content/courses/${ctx.courseId}/lessons/new?section=${assignment.moduleId}&type=ASSIGNMENT&assignmentId=${assignment.id}`;
  const viewHref = `${ctx.coursePath}/assignments/${assignment.id}`;
  const isPastDue = new Date(assignment.dueAt).getTime() < ctx.openedAt;
  const studentState = role === "STUDENT" ? submissionStateLabel(assignment.mySubmission, { isPastDue }) : null;
  const stats = assignment.submissionStats;

  const menu: KebabMenuItem[] = [
    { label: t("courseDetail.viewSubmissions"), icon: Eye, onClick: () => router.push(viewHref) },
    ...moveItems,
    ...(assignment.status === "CLOSED" ? [actions.visibilityAction("assignment", assignment)] : []),
    ...(assignment.status !== "CLOSED" ? [{ label: t("courseDetail.editAssignment"), icon: Pencil, onClick: () => router.push(editHref) }] : []),
    ...(assignment.status === "DRAFT"
      ? [{ label: t("courseDetail.publishAssignment"), icon: Eye, onClick: () => actions.publishAssignment(assignment) }]
      : []),
    ...(assignment.status === "PUBLISHED"
      ? [{ label: t("courseDetail.closeAssignment"), icon: EyeOff, onClick: () => actions.closeAssignment(assignment) }]
      : []),
  ];

  return (
    <RowShell draggable={draggable} hidden={hidden} drag={drag} lifted={lifted}>
      {handle}
      <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pink-50 text-pink-600", hidden && "opacity-60")}>
        <ClipboardList className="h-5 w-5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-pink-700">{t("courseDetail.assignmentBadge")}</p>
        <Link href={viewHref} className={TITLE_LINK}>
          {assignment.title}
          {assignment.hiddenFromCourse && <span className="ml-2 text-xs text-slate-600">{t("courseDetail.hiddenSuffix")}</span>}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
          <span className={isPastDue && assignment.status === "PUBLISHED" ? "text-danger" : ""}>
            {t("courseDetail.dueAt", { time: formatDateAndTime(assignment.dueAt) })}
          </span>
          <span aria-hidden>·</span>
          <span>{t("courseDetail.maxScore", { score: formatScore(assignment.maxScore) })}</span>
          {assignment.status === "CLOSED" && <MetaChip>{t("courseDetail.closedBadge")}</MetaChip>}
          {role === "TEACHER" && stats && (
            <MetaChip>
              {t("courseDetail.submittedCount", { count: stats.submitted })}
              {stats.late > 0 && <span className="text-amber-700">{t("courseDetail.lateCount", { count: stats.late })}</span>}
            </MetaChip>
          )}
        </div>
        {assignment.description && (
          <RichContent html={assignment.description} className="mt-1.5 line-clamp-3 !text-[13px] text-slate-600" />
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {studentState && <StatePill tone={studentState.tone} label={studentState.label} />}
        {role === "TEACHER" && (
          <>
            {hidden && <HiddenPill label={t("courseDetail.draftBadge")} />}
            {editMode && <KebabMenu items={menu} />}
          </>
        )}
      </div>
    </RowShell>
  );
}

export function QuizRow({ ctx, quiz, draggable, drag, handle, lifted, moveItems }: RowProps & { quiz: QuizDto }) {
  const { t } = useI18n();
  const router = useRouter();
  const { role, editMode, actions } = ctx;
  const hidden = quiz.status === "DRAFT";
  const editHref = `/teacher/content/courses/${ctx.courseId}/lessons/new?section=${quiz.moduleId}&type=QUIZ&quizId=${quiz.id}`;
  const viewHref = `${ctx.coursePath}/quizzes/${quiz.id}`;
  const isPastDue = new Date(quiz.dueAt).getTime() < ctx.openedAt;
  const attempts = quiz.attemptStats;
  const mine = quiz.myAttempts;
  const quizState =
    role !== "STUDENT"
      ? null
      : mine?.inProgressAttemptId
        ? { label: t("courseDetail.quizInProgress"), tone: "warning" as const }
        : mine && mine.count > 0
          ? { label: t("courseDetail.quizDone"), tone: "success" as const }
          : isPastDue
            ? { label: t("courseDetail.quizOverdue"), tone: "danger" as const }
            : { label: t("courseDetail.quizNotDone"), tone: "neutral" as const };

  const menu: KebabMenuItem[] = [
    { label: t("courseDetail.viewQuizResults"), icon: Eye, onClick: () => router.push(viewHref) },
    ...moveItems,
    ...(quiz.status === "CLOSED" ? [actions.visibilityAction("quiz", quiz)] : []),
    ...(quiz.status !== "CLOSED" ? [{ label: t("courseDetail.editQuiz"), icon: Pencil, onClick: () => router.push(editHref) }] : []),
    ...(quiz.status === "DRAFT" ? [{ label: t("courseDetail.publishQuiz"), icon: Eye, onClick: () => actions.publishQuiz(quiz) }] : []),
    ...(quiz.status === "PUBLISHED" ? [{ label: t("courseDetail.closeQuiz"), icon: EyeOff, onClick: () => actions.closeQuiz(quiz) }] : []),
    ...(quiz.status === "CLOSED" ? [{ label: t("courseDetail.reopenQuiz"), icon: RotateCcw, onClick: () => actions.reopenQuiz(quiz) }] : []),
    // NC-A5: xóa mềm — đề chuyển vào thùng rác (lượt làm, điểm vẫn được giữ), không còn giới hạn chỉ đề nháp
    { label: t("courseDetail.deleteQuiz"), icon: Trash2, tone: "danger", onClick: () => actions.deleteQuizToTrash(quiz) },
  ];

  return (
    <RowShell draggable={draggable} hidden={hidden} drag={drag} lifted={lifted}>
      {handle}
      <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-600", hidden && "opacity-60")}>
        <CheckSquare className="h-5 w-5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">{t("courseDetail.quizBadge")}</p>
        <Link href={viewHref} className={TITLE_LINK}>
          {quiz.title}
          {quiz.hiddenFromCourse && <span className="ml-2 text-xs text-slate-600">{t("courseDetail.hiddenSuffix")}</span>}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
          <span className={isPastDue && quiz.status === "PUBLISHED" ? "text-danger" : ""}>
            {t("courseDetail.quizDueAt", { time: formatDateAndTime(quiz.dueAt) })}
          </span>
          <span aria-hidden>·</span>
          <span>{t("courseDetail.quizTotalScore", { score: formatScore(quiz.totalMaxScore) })}</span>
          <span aria-hidden>·</span>
          <span>{t("courseDetail.quizQuestionsCount", { count: quiz.questionCount })}</span>
          {quiz.durationMinutes ? (
            <>
              <span aria-hidden>·</span>
              <span>{t("courseDetail.quizDuration", { mins: quiz.durationMinutes })}</span>
            </>
          ) : null}
          {quiz.status === "CLOSED" && <MetaChip>{t("courseDetail.closedBadge")}</MetaChip>}
          {role === "TEACHER" && attempts && (
            <MetaChip title={t("courseDetail.quizAttemptedTitle", { submitted: attempts.submitted, total: attempts.total })}>
              {t("courseDetail.quizAttemptedBadge", { submitted: attempts.submitted, total: attempts.total })}
            </MetaChip>
          )}
        </div>
        {quiz.instructions && <RichContent html={quiz.instructions} className="mt-1.5 line-clamp-3 !text-[13px] text-slate-600" />}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {quizState && <StatePill tone={quizState.tone} label={quizState.label} />}
        {role === "TEACHER" && (
          <>
            {hidden && <HiddenPill label={t("courseDetail.draftBadge")} />}
            {editMode && <KebabMenu items={menu} />}
          </>
        )}
      </div>
    </RowShell>
  );
}
