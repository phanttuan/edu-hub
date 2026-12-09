"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ClipboardList, FileText, FolderDown, Loader2, Megaphone, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { MySubmissionResponse, SubmissionDto, SubmissionFileDto } from "@/lib/types/submission";
import { deleteAssignment, fetchAssignmentDetail, releaseAssignmentGrades, reopenAssignment } from "@/lib/api/assignment-api";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { fetchMySubmission, removeSubmission } from "@/lib/api/submission-api";
import { formatDateTime, formatScore, submissionTypesLabel, timeRemainingLabel } from "@/lib/assignment-utils";
import { toast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Spinner } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import DocumentPreview from "@/components/resource/DocumentPreview";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { TeacherGradeHistoryModal } from "./ActivityGradeHistory";
import { Card } from "./assignment/assignment-ui";
import { ManualGradeDialog, OverrideDialog, StudentWorkDialog, type RowStudent } from "./assignment/AssignmentDialogs";
import AssignmentInfoAside from "./assignment/AssignmentInfoAside";
import StudentSubmissionCard from "./assignment/StudentSubmissionCard";
import SubmissionsExportPanel from "./assignment/SubmissionsExportPanel";
import TeacherSubmissionsPanel from "./assignment/TeacherSubmissionsPanel";
import { useSubmissionList } from "./assignment/use-submission-list";
import { useSubmissionsExport } from "./assignment/use-submissions-export";

interface AssignmentViewProps {
  courseId: string;
  assignmentId: string;
  role: CourseRole;
  backHref: string;
}

/**
 * Trang bài tập (học viên: trạng thái bài nộp; giáo viên: bảng bài nộp theo học viên).
 * NC-C3: các phần lớn nằm trong `./assignment/*`; tệp này chỉ điều phối dữ liệu, hero và hộp thoại.
 */
