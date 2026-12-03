import { newPlanItem, planItemIssue } from "@/lib/teaching-plan-utils";
import type { TeachingPlanInput, TeachingPlanItem, TeachingPlanModule } from "@/lib/types/teaching-plan";

/** Giới hạn của bản kế hoạch — trùng với kiểm tra ở máy chủ (teaching-plan.validation.ts) */
export const MAX_PLAN_MODULES = 30;
export const MAX_ITEMS_PER_MODULE = 20;
export const MAX_PLAN_ITEMS = 200;
/** Đề cương tối thiểu (không tính khoảng trắng) để AI có đủ dữ kiện */
export const MIN_AI_SYLLABUS_CHARS = 40;

export type PlanItemCounts = Record<TeachingPlanItem["kind"], number>;

export function countPlanItems(modules: readonly TeachingPlanModule[]): PlanItemCounts {
  const counts: PlanItemCounts = { LESSON: 0, ASSIGNMENT: 0, QUIZ: 0 };
  for (const m of modules) for (const i of m.items) counts[i.kind] += 1;
  return counts;
}

export function totalPlanItems(counts: PlanItemCounts): number {
  return counts.LESSON + counts.ASSIGNMENT + counts.QUIZ;
}

/** Số bài tập + đề (mục cần lịch mở / hạn nộp) */
export function countPlanActivities(modules: readonly TeachingPlanModule[]): number {
  return modules.reduce((n, m) => n + m.items.filter((i) => i.kind !== "LESSON").length, 0);
}

/**
 * Di chuyển một chủ đề (`item` undefined) hoặc một mục sang chủ đề / vị trí khác. Không đổi mảng gốc.
 * Trả null khi thao tác không hợp lệ (chỉ số ngoài phạm vi, chủ đề đích đã đủ mục).
 */
export function movePlanEntry(
  modules: readonly TeachingPlanModule[],
  from: number,
  item: number | undefined,
  to: number,
  index?: number,
): TeachingPlanModule[] | null {
  if (from < 0 || from >= modules.length || to < 0 || to >= modules.length) return null;
  const next = modules.map((m) => ({ ...m, items: m.items.slice() }));
  if (item === undefined) {
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
  }
  if (item < 0 || item >= next[from].items.length) return null;
  if (from !== to && next[to].items.length >= MAX_ITEMS_PER_MODULE) return null;
  const [moved] = next[from].items.splice(item, 1);
  const target = next[to].items;
  const at = index === undefined ? target.length : Math.min(Math.max(0, index), target.length);
  target.splice(at, 0, moved);
  return next;
}

export interface PlanItemIssueRef {
  key: string;
  title: string;
  /** Số thứ tự chủ đề (từ 1) */
  module: number;
  issue: string;
}

/** Các mục còn thiếu thông tin trước khi áp dụng (theo thứ tự hiển thị) */
export function collectPlanIssues(modules: readonly TeachingPlanModule[]): PlanItemIssueRef[] {
  return modules.flatMap((m, mi) =>
    m.items.flatMap((item) => {
      const issue = planItemIssue(item);
      return issue ? [{ key: item.clientKey, title: item.title.trim(), module: mi + 1, issue }] : [];
    }),
  );
}

/** Lỗi đầu vào trước khi đề xuất khung: "missing" (thiếu trường bắt buộc / số chủ đề sai), "syllabusShort" (AI cần đề cương dài hơn) */
export function proposeInputError(input: TeachingPlanInput, ai: boolean): "" | "missing" | "syllabusShort" {
  if (
    !input.subjectName.trim() ||
    !input.syllabus.trim() ||
    !input.learningObjectives.trim() ||
    !input.mainTopics.trim() ||
    !Number.isInteger(input.moduleCount) ||
    input.moduleCount < 1 ||
    input.moduleCount > MAX_PLAN_MODULES
  )
    return "missing";
  if (ai && input.syllabus.replace(/\s/gu, "").length < MIN_AI_SYLLABUS_CHARS) return "syllabusShort";
  return "";
}

/** Khung trống `count` chủ đề, mỗi chủ đề một học liệu */
export function blankPlanModules(count: number, title: (index: number) => string): TeachingPlanModule[] {
  return Array.from({ length: count }, (_, i) => ({ title: title(i + 1), items: [newPlanItem()] }));
}

/** Mục đã có công sức soạn (tệp chờ, nội dung, liên kết) — xóa cần hỏi lại */
export function planItemHasWork(item: TeachingPlanItem, stagedFiles: number): boolean {
  return stagedFiles > 0 || !!item.content?.replace(/<[^>]*>/g, "").trim() || !!item.externalUrl?.trim();
}

/** Đường dẫn tới nội dung thật đã tạo từ một mục của kế hoạch đã áp dụng */
export function planItemHref(courseHref: string, kind: TeachingPlanItem["kind"], id: string): string {
  const segment = kind === "LESSON" ? "lessons" : kind === "QUIZ" ? "quizzes" : "assignments";
  return `${courseHref}/${segment}/${id}`;
}
