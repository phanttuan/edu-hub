"use client";

import QuestionContent from "@/components/content/QuestionContent";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  Clock,
  Eye,
  FileText,
  Info,
  ListChecks,
  Loader2,
  Lock,
  BarChart3,
  Pencil,
  Play,
  Repeat,
  Shuffle,
  Timer,
  Trash2,
  Undo2,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";
import {
  ANSWER_REVIEW_LABEL,
  type QuizDto,
  type QuizQuestionDto,
  type MyQuizAttemptsResponse,
  type RegradeMode,
  type TeacherAttemptListResponse,
  type TeacherAttemptRowDto,
  type AttemptSummaryDto,
} from "@/lib/types/quiz";
import {
  deleteQuiz,
  deleteQuizAttempt,
  deleteQuizOverride,
  fetchMyQuizAttempts,
  fetchQuizAttempts,
  fetchQuizDetail,
  formatQuizApiError,
  isAnswersExposedError,
  regradeQuizQuestion,
  saveQuizOverride,
  startQuizAttempt,
  unpublishQuiz,
} from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { formatScore } from "@/lib/assignment-utils";
import { formatDateTime } from "@/lib/format-date";
import AccessDenied from "@/app/components/common/AccessDenied";
import Modal from "@/app/teacher/components/Modal";
import {
  ATTEMPT_BLOCK_TEXT,
  ATTEMPT_GRADING_LABEL,
  ATTEMPT_STATUS_LABEL,
  attemptDuration,
  formatCountdown,
  formatMinutes,
  scoreToneClass,
} from "@/lib/quiz-utils";
import { toast } from "@/app/components/common/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import RichContent from "@/components/content/RichContent";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { StudentAdjustedGradeNotice, TeacherGradeHistoryModal } from "./ActivityGradeHistory";
import { Badge, Card, InfoRow, PAGE_SIZE, Pagination, StatTile } from "./shared";

interface QuizViewProps {
  courseId: string;
  quizId: string;
  role: CourseRole;
  backHref: string;
}

function describeRemaining(ms: number, t: TranslateFn): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return m ? t("quizView.remHoursMinutes", { h, m }) : t("quizView.remHours", { h });
  if (m > 0) return s ? t("quizView.remMinutesSeconds", { m, s }) : t("quizView.remMinutes", { m });
  return t("quizView.remSeconds", { s });
}

function Countdown({ deadlineAt, offsetMs }: { deadlineAt: string; offsetMs: number }) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offsetMs), 1000);
    return () => window.clearInterval(id);
  }, [offsetMs]);
  const remain = new Date(deadlineAt).getTime() - now;
  return <span className="font-mono tabular-nums">{formatCountdown(remain)}</span>;
}

