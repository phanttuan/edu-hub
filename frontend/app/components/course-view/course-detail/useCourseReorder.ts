"use client";

import { useCallback, useRef } from "react";
import type { CourseContentDto, ModuleDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import { reorderModuleItems, reorderModules, updateLesson } from "@/lib/api/learning-content-api";
import { updateAssignment } from "@/lib/api/assignment-api";
import { formatQuizApiError, updateQuiz } from "@/lib/api/quiz-api";
import { toast } from "@/components/ui/Toast";
import { moveItem } from "@/lib/use-keyboard-reorder";
import { translate } from "@/lib/i18n";
import { moduleItemRef, type ModuleItem } from "./module-items";

type Setter<T> = (updater: T | ((prev: T) => T)) => void;

interface ReorderDeps {
  courseId: string;
  course: CourseContentDto | null;
  setCourse: Setter<CourseContentDto | null>;
  setAssignments: Setter<AssignmentDto[]>;
  setQuizzes: Setter<QuizDto[]>;
  moduleItems: (m: ModuleDto) => ModuleItem[];
  reloadAll: () => Promise<unknown>;
  reloadCourse: () => Promise<unknown>;
  refreshAssignments: () => Promise<unknown>;
  refreshQuizzes: () => Promise<unknown>;
}

/** Chủ đề mặc định luôn đứng đầu, dù kéo thả đặt chủ đề khác lên trên */
function pinDefaultFirst(modules: ModuleDto[]): ModuleDto[] {
  const def = modules.find((m) => m.isDefault);
  return def ? [def, ...modules.filter((m) => m !== def)] : modules;
}

/**
 * Sắp xếp nội dung khóa học (CS-25): chủ đề, và mục trong chủ đề (học liệu / bài tập / đề xen kẽ),
 * chuyển mục sang chủ đề khác. Dùng chung cho kéo thả chuột, sắp xếp bằng bàn phím (NC-C8) và menu Lên / Xuống.
 * Cập nhật lạc quan vào bộ đệm TanStack Query rồi mới gọi API; lỗi → tải lại để khớp máy chủ.
 */
export function useCourseReorder(deps: ReorderDeps) {
  const { courseId, course, setCourse, setAssignments, setQuizzes, moduleItems } = deps;
  const t = translate;
  const draggedModule = useRef<number | null>(null);
  const draggedItem = useRef<{ moduleId: string; index: number } | null>(null);

  const saveModuleOrder = useCallback(
    async (updated: ModuleDto[]) => {
      if (!course) return;
      setCourse({ ...course, modules: updated });
      try {
        await reorderModules(courseId, updated.map((m) => m.id));
        toast.success(t("courseDetail.toastTopicOrderSaved"));
      } catch {
        toast.error(t("courseDetail.errTopicOrder"));
        await deps.reloadCourse();
      }
    },
    [course, courseId, deps, setCourse, t],
  );

  /** Đưa chủ đề từ vị trí `from` tới `to` (chỉ số trong `course.modules`) */
  const moveModuleTo = useCallback(
    async (from: number, to: number) => {
      if (!course?.modules || from === to) return;
      await saveModuleOrder(pinDefaultFirst(moveItem(course.modules, from, to)));
    },
    [course, saveModuleOrder],
  );

  /** Menu Lên / Xuống của chủ đề — không vượt qua chủ đề mặc định */
  const moveModule = useCallback(
    async (index: number, delta: number) => {
      if (!course?.modules) return;
      const target = index + delta;
      const list = course.modules;
      if (target < 0 || target >= list.length || list[target].isDefault || list[index].isDefault) return;
      await saveModuleOrder(moveItem(list, index, target));
    },
    [course, saveModuleOrder],
  );

  const reorderWithin = useCallback(
    async (mod: ModuleDto, from: number, to: number) => {
      if (!course) return;
      const items = moduleItems(mod);
      if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return;
      const reordered = moveItem(items, from, to).map((item, i) => ({ ...item, order: i + 1 }));

      const updatedLessons = reordered
        .filter((i): i is Extract<ModuleItem, { kind: "lesson" }> => i.kind === "lesson")
        .map((i) => ({ ...i.lesson, orderIndex: i.order }));
      const orderOf = (kind: ModuleItem["kind"]) => new Map(reordered.filter((i) => i.kind === kind).map((i) => [i.id, i.order]));
      const assignmentOrder = orderOf("assignment");
      const quizOrder = orderOf("quiz");
      setCourse({ ...course, modules: course.modules.map((m) => (m.id === mod.id ? { ...m, lessons: updatedLessons } : m)) });
      setAssignments((prev) => prev.map((a) => (assignmentOrder.has(a.id) ? { ...a, orderIndex: assignmentOrder.get(a.id)! } : a)));
      setQuizzes((prev) => prev.map((q) => (quizOrder.has(q.id) ? { ...q, orderIndex: quizOrder.get(q.id)! } : q)));

      try {
        await reorderModuleItems(mod.id, reordered.map(moduleItemRef));
        toast.success(t("courseDetail.toastOrderSaved"));
      } catch (err) {
        toast.error((err as Error)?.message || t("courseDetail.errOrderSave"));
        await deps.reloadAll();
      }
    },
    [course, deps, moduleItems, setAssignments, setCourse, setQuizzes, t],
  );

  /** Chuyển một mục sang chủ đề khác (đặt cuối chủ đề đích) */
  const moveItemToModule = useCallback(
    async (sourceMod: ModuleDto, item: ModuleItem, targetModId: string) => {
      if (item.kind === "lesson") {
        try {
          const updated = await updateLesson(item.id, { moduleId: targetModId });
          setCourse((prev) =>
            prev
              ? {
                  ...prev,
                  modules: prev.modules.map((m) =>
                    m.id === sourceMod.id
                      ? { ...m, lessons: m.lessons.filter((l) => l.id !== item.id) }
                      : m.id === targetModId
                        ? { ...m, lessons: [...m.lessons, { ...item.lesson, ...updated }] }
                        : m,
                  ),
                }
              : prev,
          );
          toast.success(t("courseDetail.toastMovedToTopic"));
        } catch (err) {
          toast.error((err as Error)?.message || t("courseDetail.errMoveToTopic"));
          await deps.reloadCourse();
        }
        return;
      }
      if (item.kind === "assignment") {
        if (item.assignment.status !== "DRAFT") {
          toast.warning(t("courseDetail.onlyDraftAssignMove"));
          return;
        }
        try {
          const updated = await updateAssignment(courseId, item.id, { moduleId: targetModId });
          setAssignments((prev) => prev.map((a) => (a.id === item.id ? { ...a, ...updated } : a)));
          toast.success(t("courseDetail.toastMovedAssign"));
        } catch (err) {
          toast.error((err as Error)?.message || t("courseDetail.errMoveAssign"));
          await deps.refreshAssignments();
        }
        return;
      }
      if (item.quiz.status !== "DRAFT") {
        toast.warning(t("courseDetail.onlyDraftQuizMove"));
        return;
      }
      try {
        const updated = await updateQuiz(courseId, item.id, { moduleId: targetModId });
        setQuizzes((prev) => prev.map((q) => (q.id === item.id ? { ...q, ...updated } : q)));
        toast.success(t("courseDetail.toastMovedQuiz"));
      } catch (err) {
        toast.error(formatQuizApiError(err, t("courseDetail.errMoveQuiz")));
        await deps.refreshQuizzes();
      }
    },
    [courseId, deps, setAssignments, setCourse, setQuizzes, t],
  );

  // ---- Kéo thả chuột ----
  const onModuleDragStart = (e: DragEvent, index: number) => {
    e.stopPropagation();
    draggedModule.current = index;
  };

  const onItemDragStart = (e: DragEvent, moduleId: string, index: number) => {
    e.stopPropagation();
    draggedItem.current = { moduleId, index };
  };

  const onItemDrop = async (e: DragEvent, targetModId: string, dropIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    const dragged = draggedItem.current;
    draggedItem.current = null;
    if (!dragged || !course?.modules) return;
    const sourceMod = course.modules.find((m) => m.id === dragged.moduleId);
    const moved = sourceMod ? moduleItems(sourceMod)[dragged.index] : undefined;
    if (!sourceMod || !moved) return;
    if (sourceMod.id !== targetModId) {
      await moveItemToModule(sourceMod, moved, targetModId);
      return;
    }
    if (dragged.index !== dropIndex) await reorderWithin(sourceMod, dragged.index, dropIndex);
  };

  const onModuleDrop = async (e: DragEvent, dropIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    if (!course?.modules) return;
    // Thả một mục lên khung chủ đề → chuyển mục vào đầu chủ đề đó
    if (draggedItem.current) {
      const target = course.modules[dropIndex];
      if (target) await onItemDrop(e, target.id, 0);
      return;
    }
    const from = draggedModule.current;
    draggedModule.current = null;
    if (from === null || from === dropIndex) return;
    await moveModuleTo(from, dropIndex);
  };

  const allowDrop = (e: DragEvent) => e.preventDefault();

  return {
    moveModule,
    moveModuleTo,
    reorderWithin,
    drag: { onModuleDragStart, onModuleDrop, onItemDragStart, onItemDrop, allowDrop },
  };
}

export type CourseReorder = ReturnType<typeof useCourseReorder>;
