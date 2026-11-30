import type { LessonDto, ModuleDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import type { SubmissionStateTone } from "@/lib/assignment-utils";
import type { ModuleItemRef } from "@/lib/api/learning-content-api";

/** Một mục trong chủ đề: học liệu, bài tập hoặc đề kiểm tra — sắp xen kẽ theo `orderIndex` (CS-25) */
export type ModuleItem =
  | { kind: "lesson"; id: string; order: number; lesson: LessonDto }
  | { kind: "assignment"; id: string; order: number; assignment: AssignmentDto }
  | { kind: "quiz"; id: string; order: number; quiz: QuizDto };

export type ModuleItemKind = ModuleItem["kind"];

/** Cùng `orderIndex` (dữ liệu cũ) → học liệu trước, rồi bài tập, rồi đề */
const ITEM_KIND_RANK: Record<ModuleItemKind, number> = { lesson: 0, assignment: 1, quiz: 2 };

export function buildModuleItems(m: ModuleDto, assignments: AssignmentDto[], quizzes: QuizDto[]): ModuleItem[] {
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
}

/** Tên hiển thị của mục (dùng cho thông báo kéo thả bằng bàn phím) */
export function moduleItemTitle(item: ModuleItem): string {
  return item.kind === "lesson" ? item.lesson.title : item.kind === "assignment" ? item.assignment.title : item.quiz.title;
}

export function moduleItemRef(item: ModuleItem): ModuleItemRef {
  return {
    type: item.kind === "lesson" ? "LESSON" : item.kind === "assignment" ? "ASSIGNMENT" : "QUIZ",
    id: item.id,
  };
}

/** Lọc chủ đề theo từ khóa: khớp tên chủ đề hoặc tên một mục bên trong */
export function filterModules(
  modules: ModuleDto[],
  query: string,
  assignments: AssignmentDto[],
  quizzes: QuizDto[],
): ModuleDto[] {
  const q = query.toLowerCase().trim();
  if (!q) return modules;
  return modules.filter(
    (mod) =>
      mod.title.toLowerCase().includes(q) ||
      mod.lessons?.some((l) => l.title.toLowerCase().includes(q)) ||
      assignments.some((a) => a.moduleId === mod.id && a.title.toLowerCase().includes(q)) ||
      quizzes.some((qz) => qz.moduleId === mod.id && qz.title.toLowerCase().includes(q)),
  );
}

/** Màu nhãn trạng thái nộp bài / làm đề của học viên */
export const SUBMISSION_BADGE: Record<SubmissionStateTone, string> = {
  neutral: "border-slate-200 bg-slate-100 text-slate-600",
  success: "border-emerald-200 bg-success-soft text-emerald-700",
  warning: "border-amber-200 bg-warning-soft text-amber-800",
  danger: "border-red-200 bg-danger-soft text-red-700",
  info: "border-sky-200 bg-sky-50 text-sky-700",
};
