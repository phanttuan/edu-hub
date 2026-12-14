"use client";

import { useRouter } from "next/navigation";
import { Archive, Eye, RefreshCw } from "lucide-react";
import type { LessonTypeKey } from "@/lib/types/learning-content";
import { CHOOSER_ITEMS, LESSON_TYPE_META } from "@/lib/lesson-types";
import { Button, Spinner } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { useUnsavedLeaveGuard } from "@/lib/use-unsaved-leave-guard";
import CourseShell, { coursePathOf, useCourseContent } from "./CourseShell";
import ActivityChooser from "./ActivityChooser";
import CourseHero, { HeroButton } from "./CourseHero";
import AssignmentForm from "./lesson-editor/AssignmentForm";
import EditorSidebar from "./lesson-editor/EditorSidebar";
import LessonForm from "./lesson-editor/LessonForm";
import QuizForm from "./lesson-editor/QuizForm";
import { ASSIGNMENT_ITEM, QUIZ_ITEM, type EditorActivityType } from "./lesson-editor/editor-shared";
import { useAssignmentEditor } from "./lesson-editor/useAssignmentEditor";
import { useEditorCore } from "./lesson-editor/useEditorCore";
import { useLessonEditor } from "./lesson-editor/useLessonEditor";
import { useQuizEditor } from "./lesson-editor/useQuizEditor";

export type { EditorActivityType } from "./lesson-editor/editor-shared";

interface LessonEditorProps {
  courseId: string;
  sectionId?: string;
  type?: EditorActivityType;
  lessonId?: string;
  assignmentId?: string;
  quizId?: string;
}

/**
 * Trình soạn hoạt động / học liệu của giáo viên: chọn loại → form tương ứng (học liệu, bài tập, đề kiểm tra).
 * NC-C3: logic nằm trong các hook `lesson-editor/use*Editor`, giao diện trong `lesson-editor/*Form`; file này chỉ ghép
 * phần đầu trang, form và khung bên phải.
 */
