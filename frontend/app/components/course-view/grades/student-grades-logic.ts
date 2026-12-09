import type { TranslateFn } from "@/lib/i18n";
import type { MyCourseGradeItemDto, MyCourseGradesResponse } from "@/lib/types/gradebook";

/** Logic thuần của trang "Điểm của tôi" trong khóa học (NC-C3) — dùng chung cho bảng điểm và các popup chi tiết */

export type DetailTab = "feedback" | "history";
export type GroupKey = "ASSIGNMENT" | "QUIZ";

/** Màu chữ theo điểm thang 10 */
export function scoreToneClass(scoreOn10?: string | null): string {
  if (!scoreOn10) return "text-slate-500";
  const v = Number(scoreOn10);
  if (v >= 8) return "text-emerald-700";
  if (v >= 5) return "text-slate-800";
  return "text-danger";
}

/** Xếp loại theo điểm tổng kết thang 10 */
export function rankOf(score: string | null | undefined, t: TranslateFn): { label: string; cls: string } | null {
  if (!score) return null;
  const v = Number(score);
  if (v >= 9) return { label: t("studentGradesView.rankExcellent"), cls: "bg-success-soft text-emerald-700 border-success/30" };
  if (v >= 8) return { label: t("studentGradesView.rankVeryGood"), cls: "bg-success-soft text-emerald-700 border-success/30" };
  if (v >= 6.5) return { label: t("studentGradesView.rankGood"), cls: "bg-brand-soft text-brand border-brand/30" };
  if (v >= 5) return { label: t("studentGradesView.rankAverage"), cls: "bg-warning-soft text-amber-800 border-warning/30" };
  return { label: t("studentGradesView.rankFail"), cls: "bg-danger-soft text-danger border-danger/30" };
}

/** HTML nhận xét → một dòng văn bản (xem trước trong bảng) */
export const plainText = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

/** Hai chữ số thập phân: 1.005 → "1.01" (chênh lệch điểm) */
export const fixed2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

/** Trọng số dạng phần trăm, bỏ số 0 thừa: 33.333 → "33.33%", 50 → "50%" */
export const weightPct = (n: number) => `${Number(fixed2(n))}%`;

/** Trạng thái hoạt động: đã đóng / đã hết hạn / đang mở */
export const windowLabel = (item: MyCourseGradeItemDto, now: number, t: TranslateFn) =>
  item.status === "CLOSED"
    ? t("studentGradesView.windowClosed")
    : new Date(item.dueAt).getTime() < now
      ? t("studentGradesView.windowExpired")
      : t("studentGradesView.windowOpen");

/**
 * Trọng số hiệu lực của từng nhóm và từng đầu điểm đã có điểm: chỉ một nhóm có điểm → nhóm đó chiếm 100%;
 * trong nhóm, các đầu điểm đã chấm chia đều trọng số nhóm.
 */
export function computeGradeWeights(data: MyCourseGradesResponse) {
  const { summary, config } = data;
  const wA = Number(config.assignmentWeight);
  const wQ = Number(config.quizWeight);
  const hasA = summary.assignmentAvg !== null;
  const hasQ = summary.quizAvg !== null;
  const effA = hasA && hasQ ? wA : hasA && wA > 0 ? 100 : 0;
  const effQ = hasA && hasQ ? wQ : hasQ && wQ > 0 ? 100 : 0;
  const map = new Map<string, { weight: number }>();
  for (const item of data.items) {
    if (!item.grade) continue;
    const isA = item.category === "ASSIGNMENT";
    const count = isA ? summary.assignmentGradedCount : summary.quizGradedCount;
    const eff = isA ? effA : effQ;
    if (count === 0 || eff === 0) continue;
    map.set(item.id, { weight: eff / count });
  }
  return { effA, effQ, map };
}

/** Đường dẫn tới hoạt động của đầu điểm */
export const activityHrefOf = (coursePath: string, item: MyCourseGradeItemDto) =>
  item.category === "ASSIGNMENT" ? `${coursePath}/assignments/${item.sourceId}` : `${coursePath}/quizzes/${item.sourceId}`;
