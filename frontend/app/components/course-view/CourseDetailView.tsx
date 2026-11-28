"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronDown,
  ChevronRight,
  Plus,
  Pencil,
  Trash2,
  CheckCircle2,
  Circle,
  GripVertical,
  Sparkles,
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  Archive,
  RotateCcw,
  FileText,
  Download,
  ClipboardList,
  CheckSquare,
  AlertTriangle,
  CalendarDays,
  Loader2,
  Mail,
  UserX,
  X,
  ArrowUp,
  ArrowDown,
  LogOut,
  KeyRound,
} from "lucide-react";
import type { LessonDto, ModuleDto, ResourceDto } from "@/lib/types/learning-content";
import { COURSE_STATUS_LABEL, type CourseMembersResponse, type CourseMemberDto } from "@/lib/types/course";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import {
  createModule,
  updateModule,
  deleteModule,
  setContentVisibility,
  reorderModules,
  updateLesson,
  deleteLesson,
  reorderModuleItems,
  toggleLessonProgress,
} from "@/lib/api/learning-content-api";
import { triggerResourceDownload } from "@/lib/api/resource-api";
import {
  updateCourseStatus,
  fetchCourseMembers,
  removeCourseMember,
  restoreCourseMember,
  leaveCourse,
  regenerateCourseCode,
} from "@/lib/api/course-api";
import AccessDenied from "@/app/components/common/AccessDenied";
import { formatDate as formatDateShared } from "@/lib/format-date";
import {
  fetchCourseAssignments,
  publishAssignment,
  closeAssignment,
  updateAssignment,
} from "@/lib/api/assignment-api";
import {
  fetchCourseQuizzes,
  publishQuiz,
  closeQuiz,
  reopenQuiz,
  deleteQuiz,
  updateQuiz,
  formatQuizApiError,
  isAnswersExposedError,
} from "@/lib/api/quiz-api";
import DocumentPreview from "@/components/resource/DocumentPreview";
import RichContent from "@/components/content/RichContent";
import KebabMenu from "@/components/ui/KebabMenu";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { LESSON_TYPE_META, fileTypeLabel, formatFileSize } from "@/lib/lesson-types";
import { formatDateTime, formatScore, submissionStateLabel, type SubmissionStateTone } from "@/lib/assignment-utils";
import CourseShell, { coursePathOf, useCourseContent, useCurrentUser } from "./CourseShell";
import CourseHero, { type HeroStatusTone } from "./CourseHero";
import { TeachingPlanLink } from "./TeachingPlanView";
import CourseSkeleton from "./CourseSkeleton";
import CourseGradebookTab from "./CourseGradebookTab";
import LearningAnalysisTab from "./LearningAnalysisTab";
import ModuleObjectives from "./ModuleObjectives";
import StudentGradesView from "./StudentGradesView";
import CourseAnnouncementsSection from "./CourseAnnouncementsSection";
import { translate, useI18n } from "@/lib/i18n";

type ModuleItem =
  | { kind: "lesson"; id: string; order: number; lesson: LessonDto }
  | { kind: "assignment"; id: string; order: number; assignment: AssignmentDto }
  | { kind: "quiz"; id: string; order: number; quiz: QuizDto };

const ITEM_KIND_RANK: Record<ModuleItem["kind"], number> = {
  lesson: 0,
  assignment: 1,
  quiz: 2,
};

const SUBMISSION_BADGE: Record<SubmissionStateTone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-600",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  danger: "border-red-200 bg-red-50 text-red-700",
  info: "border-sky-200 bg-sky-50 text-sky-700",
};

const COURSE_TABS = ["course", "members", "grades", "competency", "learning-analysis"] as const;
const isCourseTab = (value: string | null): value is CourseTab =>
  !!value && (COURSE_TABS as readonly string[]).includes(value);

interface CourseDetailViewProps {
  courseId: string;
  role: "TEACHER" | "STUDENT";
  backHref: string;
}

type CourseTab = "course" | "members" | "grades" | "competency" | "learning-analysis";

