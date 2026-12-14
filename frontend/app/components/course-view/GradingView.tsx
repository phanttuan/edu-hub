"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { SubmissionDto } from "@/lib/types/submission";
import { fetchAssignmentDetail } from "@/lib/api/assignment-api";
import { ApiError, isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { fetchSubmissionDetail, gradeSubmission, ungradeSubmission } from "@/lib/api/submission-api";
import { uploadContentImage } from "@/lib/api/learning-content-api";
import { resolvePendingImages } from "@/lib/editor/pending-images";
import { formatDateTime, formatScore, submissionStateLabel, timeRemainingLabel } from "@/lib/assignment-utils";
import { toast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent, useCurrentUser } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { TeacherGradeHistoryModal } from "./ActivityGradeHistory";
import GradingFormCard, { type GradingSaveMode } from "./assignment/GradingFormCard";
import GradingSubmittedList from "./assignment/GradingSubmittedList";
import GradingWorkCards from "./assignment/GradingWorkCards";
import { useGradingNavigation } from "./assignment/use-grading-navigation";

interface GradingViewProps {
  courseId: string;
  assignmentId: string;
  submissionId: string;
}

/**
 * Trang chấm một bài nộp. NC-A2: danh sách "đã nộp" lấy từ máy chủ theo trang (`filter=submitted`), chuyển bài
 * trước / sau lật trang khi cần (`useGradingNavigation`). NC-C3: phần bài làm, form điểm, danh sách tách ra `./assignment/*`.
 */
export default function GradingView({ courseId, assignmentId, submissionId }: GradingViewProps) {
  const { t } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf("TEACHER", courseId);
  const assignmentPath = `${coursePath}/assignments/${assignmentId}`;
  const { course } = useCourseContent(courseId);
  const nav = useGradingNavigation(courseId, assignmentId, submissionId);

  const [assignment, setAssignment] = useState<AssignmentDto | null>(null);
  const [submission, setSubmission] = useState<SubmissionDto | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);

  const viewer = useCurrentUser("TEACHER");
  const isAdminViewer = viewer?.roleCode === "ADMIN";
  const [score, setScore] = useState("");
  const [feedback, setFeedback] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<null | GradingSaveMode | "ungrade">(null);
  const [navigating, setNavigating] = useState(false);
  const [formError, setFormError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);

  const applySubmission = useCallback((s: SubmissionDto) => {
    setSubmission(s);
    setScore(s.score !== null ? formatScore(s.score) : "");
    setFeedback(s.feedback ?? "");
    setDirty(false);
    setFormError("");
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetchAssignmentDetail(courseId, assignmentId), fetchSubmissionDetail(courseId, assignmentId, submissionId)])
      .then(([a, s]) => {
        if (!active) return;
        setAssignment(a);
        applySubmission(s);
        setError("");
      })
      .catch((err) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setError((err as Error)?.message || translate("gradingView.submissionLoadFailed"));
      });
    return () => {
      active = false;
    };
  }, [courseId, assignmentId, submissionId, applySubmission]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const gradeHref = (id: string) => `${assignmentPath}/submissions/${id}`;

  const leaveTo = async (href: string) => {
    if (dirty) {
      const ok = await confirm({
        title: t("gradingView.leaveTitle"),
        message: t("gradingView.leaveMessage"),
        confirmText: t("gradingView.leaveConfirm"),
        tone: "warning",
      });
      if (!ok) return;
    }
    setDirty(false);
    router.push(href);
  };

  /** Bài trước / sau — có thể phải tải trang kề của danh sách */
  const goNeighbor = async (dir: -1 | 1) => {
    setNavigating(true);
    try {
      const id = await nav.neighborId(dir);
      await leaveTo(id ? gradeHref(id) : assignmentPath);
    } catch {
      toast.error(t("gradingView.navigateFailed"));
    } finally {
      setNavigating(false);
    }
  };

  const maxScore = assignment ? Number(assignment.maxScore) : 0;

  const save = async (mode: GradingSaveMode) => {
    if (!assignment || !submission) return;
    const parsed = Number(score.trim().replace(",", "."));
    if (score.trim() === "" || !Number.isFinite(parsed)) {
      setFormError(t("gradingView.errScoreRequired"));
      return;
    }
    if (parsed < 0 || parsed > maxScore) {
      setFormError(t("gradingView.errScoreRange", { max: formatScore(maxScore) }));
      return;
    }
    setFormError("");
    setSaving(mode);
    try {
      const resolvedFeedback = await resolvePendingImages(feedback, (file) => uploadContentImage(courseId, file));
      const saved = await gradeSubmission(courseId, assignmentId, submission.id, {
        score: parsed,
        feedback: resolvedFeedback,
        expectedSubmittedAt: submission.submittedAt,
      });
      applySubmission(saved);
      toast.success(t("gradingView.savedScoreToast", { score: formatScore(saved.score), max: formatScore(maxScore) }), saved.student.fullName);
      if (mode === "next") {
        const target = (await nav.nextUngradedId(saved.id)) ?? (await nav.neighborId(1));
        if (target) router.push(gradeHref(target));
        else {
          toast.info(t("gradingView.allGradedToast"), t("gradingView.allGradedDesc"));
          router.push(assignmentPath);
        }
      }
      void nav.invalidate();
    } catch (err) {
      const message = (err as Error)?.message || translate("gradingView.saveFailed");
      setFormError(message);
      // CS-09: học viên vừa nộp lại (409) → nạp bản mới để giáo viên xem lại rồi lưu
      if (err instanceof ApiError && err.status === 409) {
        try {
          const fresh = await fetchSubmissionDetail(courseId, assignmentId, submission.id);
          setSubmission(fresh);
          toast.info(t("gradingView.reloadedLatestToast"), t("gradingView.reloadedLatestDesc"));
        } catch {
          // giữ thông báo lỗi ở form
        }
      }
    } finally {
      setSaving(null);
    }
  };

  const handleUngrade = async () => {
    if (!submission) return;
    const ok = await confirm({
      title: t("gradingView.ungradeTitle"),
      message: t("gradingView.ungradeBody", { name: submission.student.fullName }),
      confirmText: t("gradingView.ungradeConfirm"),
      tone: "danger",
    });
    if (!ok) return;
    setSaving("ungrade");
    try {
      applySubmission(await ungradeSubmission(courseId, assignmentId, submission.id));
      void nav.invalidate();
      toast.success(t("gradingView.ungradedToast"), t("gradingView.ungradedDesc"));
    } catch (err) {
      toast.error(t("gradingView.ungradeFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setSaving(null);
    }
  };

  const summary = nav.summary;
  const heroStats = (): HeroStat[] => {
    if (!assignment || !submission) return [];
    const state = submissionStateLabel(submission);
    const stats: HeroStat[] = [
      { dot: "amber", label: t("gradingView.statSubmittedAt", { date: formatDateTime(submission.submittedAt) }) },
      submission.isLate
        ? { dot: "rose", label: timeRemainingLabel(assignment.dueAt, submission).text }
        : { dot: "emerald", label: t("gradingView.statOnTime") },
      { dot: "violet", label: t("gradingView.statMaxScore", { max: formatScore(assignment.maxScore) }) },
    ];
    if (summary) {
      // Số liệu cả lớp từ máy chủ: đã chấm = đã nộp − chưa chấm
      stats.push({
        dot: "sky",
        label: t("gradingView.statGradedProgress", { graded: summary.submitted - summary.ungraded, total: summary.submitted }),
      });
    }
    if (submission.status === "GRADED") stats.push({ icon: CheckCircle2, highlight: true, label: state.label });
    if (assignment.manualGradeRelease && !assignment.gradesReleasedAt) stats.push({ dot: "slate", label: t("gradingView.statGradesHidden") });
    if (submission.firstSubmittedAt && submission.firstSubmittedAt !== submission.submittedAt) {
      stats.push({ dot: "slate", label: t("gradingView.statFirstSubmitted", { date: formatDateTime(submission.firstSubmittedAt) }) });
    }
    return stats;
  };

  const markDirty = () => {
    setDirty(true);
    setFormError("");
  };

  return (
    <CourseShell
      course={course}
      role="TEACHER"
      backHref="/teacher/content/courses"
      activeModuleId={assignment?.moduleId}
      pageTitle={submission ? t("gradingView.pageTitleWithStudent", { name: submission.student.fullName }) : assignment?.title}
    >
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: ClipboardList,
            primary: course?.name ?? t("gradingView.fallbackCourse"),
            primaryHref: coursePath,
            secondary: assignment?.title ?? t("gradingView.fallbackAssignment"),
            secondaryHref: assignmentPath,
          }}
          onNavigate={(href) => void leaveTo(href)}
          title={submission ? t("gradingView.pageTitleWithStudent", { name: submission.student.fullName }) : t("gradingView.pageTitleFallback")}
          stats={heroStats()}
          brandTag={t("gradingView.pageTitleFallback")}
          status={{ caption: t("gradingView.statusCaption"), label: nav.ordinal ? `${nav.ordinal} / ${nav.total}` : "—", tone: "sky" }}
          actions={
            <>
              <HeroButton onClick={() => void goNeighbor(-1)} disabled={!nav.hasPrev || navigating}>
                <ChevronLeft className="h-4 w-4" aria-hidden /> {t("gradingView.prevSubmission")}
              </HeroButton>
              <HeroButton onClick={() => void goNeighbor(1)} disabled={!nav.hasNext || navigating}>
                {t("gradingView.nextSubmission")} <ChevronRight className="h-4 w-4" aria-hidden />
              </HeroButton>
              <HeroButton onClick={() => void leaveTo(assignmentPath)}>
                <ArrowLeft className="h-4 w-4" aria-hidden /> {t("gradingView.submissionListBtn")}
              </HeroButton>
            </>
          }
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={assignmentPath} backLabel={t("gradingView.backToAssignment")} />
        ) : error ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-danger-soft p-6 text-danger">
            {error}
          </div>
        ) : !assignment || !submission ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Spinner size="md" />
          </div>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_460px] 2xl:grid-cols-[minmax(0,1fr)_520px]">
            <GradingWorkCards assignment={assignment} submission={submission} />

            <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
              <GradingFormCard
                courseId={courseId}
                submission={submission}
                maxScore={maxScore}
                readOnly={isAdminViewer}
                hasHistory={Boolean(assignment.gradeItemId)}
                score={score}
                feedback={feedback}
                dirty={dirty}
                formError={formError}
                saving={saving}
                showSaveNext={nav.hasNext || nav.hasOtherUngraded}
                onScoreChange={(value) => {
                  setScore(value);
                  markDirty();
                }}
                onFeedbackChange={(html) => {
                  setFeedback(html);
                  setDirty(true);
                }}
                onSave={(mode) => void save(mode)}
                onUngrade={handleUngrade}
                onOpenHistory={() => setHistoryOpen(true)}
              />
              <GradingSubmittedList sidebar={nav.sidebar} submissionId={submissionId} gradeHref={gradeHref} onOpen={(href) => void leaveTo(href)} />
            </aside>
          </div>
        )}
      </main>

      {historyOpen && assignment?.gradeItemId && submission && (
        <TeacherGradeHistoryModal
          courseId={courseId}
          gradeItemId={assignment.gradeItemId}
          category="ASSIGNMENT"
          student={{ id: submission.studentId, fullName: submission.student.fullName }}
          activityTitle={assignment.title}
          onClose={() => setHistoryOpen(false)}
        />
      )}
    </CourseShell>
  );
}