export default function QuizView({ courseId, quizId, role, backHref }: QuizViewProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf(role, courseId);
  const { course } = useCourseContent(courseId);

  const [quiz, setQuiz] = useState<QuizDto | null>(null);
  const [mine, setMine] = useState<MyQuizAttemptsResponse | null>(null);
  const [teacherData, setTeacherData] = useState<TeacherAttemptListResponse | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [regrading, setRegrading] = useState<QuizQuestionDto | null>(null);
  const [managing, setManaging] = useState<TeacherAttemptRowDto | null>(null);
  const [filter, setFilter] = useState<"all" | "attempted" | "inProgress" | "missing">("all");
  const [page, setPage] = useState(1);
  const [historyFor, setHistoryFor] = useState<{ id: string; fullName: string } | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    () =>
      Promise.all([
        fetchQuizDetail(courseId, quizId),
        role === "STUDENT" ? fetchMyQuizAttempts(courseId, quizId) : fetchQuizAttempts(courseId, quizId),
      ])
        .then(([q, extra]) => {
          setQuiz(q);
          let serverTime: string | undefined;
          if (role === "STUDENT") {
            const my = extra as MyQuizAttemptsResponse;
            setMine(my);
            serverTime = my.serverTime;
          } else {
            const teacher = extra as TeacherAttemptListResponse;
            setTeacherData(teacher);
            serverTime = teacher.serverTime;
          }
          if (serverTime) {
            const offset = new Date(serverTime).getTime() - Date.now();
            setOffsetMs(offset);
            setNow(Date.now() + offset);
          }
          setError("");
        })
        .catch((err) => {
          setForbidden(isForbiddenError(err));
          setError(formatQuizApiError(err, translate("quizView.loadFailed")));
        }),
    [courseId, quizId, role],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offsetMs), 60_000);
    return () => window.clearInterval(id);
  }, [offsetMs]);

  const topic = course?.modules.find((m) => m.id === quiz?.moduleId);
  const isArchived = course?.status === "ARCHIVED";

  const attemptHref = (attemptId: string) => `${coursePath}/quizzes/${quizId}/attempts/${attemptId}`;
  const resultHref = (attemptId: string) => (role === "STUDENT" ? `${attemptHref(attemptId)}/result` : attemptHref(attemptId));

  const handleStart = async () => {
    if (!quiz || !mine) return;
    const resuming = Boolean(mine.window.inProgressAttemptId);
    if (!resuming) {
      const dueAt = mine.window.dueAt ?? quiz.dueAt;
      const minutes = quiz.durationMinutes ? quiz.durationMinutes + (mine.override?.extraMinutes ?? 0) : null;
      const untilDueMs = new Date(dueAt).getTime() - (Date.now() + offsetMs);
      const durationMs = minutes ? minutes * 60_000 : null;
      const effectiveMs = durationMs === null ? untilDueMs : Math.min(durationMs, untilDueMs);
      const cutShort = durationMs !== null && untilDueMs < durationMs;
      const ok = await confirm({
        title: t("quizView.startConfirmTitle"),
        message: (
          <>
            {minutes
              ? t("quizView.startDurationNote", { duration: formatMinutes(minutes) })
              : t("quizView.startUnlimitedNote")}
            {cutShort && (
              <>
                <br />
                <span className="font-semibold text-amber-700">
                  {t("quizView.startCutShortWarn", {
                    due: formatDateTime(dueAt),
                    remaining: describeRemaining(effectiveMs, t),
                  })}
                </span>
              </>
            )}
            {!minutes && untilDueMs < 60 * 60_000 && (
              <>
                <br />
                <span className="font-semibold text-amber-700">
                  {t("quizView.startClosingSoonWarn", { remaining: describeRemaining(untilDueMs, t) })}
                </span>
              </>
            )}
            <br />
            {t("quizView.startAttemptNumber", {
              current: mine.window.attemptsUsed + 1,
              max: mine.window.maxAttempts ?? quiz.maxAttempts,
            })}
          </>
        ),
        confirmText: t("quizView.startConfirmBtn"),
        tone: cutShort ? "warning" : "primary",
      });
      if (!ok) return;
    }
    setStarting(true);
    try {
      const attempt = await startQuizAttempt(courseId, quizId);
      router.push(attemptHref(attempt.id));
    } catch (err) {
      toast.error(t("quizView.startFailedToast"), formatQuizApiError(err, t("quizView.reloadAndRetry")));
      void load();
    } finally {
      setStarting(false);
    }
  };

  const totalAttempts = teacherData ? teacherData.rows.reduce((sum, r) => sum + r.attemptCount, 0) : 0;

  const handleUnpublish = async () => {
    if (!quiz) return;
    const ok = await confirm({
      title: t("quizView.unpublishTitle"),
      message: t("quizView.unpublishMsg"),
      confirmText: t("quizView.unpublishConfirm"),
      tone: "warning",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await unpublishQuiz(courseId, quizId);
      toast.success(t("quizView.unpublishedToast"), t("quizView.unpublishedDesc"));
      await load();
    } catch (err) {
      toast.error(t("quizView.unpublishFailedToast"), formatQuizApiError(err));
      void load();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!quiz) return;
    const ok = await confirm({
      title: t("quizView.deleteTitle"),
      message: t("quizView.deleteMsg", { title: quiz.title }),
      confirmText: t("quizView.deleteConfirm"),
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await deleteQuiz(courseId, quizId);
      toast.success(t("quizView.deletedToast"));
      router.push(`${coursePath}#module-section-${quiz.moduleId}`);
    } catch (err) {
      toast.error(t("quizView.deleteFailedToast"), formatQuizApiError(err));
      void load();
    } finally {
      setBusy(false);
    }
  };

  const heroStats = (): HeroStat[] => {
    if (!quiz) return [];
    const stats: HeroStat[] = [
      { dot: "amber", label: t("quizView.statDue", { date: formatDateTime(quiz.dueAt) }) },
      { dot: "violet", label: t("quizView.statQuestionsPoints", { count: quiz.questionCount, score: formatScore(quiz.totalMaxScore) }) },
      { dot: "sky", label: quiz.durationMinutes ? formatMinutes(quiz.durationMinutes) : t("quizView.statNoTimeLimit") },
      {
        dot: "slate",
        label:
          quiz.maxAttempts > 1
            ? t("quizView.statMultiAttempts", { count: quiz.maxAttempts, grading: ATTEMPT_GRADING_LABEL[quiz.attemptGrading] })
            : t("quizView.statSingleAttempt"),
      },
    ];
    if (role === "STUDENT" && mine?.gradeScore !== null && mine?.gradeScore !== undefined) {
      stats.push({
        icon: Award,
        highlight: true,
        label: `${t("quizView.statMyScore", { score: formatScore(mine.gradeScore), max: formatScore(quiz.totalMaxScore) })}${
          mine.gradeOverridden ? t("quizView.statAdjustedSuffix") : ""
        }`,
      });
    }
    if (role === "TEACHER" && teacherData) {
      stats.push({
        dot: "emerald",
        label: t("quizView.statAttemptedRatio", {
          attempted: teacherData.summary.attempted,
          enrolled: teacherData.summary.enrolled,
        }),
      });
    }
    if (isArchived) {
      stats.push({
        dot: "slate",
        label: role === "TEACHER" ? t("quizView.statArchivedTeacher") : t("quizView.statArchivedStudent"),
      });
    }
    return stats;
  };

  const heroStatus = (() => {
    if (!quiz) return undefined;
    const caption = t("quizView.statusCaption");
    if (quiz.status === "DRAFT") return { caption, label: t("quizView.statusDraft"), tone: "amber" as const };
    if (quiz.status === "CLOSED") return { caption, label: t("quizView.statusClosed"), tone: "slate" as const };
    if (role === "STUDENT" && mine?.window.reason === "COURSE_CLOSED") {
      return { caption, label: t("quizView.statusCourseClosed"), tone: "slate" as const };
    }
    if (new Date(quiz.openAt).getTime() > now) return { caption, label: t("quizView.statusNotOpen"), tone: "amber" as const };
    if (new Date(quiz.dueAt).getTime() < now) return { caption, label: t("quizView.statusExpired"), tone: "slate" as const };
    return { caption, label: t("quizView.statusOpen"), tone: "emerald" as const };
  })();

  const heroActions =
    role === "TEACHER" ? (
      <>
        {quiz && quiz.status !== "CLOSED" && !isArchived && (
          <HeroButton variant="solid" href={`/teacher/content/courses/${courseId}/lessons/new?section=${quiz.moduleId}&type=QUIZ&quizId=${quiz.id}`}>
            <Pencil className="h-4 w-4" /> {t("quizView.editBtn")}
          </HeroButton>
        )}
        {quiz && quiz.status !== "DRAFT" && (
          <HeroButton href={`/teacher/content/courses/${courseId}/quizzes/${quiz.id}/analysis`}>
            <BarChart3 className="h-4 w-4" /> {t("quizView.analyzeBtn")}
          </HeroButton>
        )}
        {quiz && teacherData && totalAttempts === 0 && !isArchived && quiz.status === "PUBLISHED" && (
          <HeroButton onClick={handleUnpublish} disabled={busy}>
            <Undo2 className="h-4 w-4" /> {t("quizView.unpublishBtn")}
          </HeroButton>
        )}
        {quiz && teacherData && totalAttempts === 0 && !isArchived && (
          <HeroButton onClick={handleDelete} disabled={busy}>
            <Trash2 className="h-4 w-4" /> {t("quizView.deleteBtn")}
          </HeroButton>
        )}
        <HeroButton href={`${coursePath}#module-section-${quiz?.moduleId ?? ""}`}>
          <ArrowLeft className="h-4 w-4" /> {t("quizView.backToCourse")}
        </HeroButton>
      </>
    ) : (
      <HeroButton href={`${coursePath}#module-section-${quiz?.moduleId ?? ""}`}>
        <ArrowLeft className="h-4 w-4" /> {t("quizView.backToCourse")}
      </HeroButton>
    );

  const renderAttemptRow = (a: AttemptSummaryDto) => {
    const st = ATTEMPT_STATUS_LABEL[a.status];
    return (
      <tr key={a.id} className="align-middle">
        <td className="px-5 py-3 text-center font-semibold text-slate-800">{a.attemptNumber}</td>
        <td className="px-3 py-3 text-center">
          <Badge tone={st.tone} fixed>
            {st.label}
          </Badge>
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">{formatDateTime(a.startedAt)}</td>
        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">{a.submittedAt ? formatDateTime(a.submittedAt) : "—"}</td>
        <td className="px-3 py-3 text-center text-slate-700">{attemptDuration(a)}</td>
        <td className={`px-3 py-3 text-center font-bold ${scoreToneClass(a.totalScore, quiz?.totalMaxScore)}`}>
          {a.totalScore !== null ? `${formatScore(a.totalScore)}/${formatScore(quiz?.totalMaxScore)}` : "—"}
        </td>
        <td className="px-5 py-3 text-center">
          {a.status === "IN_PROGRESS" ? (
            <button
              type="button"
              onClick={() => router.push(attemptHref(a.id))}
              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 rounded-lg bg-brand text-[12.5px] font-semibold text-white hover:bg-brand-hover"
            >
              <Play className="h-3.5 w-3.5" /> {t("quizView.continueBtn")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => router.push(resultHref(a.id))}
              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 rounded-lg border border-brand/40 bg-white text-[12.5px] font-semibold text-brand hover:bg-blue-50"
            >
              <Eye className="h-3.5 w-3.5" /> {t("quizView.viewResultBtn")}
            </button>
          )}
        </td>
      </tr>
    );
  };

  const renderStudentActions = () => {
    if (!quiz || !mine) return null;
    const { window } = mine;
    if (window.inProgressAttemptId) {
      return (
        <div className="flex flex-col items-center gap-3">
          {mine.inProgressDeadlineAt && (
            <p className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13.5px] text-amber-900">
              <Timer className="h-4 w-4 text-amber-600" />
              {t("quizView.inProgressBanner")} <Countdown deadlineAt={mine.inProgressDeadlineAt} offsetMs={offsetMs} />
            </p>
          )}
          <button
            type="button"
            disabled={starting}
            onClick={handleStart}
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
          >
            {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {t("quizView.continueAttemptBtn")}
          </button>
        </div>
      );
    }
    if (!window.canStart) {
      return (
        <div className="flex items-start justify-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-[13.5px] text-slate-700">
          <Lock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-500" />
          <span>{window.reason ? ATTEMPT_BLOCK_TEXT[window.reason] : t("quizView.cannotAttemptNow")}</span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          disabled={starting}
          onClick={handleStart}
          className="inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
        >
          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {window.attemptsUsed > 0 ? t("quizView.retryBtn") : t("quizView.startAttemptBtn")}
        </button>
        <p className="text-[12.5px] text-slate-500">
          {t("quizView.attemptsRemainingLine", {
            left: window.attemptsLeft,
            max: window.maxAttempts ?? quiz.maxAttempts,
          })}
          {quiz.durationMinutes
            ? t("quizView.perAttemptSuffix", { duration: formatMinutes(quiz.durationMinutes + (mine.override?.extraMinutes ?? 0)) })
            : ""}
          {window.isPastDue ? "" : t("quizView.dueInlineSuffix", { date: formatDateTime(window.dueAt ?? quiz.dueAt) })}
        </p>
      </div>
    );
  };

  const renderStudentBody = () => {
    if (!quiz || !mine) return null;
    return (
      <Card title={t("quizView.myAttemptsCard")} icon={ListChecks}>
        {mine.attempts.length === 0 ? (
          <p className="px-5 py-8 text-center text-[13.5px] text-slate-500">{t("quizView.noAttemptsYet")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2.5 text-center font-semibold">{t("quizView.colAttempt")}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colStatus")}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colStartedAt")}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colSubmittedAt")}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colDuration")}</th>
                  <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colScore")}</th>
                  <th className="px-5 py-2.5 text-center font-semibold">{t("quizView.colAction")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">{mine.attempts.map(renderAttemptRow)}</tbody>
            </table>
          </div>
        )}
        {mine.gradeOverridden && mine.gradeScore !== null && quiz && (
          <div className="border-t border-slate-100 px-5 py-4">
            <StudentAdjustedGradeNotice courseId={courseId} quizId={quizId} gradeScore={mine.gradeScore} maxScore={quiz.totalMaxScore} />
          </div>
        )}
        {mine.override && (
          <p className="flex items-start gap-2 border-t border-slate-100 bg-blue-50/60 px-5 py-3 text-[13px] text-slate-700">
            <UserCog className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
            <span>
              {t("quizView.personalOverridePrefix")}{" "}
              {[
                mine.override.extraAttempts ? t("quizView.extraAttemptsItem", { count: mine.override.extraAttempts }) : null,
                mine.override.extraMinutes ? t("quizView.extraMinutesItem", { minutes: mine.override.extraMinutes }) : null,
                mine.override.dueAt ? t("quizView.personalDueItem", { date: formatDateTime(mine.override.dueAt) }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </p>
        )}
        {mine.answerVisibility === "PENDING" && mine.attempts.length > 0 && (
          <p className="flex items-start gap-2 border-t border-slate-100 px-5 py-3 text-[13px] text-slate-600">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            {mine.answerReview === "AFTER_CLOSE" ? t("quizView.answersAfterClose") : t("quizView.answersAfterExhausted")}
          </p>
        )}
        <div className="border-t border-slate-100 px-5 py-4">{renderStudentActions()}</div>
      </Card>
    );
  };

  const renderTeacherBody = () => {
    if (!quiz || !teacherData) return null;
    const { summary, rows } = teacherData;
    const filters: { key: typeof filter; label: string; count: number }[] = [
      { key: "all", label: t("quizView.filterAll"), count: rows.length },
      { key: "attempted", label: t("quizView.filterAttempted"), count: summary.attempted },
      { key: "inProgress", label: t("quizView.filterInProgress"), count: summary.inProgress },
      { key: "missing", label: t("quizView.filterMissing"), count: summary.notAttempted },
    ];
    const visible = rows.filter((r) => {
      if (filter === "attempted") return r.attemptCount > 0;
      if (filter === "inProgress") return r.inProgress;
      if (filter === "missing") return r.attemptCount === 0;
      return true;
    });
    const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
    const current = Math.min(page, pageCount);
    const paged = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const max = formatScore(quiz.totalMaxScore);

    return (
      <>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <StatTile label={t("quizView.tileStudents")} value={summary.enrolled} tone="slate" />
          <StatTile label={t("quizView.tileAttempted")} value={summary.attempted} tone="emerald" />
          <StatTile label={t("quizView.tileInProgress")} value={summary.inProgress} tone="amber" />
          <StatTile label={t("quizView.tileMissing")} value={summary.notAttempted} tone="red" />
          <StatTile label={t("quizView.tileAverage")} value={summary.averageScore !== null ? formatScore(summary.averageScore) : "—"} tone="violet" />
        </div>

        <Card title={t("quizView.studentResultsCard")} icon={Users} centerTitle>
          {rows.length === 0 ? (
            <p className="px-5 py-10 text-center text-[13.5px] text-slate-500">{t("quizView.noStudentsInCourse")}</p>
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
              <table className="w-full min-w-[1000px] text-left text-[13px]">
                <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">{t("quizView.colStudent")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colStatus")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colAttemptCount")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colBest")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colLatest")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colGradebookScore")}</th>
                    <th className="px-3 py-2.5 text-center font-semibold">{t("quizView.colAttemptsList")}</th>
                    <th className="px-5 py-2.5 text-center font-semibold">{t("quizView.colException")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paged.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-[13px] text-slate-400">
                        {t("quizView.noStudentsInFilter")}
                      </td>
                    </tr>
                  )}
                  {paged.map((r) => (
                    <tr key={r.student.id} className={`align-middle ${r.inProgress ? "bg-amber-50/40" : ""}`}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
                          <img src={r.student.avatarUrl || "/images/student.webp"} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-200" />
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-slate-800">{r.student.fullName}</span>
                            <span className="block truncate text-[11.5px] text-slate-500">{r.student.email}</span>
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-center">
                        {r.inProgress ? (
                          <Badge tone="warning" fixed>
                            <Clock className="h-3.5 w-3.5" /> {t("quizView.badgeInProgress")}
                          </Badge>
                        ) : r.attemptCount > 0 ? (
                          <Badge tone="success" fixed>
                            <CheckSquare className="h-3.5 w-3.5" /> {t("quizView.badgeAttempted")}
                          </Badge>
                        ) : (
                          <Badge tone={teacherData.window.isPastDue ? "danger" : "neutral"} fixed>
                            {teacherData.window.isPastDue ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                            {teacherData.window.isPastDue ? t("quizView.badgeMissingOverdue") : t("quizView.badgeMissing")}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-3 text-center text-slate-700">
                        {r.attemptCount}/{quiz.maxAttempts + (r.override?.extraAttempts ?? 0)}
                      </td>
                      <td className={`px-3 py-3 text-center font-semibold ${scoreToneClass(r.bestScore, quiz.totalMaxScore)}`}>
                        {r.bestScore !== null ? `${formatScore(r.bestScore)}/${max}` : "—"}
                      </td>
                      <td className={`px-3 py-3 text-center font-semibold ${scoreToneClass(r.latestScore, quiz.totalMaxScore)}`}>
                        {r.latestScore !== null ? `${formatScore(r.latestScore)}/${max}` : "—"}
                      </td>
                      <td className={`px-3 py-3 text-center font-bold ${scoreToneClass(r.gradeScore, quiz.totalMaxScore)}`}>
                        {r.gradeScore !== null && quiz.gradeItemId ? (
                          <button
                            type="button"
                            onClick={() => setHistoryFor({ id: r.student.id, fullName: r.student.fullName })}
                            title={r.gradeOverridden ? t("quizView.overriddenHistoryTitle") : t("quizView.viewHistoryTitle")}
                            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 underline decoration-dotted decoration-slate-300 underline-offset-4 transition hover:bg-slate-100"
                          >
                            {r.gradeOverridden && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
                            {formatScore(r.gradeScore)}/{max}
                          </button>
                        ) : r.gradeScore !== null ? (
                          `${formatScore(r.gradeScore)}/${max}`
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-5 py-3 text-center">
                        {r.attempts.length ? (
                          <div className="inline-flex flex-wrap justify-center gap-1">
                            {r.attempts.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                disabled={a.status === "IN_PROGRESS"}
                                onClick={() => router.push(resultHref(a.id))}
                                title={
                                  a.status === "IN_PROGRESS"
                                    ? t("quizView.badgeInProgress")
                                    : t("quizView.attemptScoreTitle", { num: a.attemptNumber, score: formatScore(a.totalScore), max })
                                }
                                className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg border px-2 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                                  a.status === "IN_PROGRESS"
                                    ? "border-amber-200 bg-amber-50 text-amber-700"
                                    : "border-brand/40 bg-white text-brand hover:bg-blue-50"
                                }`}
                              >
                                <Eye className="h-3.5 w-3.5" /> {a.attemptNumber}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-center">
                        <button
                          type="button"
                          disabled={isArchived}
                          onClick={() => setManaging(r)}
                          title={t("quizView.exceptionBtnTitle")}
                          className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                            r.override ? "border-brand bg-blue-50 text-brand" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <UserCog className="h-3.5 w-3.5" /> {r.override ? t("quizView.exceptionGranted") : t("quizView.exceptionManage")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {teacherData.rows.some((r) => r.gradeOverridden) && (
                <p className="flex items-center gap-1.5 border-t border-slate-100 px-5 py-2.5 text-[12px] text-slate-500">
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {t("quizView.overriddenLegend")}
                </p>
              )}
              {visible.length > PAGE_SIZE && (
                <Pagination
                  page={current}
                  pageCount={pageCount}
                  from={(current - 1) * PAGE_SIZE + 1}
                  to={Math.min(current * PAGE_SIZE, visible.length)}
                  total={visible.length}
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
    <CourseShell course={course} courseId={courseId} role={role} backHref={backHref} activeModuleId={quiz?.moduleId} pageTitle={quiz?.title}>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: CheckSquare,
            primary: course?.name ?? t("quizView.fallbackCourse"),
            primaryHref: coursePath,
            secondary: topic?.title,
            secondaryHref: topic ? `${coursePath}#module-section-${topic.id}` : undefined,
          }}
          title={quiz?.title ?? t("quizView.fallbackQuiz")}
          stats={heroStats()}
          brandTag={t("quizView.fallbackQuiz")}
          status={heroStatus}
          actions={heroActions}
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel={t("quizView.backToCourse")} />
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">{error}</div>
        ) : !quiz ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <Card title={t("quizView.instructionsCard")} icon={FileText}>
                {quiz.instructions ? (
                  <RichContent html={quiz.instructions} className="px-5 py-4 !text-[14.5px] text-slate-700" />
                ) : (
                  <p className="px-5 py-6 text-[13.5px] italic text-slate-400">{t("quizView.noInstructions")}</p>
                )}
              </Card>
              {role === "STUDENT" ? renderStudentBody() : renderTeacherBody()}
              {regrading && (
                <RegradeModal
                  courseId={courseId}
                  quizId={quizId}
                  question={regrading}
                  onClose={() => setRegrading(null)}
                  onDone={() => {
                    setRegrading(null);
                    void load();
                  }}
                />
              )}
              {managing && (
                <StudentExceptionModal
                  courseId={courseId}
                  quiz={quiz}
                  row={managing}
                  onClose={() => setManaging(null)}
                  onChanged={() => {
                    setManaging(null);
                    void load();
                  }}
                />
              )}
              {historyFor && quiz.gradeItemId && (
                <TeacherGradeHistoryModal
                  courseId={courseId}
                  gradeItemId={quiz.gradeItemId}
                  category="QUIZ"
                  student={historyFor}
                  activityTitle={quiz.title}
                  editHref={`${coursePath}?tab=grades`}
                  onClose={() => setHistoryFor(null)}
                />
              )}
            </div>

            <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
              <Card title={t("quizView.quizInfoCard")} icon={Info}>
                <div className="py-2">
                  <InfoRow icon={CalendarDays} label={t("quizView.infoOpenAt")} value={formatDateTime(quiz.openAt)} />
                  <InfoRow icon={CalendarClock} label={t("quizView.infoCloseAt")} value={formatDateTime(quiz.dueAt)} />
                  <InfoRow icon={Timer} label={t("quizView.infoDuration")} value={formatMinutes(quiz.durationMinutes)} />
                  <InfoRow icon={Repeat} label={t("quizView.infoAttempts")} value={t("quizView.attemptsUnit", { count: quiz.maxAttempts })} />
                  {quiz.maxAttempts > 1 && (
                    <InfoRow icon={Award} label={t("quizView.infoGrading")} value={ATTEMPT_GRADING_LABEL[quiz.attemptGrading]} />
                  )}
                  <InfoRow
                    icon={ListChecks}
                    label={t("quizView.infoQuestions")}
                    value={t("quizView.statQuestionsPoints", { count: quiz.questionCount, score: formatScore(quiz.totalMaxScore) })}
                  />
                  {role === "TEACHER" && (
                    <InfoRow
                      icon={Shuffle}
                      label={t("quizView.infoShuffle")}
                      value={
                        quiz.shuffleQuestions || quiz.shuffleChoices
                          ? [
                              quiz.shuffleQuestions && t("quizView.shuffleQuestionsWord"),
                              quiz.shuffleChoices && t("quizView.shuffleChoicesWord"),
                            ]
                              .filter(Boolean)
                              .join(t("quizView.andJoiner"))
                          : t("quizView.noWord")
                      }
                    />
                  )}
                  <InfoRow
                    icon={Eye}
                    label={t("quizView.infoAnswers")}
                    value={
                      quiz.answerReview && quiz.answerReview !== "NEVER" ? (
                        <span className="text-emerald-700">
                          {t("quizView.showPrefix", { when: ANSWER_REVIEW_LABEL[quiz.answerReview].toLocaleLowerCase(locale) })}
                        </span>
                      ) : (
                        t("quizView.hideAnswers")
                      )
                    }
                  />
                  <InfoRow
                    icon={ListChecks}
                    label={t("quizView.infoReview")}
                    value={quiz.allowResponseReview ? t("quizView.allowResponseReviewText") : t("quizView.scoreOnlyText")}
                  />
                  <InfoRow
                    icon={Award}
                    label={t("quizView.infoGradebook")}
                    value={
                      quiz.scoringEnabled ? (
                        t("quizView.scoredInGradebook")
                      ) : (
                        <span className="text-slate-600">{t("quizView.practiceOnly")}</span>
                      )
                    }
                  />
                </div>
              </Card>
              {role === "TEACHER" && quiz.questions && quiz.questions.length > 0 && (
                <Card title={t("quizView.questionsInQuizCard", { count: quiz.questions.length })} icon={ListChecks}>
                  <ol className="max-h-[40vh] divide-y divide-slate-100 overflow-y-auto">
                    {quiz.questions.map((q) => (
                      <li key={q.id} className="flex gap-2.5 px-4 py-2.5 text-[13px]">
                        <span className="w-5 shrink-0 text-right text-[11.5px] font-semibold text-slate-400">{q.orderIndex}</span>
                        <span className="min-w-0 flex-1 truncate text-slate-700" title={q.questionSnapshot.content}>
                          {q.questionSnapshot.content}
                        </span>
                        <span className="shrink-0 text-[11.5px] font-semibold text-slate-500">
                          {Number(q.maxScore) === 0 ? t("quizView.droppedBadge") : t("quizView.pointsShort", { score: formatScore(q.maxScore) })}
                          {q.creditAll ? t("quizView.creditAllSuffix") : ""}
                        </span>
                        {quiz.status !== "DRAFT" && !isArchived && (
                          <button
                            type="button"
                            onClick={() => setRegrading(q)}
                            title={t("quizView.regradeBtnTitle")}
                            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-blue-50 hover:text-brand"
                          >
                            <Wrench className="h-3.5 w-3.5" />
                            <span className="sr-only">{t("quizView.regradeSrOnly", { index: q.orderIndex })}</span>
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </Card>
              )}
            </aside>
          </div>
        )}
      </main>
    </CourseShell>
  );
}

function RegradeModal({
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
    <Modal open onClose={onClose} title={t("quizView.regradeModalTitle", { index: question.orderIndex })} widthClass="max-w-[600px]">
      <div className="space-y-4 px-5 py-4 text-[13.5px]">
        <QuestionContent content={snapshot.content} className="rounded-lg bg-slate-50 px-3 py-2 text-slate-700" />
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold text-slate-800">{t("quizView.regradeModeLegend")}</legend>
          {regradeOptions.map((o) => (
            <label key={o.value} className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 hover:bg-slate-50">
              <input type="radio" name="regrade-mode" className="mt-1" checked={mode === o.value} onChange={() => setMode(o.value)} />
              <span>
                <span className="font-semibold text-slate-800">{o.label}</span>
                <span className="block text-[12.5px] text-slate-500">{o.hint}</span>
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
                  {c.isCorrect && <span className="ml-1.5 text-[11.5px] font-semibold text-emerald-700">{t("quizView.currentCorrectTag")}</span>}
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
            className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-brand"
          />
        </label>
        <p className="text-[12px] text-slate-500">{t("quizView.regradeBankHint")}</p>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
        <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">
          {t("common.cancel")}
        </button>
        <button
          type="button"
          disabled={saving || (mode === "CHANGE_ANSWER" && correct.length === 0)}
          onClick={submit}
          className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("quizView.regradeConfirmBtn")}
        </button>
      </div>
    </Modal>
  );
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function StudentExceptionModal({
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

  const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-[13.5px] outline-none focus:border-brand";
  return (
    <Modal open onClose={onClose} title={t("quizView.exceptionModalTitle", { name: row.student.fullName })} widthClass="max-w-[560px]">
      <div className="space-y-4 px-5 py-4 text-[13.5px]">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-800">{t("quizView.extraAttemptsField")}</span>
            <input type="number" min={0} max={20} value={extraAttempts} onChange={(e) => setExtraAttempts(e.target.value)} className={inputCls} />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-800">{t("quizView.extraMinutesField")}</span>
            <input
              type="number"
              min={0}
              max={1440}
              value={extraMinutes}
              disabled={!quiz.durationMinutes}
              onChange={(e) => setExtraMinutes(e.target.value)}
              className={`${inputCls} disabled:bg-slate-50`}
            />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate-800">{t("quizView.personalDueField")}</span>
            <input type="datetime-local" value={dueAt} onChange={(e) => setDueAt(e.target.value)} className={inputCls} />
          </label>
        </div>
        <p className="text-[12px] text-slate-500">
          {t("quizView.quizBaseSummary", {
            attempts: quiz.maxAttempts,
            duration: quiz.durationMinutes ? formatMinutes(quiz.durationMinutes) : t("quizView.unlimitedDuration"),
            due: formatDateTime(quiz.dueAt),
          })}
        </p>
        <div>
          <p className="mb-1.5 font-semibold text-slate-800">{t("quizView.attemptsHistoryHeading")}</p>
          {row.attempts.length === 0 ? (
            <p className="text-[12.5px] text-slate-500">{t("quizView.studentNoAttempts")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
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
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> {t("quizView.cancelAttemptBtn")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 px-5 py-3">
        <div>
          {row.override && (
            <button
              type="button"
              disabled={saving}
              onClick={removeOverride}
              className="rounded-lg px-3 py-2 text-[13px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60"
            >
              {t("quizView.removeExceptionBtn")}
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">
            {t("common.close")}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={save}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-[13px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} {t("quizView.saveExceptionBtn")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
