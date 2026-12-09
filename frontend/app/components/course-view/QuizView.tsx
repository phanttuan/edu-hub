"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Award, BarChart3, CheckSquare, FileText, Loader2, Pencil, Trash2, Undo2 } from "lucide-react";
import type { MyQuizAttemptsResponse, QuizDto, QuizQuestionDto, TeacherAttemptRowDto } from "@/lib/types/quiz";
import { deleteQuiz, fetchMyQuizAttempts, fetchQuizDetail, formatQuizApiError, startQuizAttempt, unpublishQuiz } from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { formatDateAndTime } from "@/lib/format-date";
import { formatScore } from "@/lib/format-number";
import AccessDenied from "@/app/components/common/AccessDenied";
import { ATTEMPT_GRADING_LABEL, formatMinutes } from "@/lib/quiz-utils";
import { toast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import RichContent from "@/components/content/RichContent";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { TeacherGradeHistoryModal } from "./ActivityGradeHistory";
import { Card } from "./shared";
import QuizInfoAside from "./quiz/QuizInfoAside";
import QuizRegradeDialog from "./quiz/QuizRegradeDialog";
import QuizStudentAttempts, { describeRemaining } from "./quiz/QuizStudentAttempts";
import QuizStudentExceptionDialog from "./quiz/QuizStudentExceptionDialog";
import QuizTeacherAttempts, { useTeacherAttempts } from "./quiz/QuizTeacherAttempts";

interface QuizViewProps {
  courseId: string;
  quizId: string;
  role: CourseRole;
  backHref: string;
}

/**
 * Trang một đề kiểm tra. Học viên: các lượt của mình + nút làm bài. Giáo viên: bảng lượt làm theo học viên
 * (phân trang / lọc / tìm ở máy chủ — `useTeacherAttempts`), chấm lại câu, ngoại lệ riêng, lịch sử điểm.
 */
export default function QuizView({ courseId, quizId, role, backHref }: QuizViewProps) {
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf(role, courseId);
  const { course } = useCourseContent(courseId);
  const isTeacherView = role !== "STUDENT";

  const [quiz, setQuiz] = useState<QuizDto | null>(null);
  const [mine, setMine] = useState<MyQuizAttemptsResponse | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [regrading, setRegrading] = useState<QuizQuestionDto | null>(null);
  const [managing, setManaging] = useState<TeacherAttemptRowDto | null>(null);
  const [historyFor, setHistoryFor] = useState<{ id: string; fullName: string } | null>(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const applyServerTime = useCallback((serverTime: string) => {
    const offset = new Date(serverTime).getTime() - Date.now();
    setOffsetMs(offset);
    setNow(Date.now() + offset);
  }, []);

  const attempts = useTeacherAttempts(courseId, quizId, isTeacherView, applyServerTime);
  const teacherData = attempts.query.data ?? null;
  const reloadAttempts = attempts.invalidate;

  const load = useCallback(async () => {
    try {
      const [q, my] = await Promise.all([
        fetchQuizDetail(courseId, quizId),
        role === "STUDENT" ? fetchMyQuizAttempts(courseId, quizId) : Promise.resolve(null),
      ]);
      setQuiz(q);
      if (my) {
        setMine(my);
        if (my.serverTime) applyServerTime(my.serverTime);
      }
      setError("");
    } catch (err) {
      setForbidden(isForbiddenError(err));
      setError(formatQuizApiError(err, translate("quizView.loadFailed")));
    }
  }, [courseId, quizId, role, applyServerTime]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offsetMs), 60_000);
    return () => window.clearInterval(id);
  }, [offsetMs]);

  // Bảng lượt làm (giáo viên) lỗi ngay lần tải đầu → báo lỗi như khi không tải được đề
  const attemptsError = !teacherData && attempts.query.error ? attempts.query.error : null;
  const shownError = error || (attemptsError ? formatQuizApiError(attemptsError, t("quizView.loadFailed")) : "");
  const shownForbidden = error ? forbidden : isForbiddenError(attemptsError);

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
            {minutes ? t("quizView.startDurationNote", { duration: formatMinutes(minutes) }) : t("quizView.startUnlimitedNote")}
            {cutShort && (
              <>
                <br />
                <span className="font-semibold text-amber-700">
                  {t("quizView.startCutShortWarn", {
                    due: formatDateAndTime(dueAt),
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

  // NC-A2: tổng số lượt làm của cả lớp do máy chủ đếm (không cộng trên trang đang xem)
  const totalAttempts = teacherData?.summary.totalAttempts ?? 0;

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
      void reloadAttempts();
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
      { dot: "amber", label: t("quizView.statDue", { date: formatDateAndTime(quiz.dueAt) }) },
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

  const backButton = (
    <HeroButton href={`${coursePath}#module-section-${quiz?.moduleId ?? ""}`}>
      <ArrowLeft className="h-4 w-4" aria-hidden /> {t("quizView.backToCourse")}
    </HeroButton>
  );
  const heroActions =
    role === "TEACHER" ? (
      <>
        {quiz && quiz.status !== "CLOSED" && !isArchived && (
          <HeroButton variant="solid" href={`/teacher/content/courses/${courseId}/lessons/new?section=${quiz.moduleId}&type=QUIZ&quizId=${quiz.id}`}>
            <Pencil className="h-4 w-4" aria-hidden /> {t("quizView.editBtn")}
          </HeroButton>
        )}
        {quiz && quiz.status !== "DRAFT" && (
          <HeroButton href={`/teacher/content/courses/${courseId}/quizzes/${quiz.id}/analysis`}>
            <BarChart3 className="h-4 w-4" aria-hidden /> {t("quizView.analyzeBtn")}
          </HeroButton>
        )}
        {quiz && teacherData && totalAttempts === 0 && !isArchived && quiz.status === "PUBLISHED" && (
          <HeroButton onClick={handleUnpublish} disabled={busy}>
            <Undo2 className="h-4 w-4" aria-hidden /> {t("quizView.unpublishBtn")}
          </HeroButton>
        )}
        {quiz && teacherData && totalAttempts === 0 && !isArchived && (
          <HeroButton onClick={handleDelete} disabled={busy}>
            <Trash2 className="h-4 w-4" aria-hidden /> {t("quizView.deleteBtn")}
          </HeroButton>
        )}
        {backButton}
      </>
    ) : (
      backButton
    );

  /** Sau khi chấm lại / đổi ngoại lệ / hủy lượt: tải lại đề và bảng lượt làm (giáo viên) */
  const refreshAfterChange = () => {
    void load();
    if (isTeacherView) void reloadAttempts();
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
        {shownError && shownForbidden ? (
          <AccessDenied variant="inline" message={shownError} backHref={coursePath} backLabel={t("quizView.backToCourse")} />
        ) : shownError ? (
          <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-6 text-danger">
            {shownError}
          </div>
        ) : !quiz || (isTeacherView && !teacherData) ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20" role="status" aria-label={t("common.loading")}>
            <Loader2 className="h-6 w-6 animate-spin text-brand" aria-hidden />
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <Card title={t("quizView.instructionsCard")} icon={FileText}>
                {quiz.instructions ? (
                  <RichContent html={quiz.instructions} className="px-5 py-4 !text-[14.5px] text-slate-700" />
                ) : (
                  <p className="px-5 py-6 text-[13.5px] italic text-slate-500">{t("quizView.noInstructions")}</p>
                )}
              </Card>
              {role === "STUDENT"
                ? mine && (
                    <QuizStudentAttempts
                      courseId={courseId}
                      quizId={quizId}
                      quiz={quiz}
                      mine={mine}
                      offsetMs={offsetMs}
                      starting={starting}
                      onStart={handleStart}
                      attemptHref={attemptHref}
                      resultHref={resultHref}
                    />
                  )
                : teacherData && (
                    <QuizTeacherAttempts
                      quiz={quiz}
                      data={teacherData}
                      state={attempts}
                      isArchived={isArchived}
                      resultHref={resultHref}
                      onHistory={setHistoryFor}
                      onManage={setManaging}
                    />
                  )}
              {regrading && (
                <QuizRegradeDialog
                  courseId={courseId}
                  quizId={quizId}
                  question={regrading}
                  onClose={() => setRegrading(null)}
                  onDone={() => {
                    setRegrading(null);
                    refreshAfterChange();
                  }}
                />
              )}
              {managing && (
                <QuizStudentExceptionDialog
                  courseId={courseId}
                  quiz={quiz}
                  row={managing}
                  onClose={() => setManaging(null)}
                  onChanged={() => {
                    setManaging(null);
                    refreshAfterChange();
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

            <QuizInfoAside quiz={quiz} role={role} isArchived={isArchived} onRegrade={setRegrading} />
          </div>
        )}
      </main>
    </CourseShell>
  );
}
