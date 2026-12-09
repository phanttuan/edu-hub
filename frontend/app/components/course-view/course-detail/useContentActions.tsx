"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, LogOut, RotateCcw } from "lucide-react";
import type { CourseContentDto, LessonDto, ModuleDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import { deleteLesson, deleteModule, setContentVisibility, toggleLessonProgress, updateLesson } from "@/lib/api/learning-content-api";
import { leaveCourse, regenerateCourseCode, updateCourseStatus } from "@/lib/api/course-api";
import { closeAssignment, publishAssignment } from "@/lib/api/assignment-api";
import { closeQuiz, deleteQuiz, formatQuizApiError, isAnswersExposedError, publishQuiz, reopenQuiz } from "@/lib/api/quiz-api";
import { useConfirm } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { queryKeys } from "@/lib/query/keys";
import { useI18n } from "@/lib/i18n";

/** Số ngày mục đã xóa được giữ trong thùng rác (khớp TRASH_RETENTION_DAYS của máy chủ) */
export const TRASH_RETENTION_DAYS = 30;

type Setter<T> = (updater: T | ((prev: T) => T)) => void;

interface ActionDeps {
  courseId: string;
  course: CourseContentDto | null;
  setCourse: Setter<CourseContentDto | null>;
  backHref: string;
  reloadCourse: () => Promise<unknown>;
  reloadAll: () => Promise<unknown>;
  refreshAssignments: () => Promise<unknown>;
  refreshQuizzes: () => Promise<unknown>;
}

const strong = (text: string | undefined) => <strong className="text-slate-800">{text}</strong>;

/**
 * Thao tác trên nội dung khóa học (trang chi tiết khóa): ẩn / hiện, công bố, đóng, xóa (chuyển vào thùng rác — NC-A5),
 * tiến độ của học viên, đổi mã khóa học, rời khóa học, khôi phục khóa đã lưu trữ.
 */
export function useContentActions(deps: ActionDeps) {
  const { courseId, course, setCourse } = deps;
  const { t } = useI18n();
  const confirm = useConfirm();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [restoring, setRestoring] = useState(false);

  /** Mục vừa chuyển vào thùng rác → danh sách thùng rác (nếu đang mở) phải tải lại */
  const invalidateTrash = () => queryClient.invalidateQueries({ queryKey: queryKeys.course.trash(courseId) });

  const fail = (err: unknown, fallback: string) => toast.error((err as Error)?.message || fallback);

  function visibilityAction(kind: "module" | "assignment" | "quiz", item: { id: string; hiddenFromCourse?: boolean }) {
    return {
      label: item.hiddenFromCourse ? t("courseDetail.showInCourse") : t("courseDetail.hideFromCourse"),
      icon: item.hiddenFromCourse ? Eye : EyeOff,
      onClick: async () => {
        try {
          await setContentVisibility(courseId, kind, item.id, !item.hiddenFromCourse);
          await deps.reloadAll();
          toast.success(item.hiddenFromCourse ? t("courseDetail.toastShownInCourse") : t("courseDetail.toastHiddenFromCourse"));
        } catch (err) {
          fail(err, t("courseDetail.errVisibility"));
        }
      },
    };
  }

  const deleteModuleToTrash = async (mod: ModuleDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("courseDetail.deleteTopicTitle"),
      message: (
        <>
          {strong(mod.title)} {t("courseDetail.deleteTopicBody", { days: TRASH_RETENTION_DAYS })}
        </>
      ),
      confirmText: t("courseDetail.moveToTrashConfirm"),
    });
    if (!ok) return;
    try {
      await deleteModule(mod.id);
      toast.success(t("courseDetail.toastTopicDeleted"));
      void invalidateTrash();
      await deps.reloadAll();
    } catch (err) {
      fail(err, t("courseDetail.errTopicDelete"));
    }
  };

  const deleteLessonToTrash = async (lesson: LessonDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("courseDetail.deleteLessonTitle"),
      message: (
        <>
          {strong(lesson.title)} {t("courseDetail.deleteLessonBody", { days: TRASH_RETENTION_DAYS })}
        </>
      ),
      confirmText: t("courseDetail.moveToTrashConfirm"),
    });
    if (!ok) return;
    try {
      await deleteLesson(lesson.id);
      toast.success(t("courseDetail.toastDeleted"));
      void invalidateTrash();
      await deps.reloadCourse();
    } catch (err) {
      fail(err, t("courseDetail.errDelete"));
    }
  };

  const toggleLessonPublish = async (lesson: LessonDto) => {
    const nextStatus = lesson.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    try {
      await updateLesson(lesson.id, { status: nextStatus });
      toast.success(nextStatus === "PUBLISHED" ? t("courseDetail.toastPublishedLesson") : t("courseDetail.toastHiddenLesson"));
      await deps.reloadCourse();
    } catch (err) {
      fail(err, t("courseDetail.errToggleLesson"));
    }
  };

  const toggleStudentProgress = async (lesson: LessonDto) => {
    const targetState = !lesson.isCompleted;
    setCourse((prev) =>
      prev
        ? {
            ...prev,
            modules: prev.modules.map((m) => ({
              ...m,
              lessons: m.lessons.map((l) => (l.id === lesson.id ? { ...l, isCompleted: targetState } : l)),
            })),
          }
        : prev,
    );
    try {
      await toggleLessonProgress(lesson.id, targetState);
      toast.success(targetState ? t("courseDetail.toastMarkedDone") : t("courseDetail.toastUnmarkedDone"));
    } catch {
      toast.error(t("courseDetail.errUpdateProgress"));
    }
    await deps.reloadCourse();
  };

  // ---- Bài tập ----
  const publishAssignmentAction = async (assignment: AssignmentDto) => {
    try {
      await publishAssignment(courseId, assignment.id);
      toast.success(t("courseDetail.toastAssignPublished"));
      void deps.refreshAssignments();
    } catch (err) {
      fail(err, t("courseDetail.errPublish"));
    }
  };

  const closeAssignmentAction = async (assignment: AssignmentDto) => {
    const ok = await confirm({
      tone: "danger",
      icon: EyeOff,
      title: t("courseDetail.closeAssignTitle"),
      message: (
        <>
          {strong(assignment.title)} {t("courseDetail.closeAssignBodyPrefix")} {strong(t("courseDetail.closeAssignBodyStrong"))}.
        </>
      ),
      confirmText: t("courseDetail.closeAssignConfirm"),
    });
    if (!ok) return;
    try {
      await closeAssignment(courseId, assignment.id);
      toast.success(t("courseDetail.toastAssignClosed"));
      void deps.refreshAssignments();
    } catch (err) {
      fail(err, t("courseDetail.errCloseAssign"));
    }
  };

  // ---- Đề kiểm tra ----
  const publishQuizAction = async (quiz: QuizDto) => {
    try {
      await publishQuiz(courseId, quiz.id);
      toast.success(t("courseDetail.toastQuizPublished"));
      void deps.refreshQuizzes();
    } catch (err) {
      toast.error(formatQuizApiError(err, t("courseDetail.errPublishQuiz")));
    }
  };

  const deleteQuizToTrash = async (quiz: QuizDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("courseDetail.deleteQuizTitle"),
      message: (
        <>
          {t("courseDetail.deleteQuizBodyPrefix")} {strong(quiz.title)}{" "}
          {t("courseDetail.deleteQuizBodySuffix", { days: TRASH_RETENTION_DAYS })}
        </>
      ),
      confirmText: t("courseDetail.moveToTrashConfirm"),
    });
    if (!ok) return;
    try {
      await deleteQuiz(courseId, quiz.id);
      toast.success(t("courseDetail.toastQuizDeleted"));
      void invalidateTrash();
      void deps.refreshQuizzes();
    } catch (err) {
      toast.error(formatQuizApiError(err, t("courseDetail.errDeleteQuiz")));
    }
  };

  const closeQuizAction = async (quiz: QuizDto) => {
    const ok = await confirm({
      tone: "danger",
      icon: EyeOff,
      title: t("courseDetail.closeQuizTitle"),
      message: (
        <>
          {strong(quiz.title)} {t("courseDetail.closeQuizBodyPrefix")} {strong(t("courseDetail.closeQuizBodyStrong"))}
          {t("courseDetail.closeQuizBodySuffix")}
        </>
      ),
      confirmText: t("courseDetail.closeQuizConfirm"),
    });
    if (!ok) return;
    try {
      await closeQuiz(courseId, quiz.id);
      toast.success(t("courseDetail.toastQuizClosed"));
      void deps.refreshQuizzes();
    } catch (err) {
      toast.error(formatQuizApiError(err, t("courseDetail.errCloseQuiz")));
    }
  };

  const reopenQuizAction = async (quiz: QuizDto) => {
    const ok = await confirm({
      tone: "primary",
      icon: RotateCcw,
      title: t("courseDetail.reopenQuizTitle"),
      message: (
        <>
          {strong(quiz.title)} {t("courseDetail.reopenQuizBodySuffix")}
        </>
      ),
      confirmText: t("courseDetail.reopenQuizConfirm"),
    });
    if (!ok) return;
    try {
      try {
        await reopenQuiz(courseId, quiz.id);
      } catch (err) {
        if (!isAnswersExposedError(err)) throw err;
        const ack = await confirm({
          tone: "warning",
          title: t("courseDetail.answersExposedTitle"),
          message: t("courseDetail.answersExposedReopenMsg"),
          confirmText: t("courseDetail.continueAnyway"),
          cancelText: t("courseDetail.cancel"),
        });
        if (!ack) return;
        await reopenQuiz(courseId, quiz.id, true);
      }
      toast.success(t("courseDetail.toastQuizReopened"));
      void deps.refreshQuizzes();
    } catch (err) {
      toast.error(formatQuizApiError(err, t("courseDetail.errReopenQuiz")));
    }
  };

  // ---- Khóa học ----
  const restoreCourse = async () => {
    const ok = await confirm({
      tone: "primary",
      icon: RotateCcw,
      title: t("courseDetail.restoreCourseTitle"),
      message: (
        <>
          {strong(course?.name)} {t("courseDetail.restoreCourseBody")}
        </>
      ),
      confirmText: t("courseDetail.restoreCourseConfirm"),
    });
    if (!ok) return;
    setRestoring(true);
    try {
      await updateCourseStatus(courseId, "ACTIVE");
      toast.success(t("courseDetail.toastCourseRestored"));
      void queryClient.invalidateQueries({ queryKey: queryKeys.course.all });
      await deps.reloadCourse();
    } catch (err) {
      fail(err, t("courseDetail.errCourseRestore"));
    } finally {
      setRestoring(false);
    }
  };

  const leave = async () => {
    const ok = await confirm({
      tone: "danger",
      icon: LogOut,
      title: t("courseDetail.leaveTitle"),
      message: (
        <>
          {t("courseDetail.leaveBodyPrefix")} {strong(course?.name)} {t("courseDetail.leaveBodySuffix")}
        </>
      ),
      confirmText: t("courseDetail.leaveConfirm"),
    });
    if (!ok) return;
    try {
      await leaveCourse(courseId);
      void queryClient.invalidateQueries({ queryKey: queryKeys.course.all });
      router.push(deps.backHref);
    } catch (err) {
      fail(err, t("courseDetail.errLeave"));
    }
  };

  const regenerateCode = async () => {
    const ok = await confirm({
      tone: "warning",
      icon: KeyRound,
      title: t("courseDetail.regenCodeTitle"),
      message: <>{t("courseDetail.regenCodeBody")}</>,
      confirmText: t("courseDetail.regenCodeConfirm"),
    });
    if (!ok) return;
    try {
      const updated = await regenerateCourseCode(courseId);
      setCourse((prev) => (prev ? { ...prev, courseCode: updated.courseCode } : prev));
      toast.success(t("courseDetail.toastNewCode", { code: updated.courseCode }));
    } catch (err) {
      fail(err, t("courseDetail.errRegenCode"));
    }
  };

  return {
    visibilityAction,
    deleteModuleToTrash,
    deleteLessonToTrash,
    toggleLessonPublish,
    toggleStudentProgress,
    publishAssignment: publishAssignmentAction,
    closeAssignment: closeAssignmentAction,
    publishQuiz: publishQuizAction,
    deleteQuizToTrash,
    closeQuiz: closeQuizAction,
    reopenQuiz: reopenQuizAction,
    restoreCourse,
    restoring,
    leave,
    regenerateCode,
  };
}

export type ContentActions = ReturnType<typeof useContentActions>;