export default function LessonEditor({ courseId, sectionId, type: typeFromQuery, lessonId, assignmentId, quizId }: LessonEditorProps) {
  const router = useRouter();
  const { t } = useI18n();
  const isQuiz = typeFromQuery === "QUIZ" || Boolean(quizId);
  const isAssignment = typeFromQuery === "ASSIGNMENT" || Boolean(assignmentId);
  const isEdit = Boolean(lessonId) || Boolean(assignmentId) || Boolean(quizId);
  const coursePath = coursePathOf("TEACHER", courseId);
  const { course } = useCourseContent(courseId);

  const core = useEditorCore(sectionId);
  const targetModuleId = core.moduleId || course?.modules[0]?.id || "";
  const targetModule = course?.modules.find((m) => m.id === targetModuleId);
  const lessonTypeFromQuery = typeFromQuery && typeFromQuery !== "ASSIGNMENT" && typeFromQuery !== "QUIZ" ? (typeFromQuery as LessonTypeKey) : undefined;

  const lesson = useLessonEditor(core, { courseId, lessonId, typeFromQuery: lessonTypeFromQuery, coursePath, targetModuleId });
  const assignment = useAssignmentEditor(core, { courseId, assignmentId, coursePath, fallbackModuleId: targetModuleId });
  const quiz = useQuizEditor(core, { courseId, quizId, enabled: isQuiz, isEdit, coursePath, fallbackModuleId: targetModuleId });

  const type: EditorActivityType | undefined = isQuiz ? "QUIZ" : isAssignment ? "ASSIGNMENT" : lesson.type;
  const meta = type === "ASSIGNMENT" ? ASSIGNMENT_ITEM : type === "QUIZ" ? QUIZ_ITEM : type ? LESSON_TYPE_META[type] : undefined;
  const typeInfo =
    type === "ASSIGNMENT" ? ASSIGNMENT_ITEM : type === "QUIZ" ? QUIZ_ITEM : type ? CHOOSER_ITEMS.find((i) => i.type === type) : undefined;
  const loadError = lesson.loadError || assignment.loadError || quiz.loadError;
  const backToCourse = `${coursePath}#module-section-${targetModuleId}`;
  const newActivityHref = `/teacher/content/courses/${courseId}/lessons/new?section=${targetModuleId}`;

  const confirmLeave = useUnsavedLeaveGuard({
    dirty: core.dirty,
    title: t("lessonEditor.discardChangesTitle"),
    message: t("lessonEditor.discardChangesMsg"),
    confirmText: t("lessonEditor.discardConfirm"),
    cancelText: t("lessonEditor.keepEditing"),
  });

  /** Rời trình soạn thảo — hỏi lại nếu còn thay đổi chưa lưu */
  const leaveTo = async (href: string) => {
    if (!(await confirmLeave())) return;
    core.setDirty(false);
    router.push(href);
  };
  const handleCancel = () => leaveTo(isEdit && lessonId ? `${coursePath}/lessons/${lessonId}` : backToCourse);

  const formProps = { courseId, core, modules: course?.modules ?? null, moduleValue: targetModuleId, isEdit, onCancel: handleCancel };

  const sidebar = isQuiz
    ? {
        note: quiz.locked
          ? t("lessonEditor.sideQuizClosed")
          : quiz.editPublished
            ? t("lessonEditor.sideQuizPublished")
            : isEdit
              ? t("lessonEditor.sideQuizEditDraft")
              : t("lessonEditor.sideQuizCreate"),
        primary: {
          mode: quiz.primaryMode,
          label: isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn"),
          onClick: () => void quiz.save(quiz.primaryMode),
        },
        secondary:
          quiz.editDraft || !isEdit
            ? {
                mode: quiz.secondaryMode,
                publish: quiz.editDraft,
                label: quiz.editDraft ? t("lessonEditor.publishQuizBtn") : t("lessonEditor.saveDraftBtn"),
                onClick: () => void quiz.save(quiz.secondaryMode),
              }
            : undefined,
        disabled: quiz.locked,
      }
    : isAssignment
      ? {
          note: isEdit ? t("lessonEditor.sideAssignEdit") : t("lessonEditor.sideAssignCreate"),
          primary: {
            mode: "course" as const,
            label: isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn"),
            onClick: () => void assignment.save("course"),
          },
          secondary: !isEdit
            ? { mode: "draft" as const, label: t("lessonEditor.saveDraftBtn"), onClick: () => void assignment.save("draft") }
            : undefined,
        }
      : {
          note: core.visible ? t("lessonEditor.sideLessonVisible") : t("lessonEditor.sideLessonHidden"),
          primary: { mode: "course" as const, label: t("lessonEditor.saveAndReturnBtn"), onClick: () => void lesson.save("course") },
          secondary: { mode: "draft" as const, label: t("lessonEditor.saveDraftBtn"), onClick: () => void lesson.save("draft") },
          draftNote: t("lessonEditor.draftSideNote"),
        };

  const heroTitle = !type
    ? t("lessonEditor.addActivityHeading")
    : isEdit
      ? core.title || (isAssignment ? t("lessonEditor.editAssignFallback") : lesson.lesson?.title) || t("lessonEditor.editFallback")
      : t("lessonEditor.addNewPrefix", { label: meta?.label ?? "" });
  // Tiêu đề tab: sửa → "Chỉnh sửa: <tên mục>" (phân biệt với tab đang xem chính mục đó), thêm mới → như tiêu đề trang
  const tabTitle = isEdit && core.title ? `${t("lessonEditor.editFallback")}: ${core.title}` : heroTitle;
  const topicStat = { dot: "sky" as const, label: t("lessonEditor.intoTopicStat", { topic: targetModule?.title ?? "—" }) };

  return (
    <CourseShell course={course} role="TEACHER" backHref="/teacher/content/courses" activeModuleId={targetModuleId} activeLessonId={lessonId} beforeNavigate={confirmLeave} pageTitle={tabTitle}>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: meta?.icon,
            primary: course?.name ?? t("lessonEditor.courseFallback"),
            primaryHref: coursePath,
            secondary: targetModule?.title,
            secondaryHref: backToCourse,
          }}
          onNavigate={leaveTo}
          title={heroTitle}
          stats={
            !type
              ? [topicStat, { dot: "amber", label: t("lessonEditor.availableTypesStat", { count: CHOOSER_ITEMS.filter((i) => i.type).length }) }]
              : [
                  topicStat,
                  { dot: "amber", label: meta?.label ?? "" },
                  core.dirty
                    ? { dot: "rose", label: t("lessonEditor.unsavedChangesStat") }
                    : { dot: "emerald", label: isEdit ? t("lessonEditor.editingStat") : t("lessonEditor.newItemStat") },
                ]
          }
          brandTag={meta?.label ?? t("lessonEditor.activityFallback")}
          status={{
            caption: t("lessonEditor.modeCaption"),
            label: isEdit ? t("lessonEditor.editingStat") : t("lessonEditor.newItemStat"),
            tone: "sky",
          }}
          actions={
            isEdit && lesson.lesson ? (
              <HeroButton href={`${coursePath}/lessons/${lesson.lesson.id}`}>
                <Eye className="h-4 w-4" aria-hidden /> {t("lessonEditor.viewCurrentPage")}
              </HeroButton>
            ) : isEdit && quizId ? (
              <HeroButton href={`${coursePath}/quizzes/${quizId}`}>
                <Eye className="h-4 w-4" aria-hidden /> {t("lessonEditor.viewQuizBtn")}
              </HeroButton>
            ) : isEdit && assignmentId ? (
              <HeroButton href={`${coursePath}/assignments/${assignmentId}`}>
                <Eye className="h-4 w-4" aria-hidden /> {t("lessonEditor.viewAssignBtn")}
              </HeroButton>
            ) : type ? (
              <HeroButton href={newActivityHref}>
                <RefreshCw className="h-4 w-4" aria-hidden /> {t("lessonEditor.changeTypeBtn")}
              </HeroButton>
            ) : undefined
          }
        />
      </div>

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {course?.status === "ARCHIVED" ? (
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-slate-100 text-slate-500">
              <Archive className="h-8 w-8" aria-hidden />
            </div>
            <p className="mt-4 text-[18px] font-bold text-slate-900">{t("lessonEditor.archivedHeading")}</p>
            <p className="mt-1 max-w-md text-[14px] text-slate-600">{t("lessonEditor.archivedBody")}</p>
            <Button size="lg" className="mt-5 rounded-xl" onClick={() => router.push(coursePath)}>
              {t("lessonEditor.backToCourseBtn")}
            </Button>
          </div>
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-danger-soft p-6 text-red-700">
            {loadError}
          </div>
        ) : isEdit && !isAssignment && !isQuiz && !lesson.lesson ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Spinner label={t("lessonEditor.loadingLesson")} />
          </div>
        ) : !type ? (
          <ActivityChooser
            onSelect={(selected) => router.replace(`${newActivityHref}&type=${selected}`)}
            onSelectAssign={() => router.replace(`${newActivityHref}&type=ASSIGNMENT`)}
            onSelectQuiz={() => router.replace(`${newActivityHref}&type=QUIZ`)}
          />
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            {isAssignment ? (
              <AssignmentForm {...formProps} assignment={assignment} />
            ) : isQuiz ? (
              <QuizForm {...formProps} quiz={quiz} />
            ) : (
              <LessonForm {...formProps} lesson={lesson} />
            )}
            <EditorSidebar typeInfo={typeInfo} type={type} saving={core.saving} submitError={core.submitError} {...sidebar} />
          </div>
        )}
      </main>
    </CourseShell>
  );
}