export default function AssignmentView({ courseId, assignmentId, role, backHref }: AssignmentViewProps) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf(role, courseId);
  const { course } = useCourseContent(courseId);
  const isTeacherView = role !== "STUDENT";

  const [assignment, setAssignment] = useState<AssignmentDto | null>(null);
  const [mine, setMine] = useState<MySubmissionResponse | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [previewFile, setPreviewFile] = useState<SubmissionFileDto | null>(null);
  const [viewing, setViewing] = useState<SubmissionDto | null>(null);
  const [historyFor, setHistoryFor] = useState<{ student: RowStudent; submissionId: string | null } | null>(null);
  const [gradeFor, setGradeFor] = useState<RowStudent | null>(null);
  const [overrideFor, setOverrideFor] = useState<{
    student: RowStudent;
    current: { dueAt: string | null; cutoffAt: string | null } | null;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<"" | "reopen" | "delete" | "release">("");
  const [now, setNow] = useState(() => Date.now());

  const list = useSubmissionList(courseId, assignmentId, isTeacherView);
  const exporter = useSubmissionsExport(courseId, assignmentId);
  const teacherData = list.query.data ?? null;
  const { invalidate: invalidateList } = list;

  const load = useCallback(
    () =>
      Promise.all([
        fetchAssignmentDetail(courseId, assignmentId),
        role === "STUDENT" ? fetchMySubmission(courseId, assignmentId) : Promise.resolve(null),
      ])
        .then(([a, m]) => {
          setAssignment(a);
          if (m) setMine(m);
          setError("");
        })
        .catch((err) => {
          setForbidden(isForbiddenError(err));
          setError((err as Error)?.message || translate("assignmentView.loadFailed"));
        }),
    [courseId, assignmentId, role],
  );

  /** Nạp lại bài tập và (giáo viên) bảng bài nộp sau một thao tác */
  const reload = useCallback(() => {
    if (isTeacherView) void invalidateList();
    return load();
  }, [isTeacherView, invalidateList, load]);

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
  const window_ = role === "STUDENT" ? mine?.window : teacherData?.window;
  const remaining = useMemo(() => {
    void locale;
    return assignment ? timeRemainingLabel(mine?.window.dueAt ?? assignment.dueAt, submission, now) : null;
  }, [assignment, submission, now, mine, locale]);
  const listForbidden = isForbiddenError(list.query.error);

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
      await reload();
    } catch (err) {
      toast.error(t("assignmentView.reopenFailedToast"), (err as Error)?.message || t("common.retry"));
    } finally {
      setBusyAction("");
    }
  };

  // NC-A5: xóa mềm — bài tập vào thùng rác, khôi phục được trong 30 ngày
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
    const ok = await confirm({
      title: t("assignmentView.releaseConfirmTitle"),
      message: t("assignmentView.releaseConfirmBody", { count: teacherData?.summary.graded ?? 0 }),
      confirmText: t("assignmentView.releaseConfirmBtn"),
    });
    if (!ok) return;
    setBusyAction("release");
    try {
      const res = await releaseAssignmentGrades(courseId, assignmentId);
      toast.success(t("assignmentView.releasedToast"), t("assignmentView.releasedDesc", { count: res.notifiedCount }));
      await reload();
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
        label: assignment.cutoffAt ? t("assignmentView.statLateCutoff", { date: formatDateTime(assignment.cutoffAt) }) : t("assignmentView.statAllowLate"),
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
        label: t("assignmentView.statSubmittedRatio", { submitted: teacherData.summary.submitted, enrolled: teacherData.summary.enrolled }),
      });
    }
    if (isArchived) {
      stats.push({ dot: "slate", label: role === "TEACHER" ? t("assignmentView.statArchivedTeacher") : t("assignmentView.statArchivedStudent") });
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

  const spin = (key: typeof busyAction, Icon: typeof Pencil) =>
    busyAction === key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />;
  const backButton = (
    <HeroButton href={`${coursePath}#module-section-${assignment?.moduleId ?? ""}`}>
      <ArrowLeft className="h-4 w-4" aria-hidden /> {t("assignmentView.backToCourse")}
    </HeroButton>
  );

  const heroActions =
    role === "TEACHER" ? (
      <>
        {assignment && assignment.status !== "CLOSED" && !isArchived && (
          <HeroButton
            variant="solid"
            href={`/teacher/content/courses/${courseId}/lessons/new?section=${assignment.moduleId}&type=ASSIGNMENT&assignmentId=${assignment.id}`}
          >
            <Pencil className="h-4 w-4" aria-hidden /> {t("assignmentView.editBtn")}
          </HeroButton>
        )}
        {assignment && assignment.status === "CLOSED" && !isArchived && (
          <HeroButton variant="solid" onClick={handleReopen} disabled={busyAction !== ""}>
            {spin("reopen", RotateCcw)} {t("assignmentView.reopenBtn")}
          </HeroButton>
        )}
        {assignment && gradesPending && assignment.status !== "DRAFT" && !isArchived && (
          <HeroButton onClick={handleRelease} disabled={busyAction !== ""}>
            {spin("release", Megaphone)} {t("assignmentView.releaseBtn")}
          </HeroButton>
        )}
        {/* NC-A3: gói .zip tạo bằng việc nền; chỉ hiện khi đã có bài nộp */}
        {teacherData && teacherData.summary.submitted > 0 && (
          <HeroButton onClick={() => void exporter.start()} disabled={exporter.busy}>
            {exporter.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FolderDown className="h-4 w-4" aria-hidden />}{" "}
            {t("assignmentView.downloadAllZipBtn")}
          </HeroButton>
        )}
        {assignment && !isArchived && (
          <HeroButton onClick={handleDelete} disabled={busyAction !== ""}>
            {spin("delete", Trash2)} {t("assignmentView.deleteBtn")}
          </HeroButton>
        )}
        {backButton}
      </>
    ) : (
      backButton
    );

  const pageError = error || (listForbidden ? (list.query.error as Error).message : "");

  return (
    <CourseShell course={course} courseId={courseId} role={role} backHref={backHref} activeModuleId={assignment?.moduleId} pageTitle={assignment?.title}>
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
        {pageError && (forbidden || listForbidden) ? (
          <AccessDenied variant="inline" message={pageError} backHref={coursePath} backLabel={t("assignmentView.backToCourse")} />
        ) : pageError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-danger-soft p-6 text-danger">
            {pageError}
          </div>
        ) : !assignment ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Spinner size="md" />
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <Card title={t("assignmentView.instructionsCard")} icon={FileText}>
                {assignment.description ? (
                  <RichContent html={assignment.description} className="px-5 py-4 !text-[14.5px] text-slate-700" />
                ) : assignment.descriptionHidden ? (
                  <p className="px-5 py-6 text-[13.5px] italic text-muted">
                    {t("assignmentView.hiddenUntilOpen", { date: formatDateTime(assignment.openAt) })}
                  </p>
                ) : (
                  <p className="px-5 py-6 text-[13.5px] italic text-slate-500">{t("assignmentView.noDescription")}</p>
                )}
              </Card>

              {role === "STUDENT" ? (
                mine && (
                  <StudentSubmissionCard
                    courseId={courseId}
                    assignment={assignment}
                    mine={mine}
                    remaining={remaining}
                    submitHref={`${coursePath}/assignments/${assignmentId}/submit`}
                    removing={removing}
                    onRemove={handleRemove}
                    onPreviewFile={setPreviewFile}
                  />
                )
              ) : (
                <>
                  <SubmissionsExportPanel state={exporter} />
                  <TeacherSubmissionsPanel
                    assignment={assignment}
                    gradeHref={(id) => `${coursePath}/assignments/${assignmentId}/submissions/${id}`}
                    isArchived={isArchived}
                    now={now}
                    list={list}
                    actions={{
                      onViewWork: setViewing,
                      onPreviewFile: setPreviewFile,
                      onHistory: (student, submissionId) => setHistoryFor({ student, submissionId }),
                      onManualGrade: setGradeFor,
                      onOverride: (student, current) => setOverrideFor({ student, current }),
                    }}
                  />
                </>
              )}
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

            <AssignmentInfoAside
              assignment={assignment}
              role={role}
              topicTitle={topic?.title}
              rules={role === "STUDENT" && assignment.allowFileSubmission ? mine?.rules : null}
            />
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
            void reload();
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
            void reload();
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

      <StudentWorkDialog submission={viewing} onClose={() => setViewing(null)} />
    </CourseShell>
  );
}