export default function CourseDetailView({ courseId, role, backHref }: CourseDetailViewProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const confirm = useConfirm();
  const { t } = useI18n();
  const { course, setCourse, loading, error: loadError, forbidden, reload: reloadData } = useCourseContent(courseId);
  const coursePath = coursePathOf(role, courseId);
  const tabParam = searchParams.get("tab");
  const activeTab: CourseTab = isCourseTab(tabParam) ? tabParam : "course";
  const setActiveTab = useCallback(
    (tab: CourseTab) => {
      const params = new URLSearchParams(window.location.search);
      if (tab === "course") params.delete("tab");
      else params.set("tab", tab);
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [router, pathname],
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [activeNavId, setActiveNavId] = useState<string>("");
  const [openedAt] = useState(() => Date.now());

  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});

  const currentUser = useCurrentUser(role);
  const isAdminViewer = currentUser?.roleCode === "ADMIN";

  const [editModeSetting, setEditMode] = useState(role === "TEACHER");
  const isArchived = course?.status === "ARCHIVED";
  const isReadOnly = isArchived || isAdminViewer;
  const editMode = editModeSetting && !isReadOnly;
  const [restoring, setRestoring] = useState(false);

  const [moduleModalOpen, setModuleModalOpen] = useState(false);
  const [editingModule, setEditingModule] = useState<ModuleDto | null>(null);
  const [moduleTitleInput, setModuleTitleInput] = useState("");

  const [previewResource, setPreviewResource] = useState<ResourceDto | null>(null);

  const [members, setMembers] = useState<CourseMembersResponse | null>(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState("");

  const isCourseOwner =
    role === "TEACHER" &&
    !!course?.owner?.id &&
    !!currentUser?.id &&
    String(currentUser.id) === String(course.owner.id);

  const [viewingMember, setViewingMember] = useState<
    (CourseMemberDto & { roleKind: "TEACHER" | "STUDENT" }) | null
  >(null);

  const [removingStudent, setRemovingStudent] = useState<CourseMemberDto | null>(null);
  const [removingLoading, setRemovingLoading] = useState(false);

  const formatDate = (dateStr?: string | null) => formatDateShared(dateStr, t("courseDetail.dateNotUpdated"));

  const courseStatusHero: Record<string, { caption: string; label: string; tone: HeroStatusTone }> = {
    ACTIVE: { caption: t("courseDetail.statusCaption"), label: COURSE_STATUS_LABEL.ACTIVE, tone: "emerald" },
    CLOSED: { caption: t("courseDetail.statusCaption"), label: COURSE_STATUS_LABEL.CLOSED, tone: "amber" },
    ARCHIVED: { caption: t("courseDetail.statusCaption"), label: COURSE_STATUS_LABEL.ARCHIVED, tone: "slate" },
  };

  useEffect(() => {
    const anyModalOpen = !!viewingMember || !!removingStudent || moduleModalOpen || !!previewResource;
    if (!anyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setViewingMember(null);
        setRemovingStudent(null);
        setModuleModalOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [viewingMember, removingStudent, moduleModalOpen, previewResource]);

  const handleConfirmRemove = async () => {
    if (!removingStudent) return;
    setRemovingLoading(true);
    try {
      const res = await removeCourseMember(courseId, removingStudent.id);
      const removedAt = new Date().toISOString();
      setMembers((prev) =>
        prev
          ? {
              ...prev,
              students: prev.students.filter((s) => s.id !== removingStudent.id),
              removedStudents: [
                { ...removingStudent, status: "REMOVED", removedAt },
                ...(prev.removedStudents ?? []),
              ],
            }
          : null,
      );
      showToast(res.message || t("courseDetail.toastRemovedMember", { name: removingStudent.fullName }));
      setRemovingStudent(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("courseDetail.errRemoveMember"));
    } finally {
      setRemovingLoading(false);
    }
  };

  const [restoringId, setRestoringId] = useState<string | null>(null);
  const handleRestore = async (student: CourseMemberDto) => {
    setRestoringId(student.id);
    try {
      const res = await restoreCourseMember(courseId, student.id);
      setMembers((prev) =>
        prev
          ? {
              ...prev,
              removedStudents: (prev.removedStudents ?? []).filter((s) => s.id !== student.id),
              students: [
                ...prev.students,
                { ...student, status: "ACTIVE", removedAt: null, joinedAt: student.joinedAt ?? new Date().toISOString() },
              ],
            }
          : null,
      );
      showToast(res.message || t("courseDetail.toastRestoredMember", { name: student.fullName }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("courseDetail.errRestoreMember"));
    } finally {
      setRestoringId(null);
    }
  };

  useEffect(() => {
    if (activeTab !== "members" || members || membersError) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setMembersLoading(true);
    });
    fetchCourseMembers(courseId)
      .then((data) => active && setMembers(data))
      .catch((err) => active && setMembersError((err as Error)?.message || translate("courseDetail.errLoadMembers")))
      .finally(() => active && setMembersLoading(false));
    return () => {
      active = false;
    };
  }, [activeTab, courseId, members, membersError]);

  const [assignments, setAssignments] = useState<AssignmentDto[]>([]);
  const [assignmentsError, setAssignmentsError] = useState("");
  const refreshAssignments = useCallback(async () => {
    try {
      const data = await fetchCourseAssignments(courseId);
      setAssignments(data);
      setAssignmentsError("");
    } catch (err) {
      setAssignmentsError((err as Error)?.message || translate("courseDetail.errLoadAssignments"));
    }
  }, [courseId]);

  useEffect(() => {
    let active = true;
    fetchCourseAssignments(courseId)
      .then((data) => {
        if (active) setAssignments(data);
      })
      .catch((err) => {
        if (active) setAssignmentsError((err as Error)?.message || translate("courseDetail.errLoadAssignments"));
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const [quizzes, setQuizzes] = useState<QuizDto[]>([]);
  const [quizzesError, setQuizzesError] = useState("");
  const refreshQuizzes = useCallback(async () => {
    try {
      const data = await fetchCourseQuizzes(courseId);
      setQuizzes(data);
      setQuizzesError("");
    } catch (err) {
      setQuizzesError((err as Error)?.message || translate("courseDetail.errLoadQuizzes"));
    }
  }, [courseId]);

  useEffect(() => {
    let active = true;
    fetchCourseQuizzes(courseId)
      .then((data) => {
        if (active) setQuizzes(data);
      })
      .catch((err) => {
        if (active) setQuizzesError((err as Error)?.message || translate("courseDetail.errLoadQuizzes"));
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const [toastMessage, setToastMessage] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMessage(""), 2500);
  };

  const [draggedModuleIndex, setDraggedModuleIndex] = useState<number | null>(null);
  const [draggedItemInfo, setDraggedItemInfo] = useState<{ moduleId: string; index: number } | null>(null);

  const moduleItems = useCallback(
    (m: ModuleDto): ModuleItem[] => {
      const items: ModuleItem[] = [
        ...(m.lessons ?? []).map((lesson) => ({ kind: "lesson" as const, id: lesson.id, order: lesson.orderIndex, lesson })),
        ...assignments
          .filter((a) => a.moduleId === m.id)
          .map((assignment) => ({ kind: "assignment" as const, id: assignment.id, order: assignment.orderIndex, assignment })),
        ...quizzes
          .filter((quiz) => quiz.moduleId === m.id)
          .map((quiz) => ({ kind: "quiz" as const, id: quiz.id, order: quiz.orderIndex ?? 0, quiz })),
      ];
      return items.sort((a, b) => a.order - b.order || ITEM_KIND_RANK[a.kind] - ITEM_KIND_RANK[b.kind]);
    },
    [assignments, quizzes],
  );

  const isExpanded = (modId: string) => !collapsedModules[modId];
  const toggleModuleAccordion = (modId: string) =>
    setCollapsedModules((prev) => ({ ...prev, [modId]: !prev[modId] }));

  const allExpanded = course?.modules?.every((m) => isExpanded(m.id)) ?? false;
  const toggleAllModules = () => {
    if (!course?.modules) return;
    const collapse = allExpanded;
    setCollapsedModules(Object.fromEntries(course.modules.map((m) => [m.id, collapse])));
  };

  const scrollToModule = useCallback((modId: string) => {
    setActiveNavId(modId);
    setCollapsedModules((prev) => ({ ...prev, [modId]: false }));
    const el = document.getElementById(`module-section-${modId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const pendingContentModule = useRef<string | null>(null);
  const openModuleFromReport = (moduleId: string, href: string) => {
    pendingContentModule.current = moduleId;
    setSearchQuery("");
    router.replace(href, { scroll: false });
  };

  useEffect(() => {
    if (activeTab !== "course" || !pendingContentModule.current) return;
    const frame = window.requestAnimationFrame(() => {
      const moduleId = pendingContentModule.current;
      if (!moduleId) return;
      pendingContentModule.current = null;
      scrollToModule(moduleId);
      document.getElementById(`module-section-${moduleId}`)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab, scrollToModule]);

  const scrolledFromHash = useRef(false);
  useEffect(() => {
    if (!course || scrolledFromHash.current) return;
    scrolledFromHash.current = true;
    const match = window.location.hash.match(/^#module-section-(\d+)$/);
    if (match) window.setTimeout(() => scrollToModule(match[1]), 100);
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) window.setTimeout(() => setSearchQuery(q), 0);
  }, [course, scrollToModule]);

  function visibilityAction(kind: "module" | "assignment" | "quiz", item: { id: string; hiddenFromCourse?: boolean }) {
    return {
      label: item.hiddenFromCourse ? t("courseDetail.showInCourse") : t("courseDetail.hideFromCourse"),
      icon: item.hiddenFromCourse ? Eye : EyeOff,
      onClick: async () => {
        try {
          await setContentVisibility(courseId, kind, item.id, !item.hiddenFromCourse);
          await Promise.all([reloadData(), refreshAssignments(), refreshQuizzes()]);
          showToast(item.hiddenFromCourse ? t("courseDetail.toastShownInCourse") : t("courseDetail.toastHiddenFromCourse"));
        } catch (err) {
          showToast((err as Error).message || t("courseDetail.errVisibility"));
        }
      },
    };
  }

  const handleOpenCreateModule = () => {
    setEditingModule(null);
    setModuleTitleInput("");
    setModuleModalOpen(true);
  };

  const handleOpenEditModule = (mod: ModuleDto) => {
    setEditingModule(mod);
    setModuleTitleInput(mod.title);
    setModuleModalOpen(true);
  };

  const handleSaveModule = async () => {
    if (!moduleTitleInput.trim()) {
      showToast(t("courseDetail.errTopicTitleRequired"));
      return;
    }
    try {
      if (editingModule) {
        await updateModule(editingModule.id, moduleTitleInput.trim());
        showToast(t("courseDetail.toastTopicUpdated"));
      } else {
        await createModule(courseId, moduleTitleInput.trim());
        showToast(t("courseDetail.toastTopicCreated"));
      }
      setModuleModalOpen(false);
      await reloadData();
    } catch (err) {
      showToast((err as Error)?.message || (editingModule ? t("courseDetail.errTopicUpdate") : t("courseDetail.errTopicCreate")));
    }
  };

  const handleDeleteModule = async (mod: ModuleDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("courseDetail.deleteTopicTitle"),
      message: (
        <>
          <strong className="text-slate-800">{mod.title}</strong> {t("courseDetail.deleteTopicBody")}
        </>
      ),
      confirmText: t("courseDetail.deleteTopicConfirm"),
    });
    if (!ok) return;
    try {
      await deleteModule(mod.id);
      showToast(t("courseDetail.toastTopicDeleted"));
      await reloadData();
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errTopicDelete"));
    }
  };

  const handleRestoreCourse = async () => {
    const ok = await confirm({
      tone: "primary",
      icon: RotateCcw,
      title: t("courseDetail.restoreCourseTitle"),
      message: (
        <>
          <strong className="text-slate-800">{course?.name}</strong> {t("courseDetail.restoreCourseBody")}
        </>
      ),
      confirmText: t("courseDetail.restoreCourseConfirm"),
    });
    if (!ok) return;
    setRestoring(true);
    try {
      await updateCourseStatus(courseId, "ACTIVE");
      showToast(t("courseDetail.toastCourseRestored"));
      await reloadData();
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errCourseRestore"));
    } finally {
      setRestoring(false);
    }
  };

  const handleDeleteLesson = async (lesson: LessonDto) => {
    const ok = await confirm({
      tone: "danger",
      title: t("courseDetail.deleteLessonTitle"),
      message: (
        <>
          <strong className="text-slate-800">{lesson.title}</strong> {t("courseDetail.deleteLessonBody")}
        </>
      ),
      confirmText: t("courseDetail.deleteConfirm"),
    });
    if (!ok) return;
    try {
      await deleteLesson(lesson.id);
      showToast(t("courseDetail.toastDeleted"));
      await reloadData();
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errDelete"));
    }
  };

  const handleTogglePublish = async (lesson: LessonDto) => {
    const nextStatus = lesson.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED";
    try {
      await updateLesson(lesson.id, { status: nextStatus });
      showToast(nextStatus === "PUBLISHED" ? t("courseDetail.toastPublishedLesson") : t("courseDetail.toastHiddenLesson"));
      await reloadData();
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errToggleLesson"));
    }
  };

  const handleToggleStudentProgress = async (lesson: LessonDto) => {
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
        : prev
    );
    try {
      await toggleLessonProgress(lesson.id, targetState);
      showToast(targetState ? t("courseDetail.toastMarkedDone") : t("courseDetail.toastUnmarkedDone"));
      await reloadData();
    } catch {
      showToast(t("courseDetail.errUpdateProgress"));
      await reloadData();
    }
  };

  const handleModuleDragStart = (e: React.DragEvent, index: number) => {
    e.stopPropagation();
    setDraggedModuleIndex(index);
  };

  const handleDragOver = (e: React.DragEvent) => e.preventDefault();

  const handleModuleDrop = async (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!course?.modules) return;

    if (draggedItemInfo) {
      const target = course.modules[dropIndex];
      if (target) await handleItemDrop(e, target.id, 0);
      return;
    }

    if (draggedModuleIndex === null || draggedModuleIndex === dropIndex) return;

    let updated = [...course.modules];
    const [moved] = updated.splice(draggedModuleIndex, 1);
    updated.splice(dropIndex, 0, moved);
    const defaultModule = updated.find((m) => m.isDefault);
    if (defaultModule) updated = [defaultModule, ...updated.filter((m) => m !== defaultModule)];

    setCourse({ ...course, modules: updated });
    setDraggedModuleIndex(null);

    try {
      await reorderModules(courseId, updated.map((m) => m.id));
      showToast(t("courseDetail.toastTopicOrderSaved"));
    } catch {
      showToast(t("courseDetail.errTopicOrder"));
      await reloadData();
    }
  };

  const handleItemDragStart = (e: React.DragEvent, moduleId: string, index: number) => {
    e.stopPropagation();
    setDraggedItemInfo({ moduleId, index });
  };

  const handleItemDrop = async (e: React.DragEvent, targetModId: string, dropIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!draggedItemInfo || !course?.modules) return;

    const sourceMod = course.modules.find((m) => m.id === draggedItemInfo.moduleId);
    if (!sourceMod) return;

    const sourceItems = moduleItems(sourceMod);
    const movedItem = sourceItems[draggedItemInfo.index];
    if (!movedItem) return;

    if (sourceMod.id === targetModId && draggedItemInfo.index === dropIndex) {
      setDraggedItemInfo(null);
      return;
    }

    if (sourceMod.id !== targetModId) {
      setDraggedItemInfo(null);

      if (movedItem.kind === "lesson") {
        try {
          const updated = await updateLesson(movedItem.id, { moduleId: targetModId });
          setCourse((prev) =>
            prev
              ? {
                  ...prev,
                  modules: prev.modules.map((m) =>
                    m.id === sourceMod.id
                      ? { ...m, lessons: m.lessons.filter((l) => l.id !== movedItem.id) }
                      : m.id === targetModId
                        ? { ...m, lessons: [...m.lessons, { ...movedItem.lesson, ...updated }] }
                        : m,
                  ),
                }
              : prev,
          );
          showToast(t("courseDetail.toastMovedToTopic"));
        } catch (err) {
          showToast((err as Error)?.message || t("courseDetail.errMoveToTopic"));
          await reloadData();
        }
        return;
      }

      if (movedItem.kind === "assignment") {
        if (movedItem.assignment.status !== "DRAFT") {
          showToast(t("courseDetail.onlyDraftAssignMove"));
          return;
        }
        try {
          const updated = await updateAssignment(courseId, movedItem.id, { moduleId: targetModId });
          setAssignments((prev) => prev.map((a) => (a.id === movedItem.id ? { ...a, ...updated } : a)));
          showToast(t("courseDetail.toastMovedAssign"));
        } catch (err) {
          showToast((err as Error)?.message || t("courseDetail.errMoveAssign"));
          await refreshAssignments();
        }
        return;
      }

      if (movedItem.quiz.status !== "DRAFT") {
        showToast(t("courseDetail.onlyDraftQuizMove"));
        return;
      }
      try {
        const updated = await updateQuiz(courseId, movedItem.id, { moduleId: targetModId });
        setQuizzes((prev) => prev.map((q) => (q.id === movedItem.id ? { ...q, ...updated } : q)));
        showToast(t("courseDetail.toastMovedQuiz"));
      } catch (err) {
        showToast(formatQuizApiError(err, t("courseDetail.errMoveQuiz")));
        await refreshQuizzes();
      }
      return;
    }

    setDraggedItemInfo(null);
    await reorderWithin(sourceMod, draggedItemInfo.index, dropIndex);
  };

  const reorderWithin = async (mod: ModuleDto, from: number, to: number) => {
    if (!course) return;
    const items = [...moduleItems(mod)];
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    const reordered = items.map((item, i) => ({ ...item, order: i + 1 }));

    const updatedLessons = reordered
      .filter((i): i is Extract<ModuleItem, { kind: "lesson" }> => i.kind === "lesson")
      .map((i) => ({ ...i.lesson, orderIndex: i.order }));
    const orderOf = (kind: ModuleItem["kind"]) =>
      new Map(reordered.filter((i) => i.kind === kind).map((i) => [i.id, i.order]));
    const assignmentOrder = orderOf("assignment");
    const quizOrder = orderOf("quiz");
    setCourse({
      ...course,
      modules: course.modules.map((m) => (m.id === mod.id ? { ...m, lessons: updatedLessons } : m)),
    });
    setAssignments((prev) => prev.map((a) => (assignmentOrder.has(a.id) ? { ...a, orderIndex: assignmentOrder.get(a.id)! } : a)));
    setQuizzes((prev) => prev.map((q) => (quizOrder.has(q.id) ? { ...q, orderIndex: quizOrder.get(q.id)! } : q)));

    try {
      await reorderModuleItems(
        mod.id,
        reordered.map((i) => ({
          type: i.kind === "lesson" ? ("LESSON" as const) : i.kind === "assignment" ? ("ASSIGNMENT" as const) : ("QUIZ" as const),
          id: i.id,
        })),
      );
      showToast(t("courseDetail.toastOrderSaved"));
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errOrderSave"));
      await Promise.all([reloadData(), refreshAssignments(), refreshQuizzes()]);
    }
  };

  const moveMenuItems = (m: ModuleDto, idx: number) => {
    const count = moduleItems(m).length;
    return [
      { label: t("courseDetail.moveUp"), icon: ArrowUp, onClick: () => void reorderWithin(m, idx, idx - 1), hidden: idx === 0 || isSearching },
      { label: t("courseDetail.moveDown"), icon: ArrowDown, onClick: () => void reorderWithin(m, idx, idx + 1), hidden: idx >= count - 1 || isSearching },
    ];
  };

  const moveModule = async (index: number, delta: number) => {
    if (!course?.modules) return;
    const target = index + delta;
    const updated = [...course.modules];
    if (target < 0 || target >= updated.length || updated[target].isDefault || updated[index].isDefault) return;
    const [moved] = updated.splice(index, 1);
    updated.splice(target, 0, moved);
    setCourse({ ...course, modules: updated });
    try {
      await reorderModules(courseId, updated.map((m) => m.id));
      showToast(t("courseDetail.toastTopicOrderSaved"));
    } catch {
      showToast(t("courseDetail.errTopicOrder"));
      await reloadData();
    }
  };

  const handleLeaveCourse = async () => {
    const ok = await confirm({
      tone: "danger",
      icon: LogOut,
      title: t("courseDetail.leaveTitle"),
      message: (
        <>
          {t("courseDetail.leaveBodyPrefix")}{" "}
          <strong className="text-slate-800">{course?.name}</strong>{" "}
          {t("courseDetail.leaveBodySuffix")}
        </>
      ),
      confirmText: t("courseDetail.leaveConfirm"),
    });
    if (!ok) return;
    try {
      await leaveCourse(courseId);
      router.push(backHref);
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errLeave"));
    }
  };

  const handleRegenerateCode = async () => {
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
      showToast(t("courseDetail.toastNewCode", { code: updated.courseCode }));
    } catch (err) {
      showToast((err as Error)?.message || t("courseDetail.errRegenCode"));
    }
  };

  const totalLessons = course?.modules?.reduce((acc, m) => acc + (m.lessons?.length || 0), 0) || 0;
  const trackableLessons = course?.modules?.flatMap((m) => m.lessons.filter((l) => l.type !== "LABEL")) ?? [];
  const lessonDoneNow = trackableLessons.filter((l) => l.isCompleted).length;
  const trackableCount = course?.totalItems ?? trackableLessons.length;
  const completedCount = Math.min(
    trackableCount,
    (course?.completedItems ?? 0) - (course?.completedLessons ?? 0) + lessonDoneNow,
  );
  const progressPercent = trackableCount > 0 ? Math.round((completedCount / trackableCount) * 100) : 0;

  const query = searchQuery.toLowerCase().trim();
  const filteredModules = !course?.modules
    ? []
    : !query
      ? course.modules
      : course.modules
          .map((mod) => {
            if (mod.title.toLowerCase().includes(query)) return mod;
            const matchedLessons = mod.lessons?.some((l) => l.title.toLowerCase().includes(query));
            const matchedAssignments = assignments.some(
              (a) => a.moduleId === mod.id && a.title.toLowerCase().includes(query),
            );
            const matchedQuizzes = quizzes.some(
              (q) => q.moduleId === mod.id && q.title.toLowerCase().includes(query),
            );
            return matchedLessons || matchedAssignments || matchedQuizzes ? mod : null;
          })
          .filter((m): m is NonNullable<typeof m> => m !== null);

  const isSearching = searchQuery.trim().length > 0;

  if (loading && !course) {
    return (
      <CourseShell course={null} role={role} backHref={backHref}>
        <CourseSkeleton />
      </CourseShell>
    );
  }

  if (!course && forbidden) {
    return (
      <CourseShell course={null} role={role} backHref={backHref}>
        <div className="mx-auto max-w-3xl p-6">
          <AccessDenied variant="inline" message={loadError || undefined} backHref={backHref} backLabel={t("courseDetail.backToCourseList")} />
        </div>
      </CourseShell>
    );
  }

  if (!course) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#f0f2f5] p-6 text-center">
        <p className="font-semibold text-slate-800">{loadError || t("courseDetail.courseNotFound")}</p>
        <Link href={backHref} className="text-sm font-semibold text-brand hover:underline">
          {t("courseDetail.backToListLink")}
        </Link>
      </div>
    );
  }

  const renderLesson = (m: ModuleDto, lesson: LessonDto, lIdx: number) => {
    const meta = LESSON_TYPE_META[lesson.type] ?? LESSON_TYPE_META.PAGE;
    const Icon = meta.icon;
    const settings = lesson.settings ?? {};
    const hidden = lesson.status !== "PUBLISHED";
    const viewHref = `${coursePath}/lessons/${lesson.id}`;
    const editHref = `/teacher/content/courses/${courseId}/lessons/${lesson.id}/edit`;
    const canDrag = role === "TEACHER" && editMode && !isSearching;
    const file = lesson.type === "FILE" ? lesson.resources?.[0] : undefined;
    const fileInfo = file
      ? [settings.showSize !== false && formatFileSize(file.fileSizeBytes), settings.showType !== false && fileTypeLabel(file.fileName, file.mimeType)]
          .filter(Boolean)
          .join(" · ")
      : "";

    return (
      <div
        key={lesson.id}
        draggable={canDrag}
        onDragStart={(e) => handleItemDragStart(e, m.id, lIdx)}
        onDragOver={handleDragOver}
        onDrop={(e) => handleItemDrop(e, m.id, lIdx)}
        className={`group flex items-start gap-3 rounded-lg px-4 py-3.5 transition hover:bg-slate-50/80 ${hidden ? "bg-slate-50/60" : ""}`}
      >
        {canDrag && (
          <span title={t("courseDetail.dragToReorder")} className="mt-2 cursor-grab text-slate-300 hover:text-slate-600">
            <GripVertical className="h-4 w-4" />
          </span>
        )}

        {lesson.type === "LABEL" ? (
          <div className={`min-w-0 flex-1 ${hidden ? "opacity-60" : ""}`}>
            <RichContent html={lesson.content} />
          </div>
        ) : (
          <>
            <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${meta.iconClass} ${hidden ? "opacity-60" : ""}`}>
              <Icon className="h-5 w-5" />
            </div>
            <div className={`min-w-0 flex-1 ${hidden ? "opacity-70" : ""}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">{meta.label}</p>
              <Link
                href={viewHref}
                className="text-[15px] font-semibold leading-snug text-brand hover:underline"
              >
                {lesson.title}
              </Link>
              {fileInfo && <span className="ml-2 text-[12px] text-slate-600">{fileInfo}</span>}
              {lesson.type === "URL" && lesson.externalUrl && (
                <a
                  href={lesson.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-0.5 flex w-fit max-w-full items-center gap-1 truncate text-[12px] text-sky-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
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
                      <FileText className="h-4 w-4 shrink-0 text-sky-600" />
                      <button
                        onClick={() => setPreviewResource(r)}
                        className="min-w-0 flex-1 truncate text-left text-brand hover:underline"
                      >
                        {r.fileName}
                      </button>
                      <span className="text-[11.5px] text-slate-600">{formatFileSize(r.fileSizeBytes)}</span>
                      <button
                        onClick={() => triggerResourceDownload(r.id, r.fileName).catch(() => showToast(t("courseDetail.errDownloadFile")))}
                        aria-label={t("courseDetail.downloadFileAria", { name: r.fileName })}
                        className="grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Download className="h-3.5 w-3.5" />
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
            <span className="inline-flex select-none items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>{t("courseDetail.completed")}</span>
            </span>
          )}
          {role === "STUDENT" && lesson.type !== "LABEL" && !isArchived && (
            <button
              onClick={() => handleToggleStudentProgress(lesson)}
              title={lesson.isCompleted ? t("courseDetail.unmarkDoneTitle") : t("courseDetail.markDone")}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                lesson.isCompleted
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-slate-200 text-slate-500 hover:border-slate-400"
              }`}
            >
              {lesson.isCompleted ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>{t("courseDetail.completed")}</span>
                </>
              ) : (
                <>
                  <Circle className="h-4 w-4 text-slate-300" />
                  <span>{t("courseDetail.markDone")}</span>
                </>
              )}
            </button>
          )}

          {role === "TEACHER" && (
            <>
              {hidden && (
                <span className="inline-flex select-none items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11.5px] font-semibold text-slate-600">
                  <EyeOff className="h-3.5 w-3.5" /> {t("courseDetail.hiddenFromStudents")}
                </span>
              )}

              {editMode && (
                <KebabMenu
                  items={[
                    { label: t("courseDetail.view"), icon: Eye, onClick: () => router.push(viewHref), hidden: lesson.type === "LABEL" },
                    { label: t("courseDetail.edit"), icon: Pencil, onClick: () => router.push(editHref) },
                    {
                      label: hidden ? t("courseDetail.showToStudents") : t("courseDetail.hideFromStudentsMenu"),
                      icon: hidden ? Eye : EyeOff,
                      onClick: () => handleTogglePublish(lesson),
                    },
                    ...moveMenuItems(m, lIdx),
                    { label: t("courseDetail.deleteConfirm"), icon: Trash2, danger: true, onClick: () => handleDeleteLesson(lesson) },
                  ]}
                />
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderAssignment = (m: ModuleDto, assignment: AssignmentDto, idx: number) => {
    const hidden = assignment.status === "DRAFT";
    const canDrag = role === "TEACHER" && editMode && !isSearching;
    const editHref = `/teacher/content/courses/${courseId}/lessons/new?section=${assignment.moduleId}&type=ASSIGNMENT&assignmentId=${assignment.id}`;
    const viewHref = `${coursePath}/assignments/${assignment.id}`;
    const isPastDue = new Date(assignment.dueAt).getTime() < openedAt;
    const studentState = role === "STUDENT" ? submissionStateLabel(assignment.mySubmission, { isPastDue }) : null;
    const stats = assignment.submissionStats;

    return (
      <div
        key={`assignment-${assignment.id}`}
        draggable={canDrag}
        onDragStart={(e) => handleItemDragStart(e, m.id, idx)}
        onDragOver={handleDragOver}
        onDrop={(e) => handleItemDrop(e, m.id, idx)}
        className={`group flex items-start gap-3 rounded-lg px-4 py-3.5 transition hover:bg-slate-50/80 ${hidden ? "bg-slate-50/60" : ""}`}
      >
        {canDrag && (
          <span title={t("courseDetail.dragToReorder")} className="mt-2 cursor-grab text-slate-300 hover:text-slate-600">
            <GripVertical className="h-4 w-4" />
          </span>
        )}
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-pink-50 text-pink-600 ${hidden ? "opacity-60" : ""}`}>
          <ClipboardList className="h-5 w-5" />
        </div>
        <div className={`min-w-0 flex-1 ${hidden ? "opacity-70" : ""}`}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-pink-600">{t("courseDetail.assignmentBadge")}</p>
          <Link href={viewHref} className="text-[15px] font-semibold leading-snug text-brand hover:underline">
            {assignment.title}
            {assignment.hiddenFromCourse && <span className="ml-2 text-xs text-slate-600">{t("courseDetail.hiddenSuffix")}</span>}
          </Link>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
            <span className={isPastDue && assignment.status === "PUBLISHED" ? "text-red-600" : ""}>
              {t("courseDetail.dueAt", { time: formatDateTime(assignment.dueAt) })}
            </span>
            <span>·</span>
            <span>{t("courseDetail.maxScore", { score: formatScore(assignment.maxScore) })}</span>
            {assignment.status === "CLOSED" && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {t("courseDetail.closedBadge")}
              </span>
            )}
            {role === "TEACHER" && stats && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {t("courseDetail.submittedCount", { count: stats.submitted })}
                {stats.late > 0 && <span className="text-amber-700">{t("courseDetail.lateCount", { count: stats.late })}</span>}
              </span>
            )}
          </div>
          {assignment.description && (
            <RichContent
              html={assignment.description}
              className="mt-1.5 !text-[13px] text-slate-600 line-clamp-3"
            />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {studentState && (
            <span
              className={`inline-flex select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${SUBMISSION_BADGE[studentState.tone]}`}
            >
              {studentState.tone === "success" ? <CheckCircle2 className="h-3.5 w-3.5" /> : studentState.tone === "warning" || studentState.tone === "danger" ? <AlertTriangle className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
              {studentState.label}
            </span>
          )}
          {role === "TEACHER" && (
            <>
              {hidden && (
                <span className="inline-flex select-none items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11.5px] font-semibold text-slate-600">
                  <EyeOff className="h-3.5 w-3.5" /> {t("courseDetail.draftBadge")}
                </span>
              )}

              {editMode && (
                <KebabMenu
                  items={[
                    {
                      label: t("courseDetail.viewSubmissions"),
                      icon: Eye,
                      onClick: () => router.push(viewHref),
                    },
                    ...moveMenuItems(m, idx),
                    ...(assignment.status === "CLOSED" ? [visibilityAction("assignment", assignment)] : []),
                    ...(assignment.status !== "CLOSED"
                      ? [
                          {
                            label: t("courseDetail.editAssignment"),
                            icon: Pencil,
                            onClick: () => router.push(editHref),
                          },
                        ]
                      : []),
                    ...(assignment.status === "DRAFT"
                      ? [
                          {
                            label: t("courseDetail.publishAssignment"),
                            icon: Eye,
                            onClick: async () => {
                              try {
                                await publishAssignment(courseId, assignment.id);
                                showToast(t("courseDetail.toastAssignPublished"));
                                void refreshAssignments();
                              } catch (e) {
                                showToast((e as Error)?.message || t("courseDetail.errPublish"));
                              }
                            },
                          },
                        ]
                      : []),
                    ...(assignment.status === "PUBLISHED"
                      ? [
                          {
                            label: t("courseDetail.closeAssignment"),
                            icon: EyeOff,
                            onClick: async () => {
                              const ok = await confirm({
                                tone: "danger",
                                icon: EyeOff,
                                title: t("courseDetail.closeAssignTitle"),
                                message: (
                                  <>
                                    <strong className="text-slate-800">{assignment.title}</strong>{" "}
                                    {t("courseDetail.closeAssignBodyPrefix")}{" "}
                                    <strong className="text-slate-800">{t("courseDetail.closeAssignBodyStrong")}</strong>.
                                  </>
                                ),
                                confirmText: t("courseDetail.closeAssignConfirm"),
                              });
                              if (!ok) return;
                              try {
                                await closeAssignment(courseId, assignment.id);
                                showToast(t("courseDetail.toastAssignClosed"));
                                void refreshAssignments();
                              } catch (e) {
                                showToast((e as Error)?.message || t("courseDetail.errCloseAssign"));
                              }
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  const renderQuiz = (m: ModuleDto, quiz: QuizDto, idx: number) => {
    const hidden = quiz.status === "DRAFT";
    const canDrag = role === "TEACHER" && editMode && !isSearching;
    const editHref = `/teacher/content/courses/${courseId}/lessons/new?section=${quiz.moduleId}&type=QUIZ&quizId=${quiz.id}`;
    const viewHref = `${coursePath}/quizzes/${quiz.id}`;
    const isPastDue = new Date(quiz.dueAt).getTime() < openedAt;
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

    return (
      <div
        key={`quiz-${quiz.id}`}
        draggable={canDrag}
        onDragStart={(e) => handleItemDragStart(e, m.id, idx)}
        onDragOver={handleDragOver}
        onDrop={(e) => handleItemDrop(e, m.id, idx)}
        className={`group flex items-start gap-3 rounded-lg px-4 py-3.5 transition hover:bg-slate-50/80 ${hidden ? "bg-slate-50/60" : ""}`}
      >
        {canDrag && (
          <span title={t("courseDetail.dragToReorder")} className="mt-2 cursor-grab text-slate-300 hover:text-slate-600">
            <GripVertical className="h-4 w-4" />
          </span>
        )}
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-600 ${hidden ? "opacity-60" : ""}`}>
          <CheckSquare className="h-5 w-5" />
        </div>
        <div className={`min-w-0 flex-1 ${hidden ? "opacity-70" : ""}`}>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-600">{t("courseDetail.quizBadge")}</p>
          <Link href={viewHref} className="text-[15px] font-semibold leading-snug text-brand hover:underline">
            {quiz.title}
            {quiz.hiddenFromCourse && <span className="ml-2 text-xs text-slate-600">{t("courseDetail.hiddenSuffix")}</span>}
          </Link>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
            <span className={isPastDue && quiz.status === "PUBLISHED" ? "text-red-600" : ""}>
              {t("courseDetail.quizDueAt", { time: formatDateTime(quiz.dueAt) })}
            </span>
            <span>·</span>
            <span>{t("courseDetail.quizTotalScore", { score: formatScore(quiz.totalMaxScore) })}</span>
            <span>·</span>
            <span>{t("courseDetail.quizQuestionsCount", { count: quiz.questionCount })}</span>
            {quiz.durationMinutes ? (
              <>
                <span>·</span>
                <span>{t("courseDetail.quizDuration", { mins: quiz.durationMinutes })}</span>
              </>
            ) : null}
            {quiz.status === "CLOSED" && (
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">
                {t("courseDetail.closedBadge")}
              </span>
            )}
            {role === "TEACHER" && attempts && (
              <span
                className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600"
                title={t("courseDetail.quizAttemptedTitle", { submitted: attempts.submitted, total: attempts.total })}
              >
                {t("courseDetail.quizAttemptedBadge", { submitted: attempts.submitted, total: attempts.total })}
              </span>
            )}
          </div>
          {quiz.instructions && (
            <RichContent html={quiz.instructions} className="mt-1.5 !text-[13px] text-slate-600 line-clamp-3" />
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {quizState && (
            <span className={`inline-flex select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${SUBMISSION_BADGE[quizState.tone]}`}>
              {quizState.tone === "success" ? <CheckCircle2 className="h-3.5 w-3.5" /> : quizState.tone === "warning" || quizState.tone === "danger" ? <AlertTriangle className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
              {quizState.label}
            </span>
          )}
          {role === "TEACHER" && (
            <>
              {hidden && (
                <span className="inline-flex select-none items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11.5px] font-semibold text-slate-600">
                  <EyeOff className="h-3.5 w-3.5" /> {t("courseDetail.draftBadge")}
                </span>
              )}

              {editMode && (
                <KebabMenu
                  items={[
                    {
                      label: t("courseDetail.viewQuizResults"),
                      icon: Eye,
                      onClick: () => router.push(viewHref),
                    },
                    ...moveMenuItems(m, idx),
                    ...(quiz.status === "CLOSED" ? [visibilityAction("quiz", quiz)] : []),
                    ...(quiz.status !== "CLOSED"
                      ? [
                          {
                            label: t("courseDetail.editQuiz"),
                            icon: Pencil,
                            onClick: () => router.push(editHref),
                          },
                        ]
                      : []),
                    ...(quiz.status === "DRAFT"
                      ? [
                          {
                            label: t("courseDetail.publishQuiz"),
                            icon: Eye,
                            onClick: async () => {
                              try {
                                await publishQuiz(courseId, quiz.id);
                                showToast(t("courseDetail.toastQuizPublished"));
                                void refreshQuizzes();
                              } catch (err) {
                                showToast(formatQuizApiError(err, t("courseDetail.errPublishQuiz")));
                              }
                            },
                          },
                          {
                            label: t("courseDetail.deleteQuiz"),
                            icon: Trash2,
                            danger: true,
                            onClick: async () => {
                              const ok = await confirm({
                                tone: "danger",
                                title: t("courseDetail.deleteQuizTitle"),
                                message: (
                                  <>
                                    {t("courseDetail.deleteQuizBodyPrefix")}{" "}
                                    <strong className="text-slate-800">{quiz.title}</strong>{" "}
                                    {t("courseDetail.deleteQuizBodySuffix")}
                                  </>
                                ),
                                confirmText: t("courseDetail.deleteConfirm"),
                              });
                              if (!ok) return;
                              try {
                                await deleteQuiz(courseId, quiz.id);
                                showToast(t("courseDetail.toastQuizDeleted"));
                                void refreshQuizzes();
                              } catch (err) {
                                showToast(formatQuizApiError(err, t("courseDetail.errDeleteQuiz")));
                              }
                            },
                          },
                        ]
                      : []),
                    ...(quiz.status === "PUBLISHED"
                      ? [
                          {
                            label: t("courseDetail.closeQuiz"),
                            icon: EyeOff,
                            onClick: async () => {
                              const ok = await confirm({
                                tone: "danger",
                                icon: EyeOff,
                                title: t("courseDetail.closeQuizTitle"),
                                message: (
                                  <>
                                    <strong className="text-slate-800">{quiz.title}</strong>{" "}
                                    {t("courseDetail.closeQuizBodyPrefix")}{" "}
                                    <strong className="text-slate-800">{t("courseDetail.closeQuizBodyStrong")}</strong>
                                    {t("courseDetail.closeQuizBodySuffix")}
                                  </>
                                ),
                                confirmText: t("courseDetail.closeQuizConfirm"),
                              });
                              if (!ok) return;
                              try {
                                await closeQuiz(courseId, quiz.id);
                                showToast(t("courseDetail.toastQuizClosed"));
                                void refreshQuizzes();
                              } catch (err) {
                                showToast(formatQuizApiError(err, t("courseDetail.errCloseQuiz")));
                              }
                            },
                          },
                        ]
                      : []),
                    ...(quiz.status === "CLOSED"
                      ? [
                          {
                            label: t("courseDetail.reopenQuiz"),
                            icon: RotateCcw,
                            onClick: async () => {
                              const ok = await confirm({
                                tone: "primary",
                                icon: RotateCcw,
                                title: t("courseDetail.reopenQuizTitle"),
                                message: (
                                  <>
                                    <strong className="text-slate-800">{quiz.title}</strong>{" "}
                                    {t("courseDetail.reopenQuizBodySuffix")}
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
                                showToast(t("courseDetail.toastQuizReopened"));
                                void refreshQuizzes();
                              } catch (err) {
                                showToast(formatQuizApiError(err, t("courseDetail.errReopenQuiz")));
                              }
                            },
                          },
                        ]
                      : []),
                  ]}
                />
              )}
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <CourseShell
      course={course}
      role={role}
      backHref={backHref}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder={t("courseDetail.searchInCoursePlaceholder")}
      activeModuleId={activeNavId || course.modules[0]?.id}
      onModuleClick={scrollToModule}
      onAddTopic={role === "TEACHER" && !isReadOnly && course.status !== "CLOSED" ? handleOpenCreateModule : undefined}
      actionRight={
        <div className="flex items-center gap-2">
          {role === "TEACHER" && !isReadOnly && (
            <button
              type="button"
              role="switch"
              aria-checked={editMode}
              onClick={() => setEditMode((prev) => !prev)}
              aria-label={editMode ? t("courseDetail.turnOffEdit") : t("courseDetail.turnOnEdit")}
              className={`group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-semibold transition-all duration-200 sm:gap-2.5 sm:px-3.5 ${
                editMode
                  ? "border border-blue-300 bg-blue-50/90 text-blue-700 shadow-xs hover:bg-blue-100/90"
                  : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
              }`}
              title={editMode ? t("courseDetail.turnOffEdit") : t("courseDetail.turnOnEdit")}
            >
              <Pencil className={`h-3.5 w-3.5 ${editMode ? "text-blue-600" : "text-slate-500"}`} />
              <span className="hidden select-none sm:inline">
                {editMode ? t("courseDetail.editingOnLabel") : t("courseDetail.editingOffLabel")}
              </span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                  editMode ? "bg-brand" : "bg-slate-300 group-hover:bg-slate-400/80"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                    editMode ? "translate-x-[18px]" : "translate-x-1"
                  }`}
                />
              </span>
            </button>
          )}
          {role === "STUDENT" && (
            <div className="hidden items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 sm:flex">
              <span>{t("courseDetail.progressTopLabel")}</span>
              <span className="font-bold text-blue-800">{progressPercent}%</span>
            </div>
          )}
        </div>
      }
    >
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl bg-slate-900/95 px-4 py-3 text-[13.5px] font-medium text-white shadow-2xl backdrop-blur-md">
          <Sparkles className="h-4 w-4 text-amber-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            primary: course.owner?.fullName || t("courseDetail.courseUpper"),
            secondary:
              role === "TEACHER" && course.courseCode
                ? `${t("courseDetail.courseCodeSecondary", { code: course.courseCode })}${course.joinEnabled === false ? t("courseDetail.courseCodePausedSuffix") : ""}`
                : undefined,
            secondaryMono: true,
          }}
          title={course.name}
          stats={[
            { dot: "sky", label: t("courseDetail.topicsStat", { count: course.modules.length }) },
            { dot: "amber", label: t("courseDetail.itemsStat", { count: totalLessons }) },
            ...(role === "STUDENT"
              ? [{ icon: Check, highlight: true, label: t("courseDetail.completedStat", { done: completedCount, total: trackableCount, percent: progressPercent }) }]
              : []),
          ]}
          brandTag={t("courseDetail.courseBrandTag")}
          status={courseStatusHero[course.status]}
        />
        {isCourseOwner && <TeachingPlanLink courseId={courseId} />}
        {(isCourseOwner && course.status === "ACTIVE") || (role === "STUDENT" && !isArchived) ? (
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {isCourseOwner && course.status === "ACTIVE" && (
              <button
                onClick={handleRegenerateCode}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <KeyRound className="h-4 w-4" /> {t("courseDetail.changeCourseCodeBtn")}
              </button>
            )}
            {role === "STUDENT" && !isArchived && (
              <button
                onClick={handleLeaveCourse}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <LogOut className="h-4 w-4" /> {t("courseDetail.leaveCourseBtn")}
              </button>
            )}
          </div>
        ) : null}
        {course.status === "CLOSED" && (
          <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-slate-700">
            <Archive className="h-5 w-5 shrink-0 text-amber-600" />
            <span>
              <strong className="text-slate-900">{t("courseDetail.closedBannerStrong")}</strong>{" "}
              {role === "TEACHER" ? t("courseDetail.closedBannerTeacher") : t("courseDetail.closedBannerStudent")}
            </span>
          </div>
        )}

        {isAdminViewer && !isArchived && (
          <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13.5px] text-slate-700">
            <Eye className="h-5 w-5 shrink-0 text-blue-600" />
            <span>
              <strong className="text-slate-900">{t("courseDetail.adminViewerStrong")}</strong>{" "}
              {t("courseDetail.adminViewerBody")}
            </span>
          </div>
        )}
        {isArchived && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3">
            <p className="flex items-center gap-2.5 text-[13.5px] text-slate-700">
              <Archive className="h-5 w-5 shrink-0 text-slate-500" />
              <span>
                {role === "TEACHER" ? (
                  <>
                    <strong className="text-slate-900">{t("courseDetail.archivedTeacherStrong")}</strong>{" "}
                    {t("courseDetail.archivedTeacherBody")}
                  </>
                ) : (
                  <>
                    <strong className="text-slate-900">{t("courseDetail.archivedStudentStrong")}</strong>{" "}
                    {t("courseDetail.archivedStudentBody")}
                  </>
                )}
              </span>
            </p>
            {isCourseOwner && (
              <button
                onClick={handleRestoreCourse}
                disabled={restoring}
                className="flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                <RotateCcw className={`h-4 w-4 ${restoring ? "animate-spin" : ""}`} /> {t("courseDetail.restoreCourseBtn")}
              </button>
            )}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between overflow-x-auto rounded-xl border border-slate-200/90 bg-white px-2 shadow-xs [scrollbar-width:none] sm:px-4">
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              onClick={() => setActiveTab("course")}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-[14px] font-bold transition sm:px-4 ${
                activeTab === "course"
                  ? "border-brand text-brand"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {t("courseDetail.tabContent")}
            </button>
            <button
              onClick={() => setActiveTab("members")}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-[14px] font-semibold transition sm:px-4 ${
                activeTab === "members"
                  ? "border-brand text-brand"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {t("courseDetail.tabMembers")}
            </button>
            <button
              onClick={() => setActiveTab("grades")}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-[14px] font-semibold transition sm:px-4 ${
                activeTab === "grades"
                  ? "border-brand text-brand"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {role === "TEACHER" ? t("courseDetail.tabGradebook") : t("courseDetail.tabGrades")}
            </button>
            {isCourseOwner && (
              <button
                onClick={() => setActiveTab("learning-analysis")}
                className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-[14px] font-semibold transition sm:px-4 ${
                  activeTab === "learning-analysis"
                    ? "border-brand text-brand"
                    : "border-transparent text-slate-600 hover:text-slate-900"
                }`}
              >
                {t("courseDetail.tabLearningAnalysis")}
              </button>
            )}
            <button
              onClick={() => setActiveTab("competency")}
              className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-3 text-[14px] font-semibold transition sm:px-4 ${
                activeTab === "competency"
                  ? "border-brand text-brand"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {t("courseDetail.tabCompetency")}
            </button>
          </div>
        </div>
      </div>

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {activeTab === "course" ? (
          <div>
            <CourseAnnouncementsSection
              key={courseId}
              courseId={courseId}
              currentUserId={currentUser?.id == null ? undefined : String(currentUser.id)}
              canManage={isCourseOwner && !isArchived}
              searchQuery={searchQuery}
            />
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {editMode && role === "TEACHER" && (
                  <span className="hidden rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 sm:inline-block">
                    {t("courseDetail.dragHint")}
                  </span>
                )}
              </div>

              <div className="ml-auto flex items-center gap-3">
                {role === "TEACHER" && editMode && course.status !== "CLOSED" && (
                  <button
                    onClick={handleOpenCreateModule}
                    className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3.5 py-1.5 text-[13px] font-bold text-white shadow-xs transition hover:bg-brand-hover"
                  >
                    <Plus className="h-4 w-4" /> {t("courseDetail.addTopicBtn")}
                  </button>
                )}
                <button onClick={toggleAllModules} className="whitespace-nowrap text-[13px] font-medium text-brand hover:underline">
                  {allExpanded ? t("courseDetail.collapseAll") : t("courseDetail.expandAll")}
                </button>
              </div>
            </div>

            {(assignmentsError || quizzesError) && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13.5px] text-rose-800">
                <span>
                  {assignmentsError && t("courseDetail.errAssignmentsBanner", { error: assignmentsError })}
                  {quizzesError && t("courseDetail.errQuizzesBanner", { error: quizzesError })}
                </span>
                <button
                  onClick={() => {
                    if (assignmentsError) void refreshAssignments();
                    if (quizzesError) void refreshQuizzes();
                  }}
                  className="rounded-lg bg-white px-3 py-1.5 text-[13px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                >
                  {t("courseDetail.retry")}
                </button>
              </div>
            )}
            <div className="space-y-4">
              {filteredModules.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                  {isSearching ? (
                    <p>{t("courseDetail.noSearchMatch", { query: searchQuery })}</p>
                  ) : (
                    <p>{t("courseDetail.noTopicsYet")}</p>
                  )}
                </div>
              )}
              {filteredModules.map((m, mIdx) => {
                const expanded = isExpanded(m.id);
                const canDrag = role === "TEACHER" && editMode && !m.isDefault && !isSearching;
                return (
                  <section
                    key={m.id}
                    id={`module-section-${m.id}`}
                    tabIndex={-1}
                    draggable={canDrag}
                    onDragStart={(e) => handleModuleDragStart(e, mIdx)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleModuleDrop(e, mIdx)}
                    className="scroll-mt-20 rounded-xl border border-slate-200/90 bg-white shadow-xs transition hover:shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                      <div className="flex flex-1 items-start gap-3">
                        {canDrag && (
                          <span title={t("courseDetail.dragTopicTitle")} className="mt-1 cursor-grab text-slate-300 hover:text-slate-600">
                            <GripVertical className="h-5 w-5" />
                          </span>
                        )}
                        <button
                          onClick={() => toggleModuleAccordion(m.id)}
                          aria-label={expanded ? t("courseDetail.collapseTopicAria") : t("courseDetail.expandTopicAria")}
                          className="mt-0.5 text-brand hover:text-[#0b4e8a]"
                        >
                          {expanded ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
                        </button>
                        <button
                          onClick={() => toggleModuleAccordion(m.id)}
                          className="flex-1 text-left text-[16px] font-bold leading-snug text-slate-900 transition hover:text-brand"
                        >
                          {m.title}
                          {m.hiddenFromCourse && <span className="ml-2 text-xs text-slate-600">{t("courseDetail.hiddenSuffix")}</span>}
                        </button>
                      </div>

                      {role === "TEACHER" && editMode && (
                        <div className="flex items-center gap-1">
                          {course.status !== "CLOSED" && (
                            <Link
                              href={`/teacher/content/courses/${courseId}/lessons/new?section=${m.id}`}
                              className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
                            >
                              <Plus className="h-4 w-4" />
                              <span className="hidden sm:inline">{t("courseDetail.addActivityOrResource")}</span>
                            </Link>
                          )}
                          {!m.isDefault && (
                            <KebabMenu
                              label={t("courseDetail.topicActionsAria")}
                              items={[
                                { label: t("courseDetail.renameTopic"), icon: Pencil, onClick: () => handleOpenEditModule(m) },
                                visibilityAction("module", m),
                                {
                                  label: t("courseDetail.moveTopicUp"),
                                  icon: ArrowUp,
                                  onClick: () => void moveModule(mIdx, -1),
                                  hidden: isSearching || mIdx === 0 || !!filteredModules[mIdx - 1]?.isDefault,
                                },
                                {
                                  label: t("courseDetail.moveTopicDown"),
                                  icon: ArrowDown,
                                  onClick: () => void moveModule(mIdx, 1),
                                  hidden: isSearching || mIdx >= filteredModules.length - 1,
                                },
                                { label: t("courseDetail.deleteTopicMenu"), icon: Trash2, danger: true, onClick: () => handleDeleteModule(m) },
                              ]}
                            />
                          )}
                        </div>
                      )}
                    </div>

                    {expanded && (
                      <ModuleObjectives
                        courseId={courseId}
                        module={m}
                        canEdit={role === "TEACHER" && editMode && !isReadOnly}
                        onSaved={reloadData}
                        notify={showToast}
                      />
                    )}
                    {expanded && (
                      <div className="divide-y divide-slate-100 px-2 py-1">
                        {moduleItems(m).map((item, idx) =>
                          item.kind === "lesson"
                            ? renderLesson(m, item.lesson, idx)
                            : item.kind === "assignment"
                              ? renderAssignment(m, item.assignment, idx)
                              : renderQuiz(m, item.quiz, idx),
                        )}
                        {moduleItems(m).length === 0 && (
                          <div
                            onDragOver={handleDragOver}
                            onDrop={(e) => handleItemDrop(e, m.id, 0)}
                            className="py-6 text-center text-xs text-slate-600"
                          >
                            {t("courseDetail.emptyTopic")}
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ) : activeTab === "members" ? (
          <div className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">{t("courseDetail.membersHeading")}</h3>
                <p className="mt-1 text-xs text-slate-500">
                  {t("courseDetail.membersDesc")}
                </p>
              </div>
              {members && (
                <div className="text-xs font-semibold text-slate-600">
                  {t("courseDetail.totalMembers", { count: (members.owner ? 1 : 0) + members.students.length })}
                </div>
              )}
            </div>

            <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-bold text-slate-600 uppercase border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">{t("courseDetail.colMember")}</th>
                    <th className="px-4 py-3">{t("courseDetail.colRole")}</th>
                    <th className="px-4 py-3">{t("courseDetail.colJoined")}</th>
                    <th className="px-4 py-3">{t("courseDetail.colStatus")}</th>
                    {isCourseOwner && <th className="px-4 py-3 text-right">{t("courseDetail.colAction")}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {membersLoading ? (
                    <tr>
                      <td colSpan={isCourseOwner ? 5 : 4} className="px-4 py-8 text-center text-sm text-slate-400">
                        <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2 text-brand" />
                        {t("courseDetail.loadingMembers")}
                      </td>
                    </tr>
                  ) : membersError ? (
                    <tr>
                      <td colSpan={isCourseOwner ? 5 : 4} className="px-4 py-6 text-center text-sm">
                        <p className="text-rose-600">{membersError}</p>
                        <button
                          onClick={() => setMembersError("")}
                          className="mt-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-brand hover:bg-blue-50 cursor-pointer"
                        >
                          {t("courseDetail.retry")}
                        </button>
                      </td>
                    </tr>
                  ) : (
                    <>
                      {members?.owner && (
                        <tr className="hover:bg-slate-50/70 transition">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setViewingMember({ ...members.owner!, roleKind: "TEACHER" })}
                              className="flex items-center gap-3 text-left group cursor-pointer"
                            >
                              <div className="h-9 w-9 shrink-0 rounded-full bg-slate-200 overflow-hidden ring-1 ring-slate-200/80">
                                {members.owner.avatarUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={members.owner.avatarUrl} alt={members.owner.fullName} className="h-full w-full object-cover" />
                                ) : (
                                  <div className="h-full w-full grid place-items-center bg-blue-100 text-blue-700 font-bold text-xs">
                                    {members.owner.fullName.slice(0, 2).toUpperCase()}
                                  </div>
                                )}
                              </div>
                              <div>
                                <p className="font-semibold text-slate-900 group-hover:text-blue-600 transition underline-offset-2 group-hover:underline">
                                  {members.owner.fullName}
                                </p>
                                <p className="text-xs text-slate-600">{members.owner.email}</p>
                              </div>
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center rounded-md bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700">
                              {t("courseDetail.roleTeacher")}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {formatDate(course?.createdAt)}
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              {t("courseDetail.statusActive")}
                            </span>
                          </td>
                          {isCourseOwner && (
                            <td className="px-4 py-3 text-right text-xs text-slate-600 italic">
                              {t("courseDetail.ownerNote")}
                            </td>
                          )}
                        </tr>
                      )}

                      {members?.students.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50/70 transition">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => setViewingMember({ ...s, roleKind: "STUDENT" })}
                              className="flex items-center gap-3 text-left group cursor-pointer"
                            >
                              <div className="h-9 w-9 shrink-0 rounded-full bg-slate-200 overflow-hidden ring-1 ring-slate-200/80">
                                {s.avatarUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={s.avatarUrl} alt={s.fullName} className="h-full w-full object-cover" />
                                ) : (
                                  <div className="h-full w-full grid place-items-center bg-slate-100 text-slate-600 font-bold text-xs">
                                    {s.fullName.slice(0, 2).toUpperCase()}
                                  </div>
                                )}
                              </div>
                              <div>
                                <p className="font-semibold text-slate-900 group-hover:text-blue-600 transition underline-offset-2 group-hover:underline">
                                  {s.fullName}
                                </p>
                                {s.email && <p className="text-xs text-slate-600">{s.email}</p>}
                              </div>
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                              {t("courseDetail.roleStudent")}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {formatDate(s.joinedAt)}
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              {t("courseDetail.statusActive")}
                            </span>
                          </td>
                          {isCourseOwner && (
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setRemovingStudent(s)}
                                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                                title={t("courseDetail.removeStudentTitle", { name: s.fullName })}
                              >
                                <UserX className="h-3.5 w-3.5" /> {t("courseDetail.removeBtn")}
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}

                      {isCourseOwner && (members?.removedStudents?.length ?? 0) > 0 && (
                        <>
                          <tr>
                            <td colSpan={5} className="bg-slate-50 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                              {t("courseDetail.removedSection", { count: members!.removedStudents!.length })}
                            </td>
                          </tr>
                          {members!.removedStudents!.map((s) => (
                            <tr key={`removed-${s.id}`} className="bg-slate-50/40">
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-3 opacity-70">
                                  <div className="h-9 w-9 shrink-0 rounded-full bg-slate-200 overflow-hidden ring-1 ring-slate-200/80">
                                    {s.avatarUrl ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img src={s.avatarUrl} alt={s.fullName} className="h-full w-full object-cover" />
                                    ) : (
                                      <div className="h-full w-full grid place-items-center bg-slate-100 text-slate-600 font-bold text-xs">
                                        {s.fullName.slice(0, 2).toUpperCase()}
                                      </div>
                                    )}
                                  </div>
                                  <div>
                                    <p className="font-semibold text-slate-700">{s.fullName}</p>
                                    {s.email && <p className="text-xs text-slate-600">{s.email}</p>}
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                                  {t("courseDetail.roleStudent")}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-500">
                                {t("courseDetail.removedOn", { date: formatDate(s.removedAt) })}
                              </td>
                              <td className="px-4 py-3">
                                <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                                  {t("courseDetail.statusRemoved")}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => void handleRestore(s)}
                                  disabled={restoringId === s.id || course?.status === "ARCHIVED"}
                                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                                  title={
                                    course?.status === "ARCHIVED"
                                      ? t("courseDetail.archivedReadOnlyTitle")
                                      : t("courseDetail.restoreStudentTitle", { name: s.fullName })
                                  }
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  {restoringId === s.id ? t("courseDetail.restoring") : t("courseDetail.restoreBtn")}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </>
                      )}

                      {!members?.owner && (members?.students.length ?? 0) === 0 && (
                        <tr>
                          <td colSpan={isCourseOwner ? 5 : 4} className="px-4 py-8 text-center text-sm text-slate-400">
                            {t("courseDetail.noMembers")}
                          </td>
                        </tr>
                      )}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === "learning-analysis" && isCourseOwner ? (
          <LearningAnalysisTab key={courseId} courseId={courseId} onOpenModule={openModuleFromReport} />
        ) : activeTab === "grades" ? (
          role === "TEACHER" ? (
            <CourseGradebookTab
              courseId={courseId}
              coursePath={coursePath}
              isArchived={course?.status === "ARCHIVED" || isAdminViewer}
              onToast={(msg) => showToast(msg)}
            />
          ) : (
            <StudentGradesView courseId={courseId} coursePath={coursePath} />
          )
        ) : (
          <div className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs">
            <h3 className="text-base font-bold text-slate-900">{t("courseDetail.competencyHeading")}</h3>
            <p className="mt-1 text-xs text-slate-500">
              {t("courseDetail.competencyDesc")}
            </p>
          </div>
        )}
      </main>

      {moduleModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/50 p-4 backdrop-blur-xs">
            <button
              type="button"
              aria-label={t("courseDetail.closeAria")}
              tabIndex={-1}
              onClick={() => setModuleModalOpen(false)}
              className="fixed inset-0 cursor-default"
            />
            <div className="relative my-auto w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <h3 className="text-lg font-bold text-slate-900">
                {editingModule ? t("courseDetail.renameTopicTitle") : t("courseDetail.addNewTopicTitle")}
              </h3>
              <div className="mt-4">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">{t("courseDetail.topicNameLabel")}</label>
                <input
                  type="text"
                  autoFocus
                  value={moduleTitleInput}
                  onChange={(e) => setModuleTitleInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSaveModule()}
                  placeholder={t("courseDetail.topicNamePlaceholder")}
                  className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-3 focus:ring-blue-100"
                />
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <button
                  onClick={() => setModuleModalOpen(false)}
                  className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  {t("courseDetail.cancel")}
                </button>
                <button
                  onClick={handleSaveModule}
                  className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-hover"
                >
                  {t("courseDetail.save")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <DocumentPreview
        isOpen={!!previewResource}
        resourceId={previewResource?.id ?? null}
        initialFileName={previewResource?.fileName}
        initialFileSize={previewResource?.fileSizeBytes}
        initialMimeType={previewResource?.mimeType}
        onClose={() => setPreviewResource(null)}
      />

      {viewingMember &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={() => setViewingMember(null)}
          >
            <div
              className="my-auto w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl animate-in zoom-in-95 duration-150"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="relative h-24 bg-gradient-to-r from-blue-600 via-indigo-600 to-sky-500">
                <button
                  type="button"
                  onClick={() => setViewingMember(null)}
                  className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/20 text-white backdrop-blur hover:bg-black/40 transition cursor-pointer"
                  aria-label={t("courseDetail.closeAria")}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-6 pb-6 pt-0">
                <div className="relative -mt-12 flex items-end justify-between">
                  <div className="h-24 w-24 overflow-hidden rounded-full bg-slate-200 ring-4 ring-white shadow-md">
                    {viewingMember.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={viewingMember.avatarUrl}
                        alt={viewingMember.fullName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full grid place-items-center bg-blue-100 text-blue-700 text-2xl font-bold">
                        {viewingMember.fullName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xl font-bold text-slate-900">
                      {viewingMember.fullName}
                    </h3>
                    <span className="inline-flex items-center rounded-md bg-blue-100/80 px-2 py-0.5 text-xs font-semibold text-blue-700">
                      {viewingMember.roleKind === "TEACHER" ? t("courseDetail.roleTeacher") : t("courseDetail.roleStudent")}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {t("courseDetail.statusActive")}
                    </span>
                  </div>

                  <div className="mt-4 space-y-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-sm text-slate-600">
                    {viewingMember.email && (
                      <div className="flex items-center gap-2.5">
                        <Mail className="h-4 w-4 text-slate-400 shrink-0" />
                        <span className="font-mono text-xs text-slate-700 select-all">
                          {viewingMember.email}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center gap-2.5">
                      <CalendarDays className="h-4 w-4 text-slate-400 shrink-0" />
                      <span className="text-xs text-slate-600">
                        {t("courseDetail.joinedPrefix")}{" "}
                        <span className="font-medium text-slate-800">
                          {formatDate(viewingMember.joinedAt || course?.createdAt)}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setViewingMember(null)}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    {t("courseDetail.close")}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {removingStudent &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-xs animate-in fade-in duration-150"
            onClick={() => {
              if (!removingLoading) setRemovingStudent(null);
            }}
          >
            <div
              className="my-auto w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-150"
              role="alertdialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3.5">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose-100 text-rose-600">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <h3 className="text-base font-bold text-slate-900">
                    {t("courseDetail.confirmRemoveHeading")}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {t("courseDetail.confirmRemovePrefix")}{" "}
                    <strong className="text-slate-900 font-semibold">
                      {removingStudent.fullName}
                    </strong>
                    {removingStudent.email && (
                      <>
                        {" "}
                        (<span className="text-slate-500">{removingStudent.email}</span>)
                      </>
                    )}{" "}
                    {t("courseDetail.confirmRemoveSuffix")}
                  </p>

                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs leading-relaxed text-amber-800">
                    ⚠️ <strong>{t("courseDetail.confirmRemoveNoteStrong")}</strong> {t("courseDetail.confirmRemoveNoteBody")}
                  </div>
                </div>
              </div>

              <div className="mt-6 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={removingLoading}
                  onClick={() => setRemovingStudent(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition disabled:opacity-50 cursor-pointer"
                >
                  {t("courseDetail.cancel")}
                </button>
                <button
                  type="button"
                  disabled={removingLoading}
                  onClick={handleConfirmRemove}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-rose-700 transition disabled:opacity-50 cursor-pointer"
                >
                  {removingLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {t("courseDetail.removing")}
                    </>
                  ) : (
                    <>
                      <UserX className="h-3.5 w-3.5" />
                      {t("courseDetail.confirmRemoveBtn")}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </CourseShell>
  );
}
