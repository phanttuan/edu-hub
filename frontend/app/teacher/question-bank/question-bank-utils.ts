import type { QuestionBankFilters } from "@/lib/api/quiz-api";
import type { GenerateAiQuestionsResult, QuestionTypeKey } from "@/lib/types/quiz";
import type { TranslateFn, TranslationKey } from "@/lib/i18n";

/**
 * Logic thuần của trang ngân hàng câu hỏi (NC-C3) — tách khỏi component để kiểm thử không cần DOM.
 */

/** Mục đang chọn ở thanh bên: tất cả, chưa phân bộ, câu AI chờ duyệt, câu đã ẩn, hoặc id một bộ câu hỏi */
export type FilterKey = "all" | "unfiled" | "ai-pending" | "hidden" | (string & {});

export const BANK_PAGE_SIZE = 30;

const SPECIAL_KEYS = new Set(["all", "unfiled", "ai-pending", "hidden"]);

/** Bộ lọc gửi lên `GET /question-bank` theo mục đang chọn (`undefined` = mọi câu đang dùng) */
export function bankFiltersFor(key: FilterKey): QuestionBankFilters | undefined {
  if (key === "all" || key === "ai-pending") return undefined;
  if (key === "hidden") return { status: "HIDDEN" };
  if (key === "unfiled") return { unfiled: true };
  return { setId: key };
}

/** Bộ câu hỏi mặc định khi tạo câu mới: chỉ khi đang xem một bộ cụ thể */
export function defaultSetIdFor(key: FilterKey): string | null {
  return SPECIAL_KEYS.has(key) ? null : key;
}

export interface ChoiceDraft {
  content: string;
  isCorrect: boolean;
}

/**
 * Kiểm tra biểu mẫu câu hỏi trước khi gửi (máy chủ vẫn kiểm tra lại). Trả khóa i18n + tham số của lỗi đầu tiên,
 * hoặc null khi hợp lệ.
 */
export function validateQuestionForm(
  input: { content: string; questionType: QuestionTypeKey; choices: ChoiceDraft[]; defaultScore: string },
  locale: string,
): { key: TranslationKey; params?: Record<string, number> } | null {
  if (!input.content.trim()) return { key: "questionBank.errEmptyQuestion" };
  if (input.choices.length < 2) return { key: "questionBank.errMinChoices" };
  const choices = input.choices.map((c) => ({ content: c.content.trim(), isCorrect: c.isCorrect }));
  if (choices.some((c) => !c.content)) return { key: "questionBank.errEmptyChoice" };
  const correct = choices.filter((c) => c.isCorrect).length;
  if (correct === 0) return { key: "questionBank.errNoCorrect" };
  if (input.questionType === "SINGLE" && correct !== 1) return { key: "questionBank.errSingleExactOne" };
  if (input.questionType === "MULTIPLE" && correct < 2) return { key: "questionBank.errMultiMinTwo" };
  if (input.questionType === "MULTIPLE" && correct === choices.length) return { key: "questionBank.errMultiNeedWrong" };
  const seen = new Map<string, number>();
  for (const [index, choice] of choices.entries()) {
    const key = choice.content.replace(/\s+/g, " ").toLocaleLowerCase(locale);
    const first = seen.get(key);
    if (first !== undefined) return { key: "questionBank.errDuplicateChoice", params: { second: index + 1, first: first + 1 } };
    seen.set(key, index);
  }
  const score = Number(input.defaultScore);
  if (!Number.isFinite(score) || score < 0.01) return { key: "questionBank.errMinDefaultScore" };
  return null;
}

/** Câu nháp AI đang sửa — kiểm tra nhẹ hơn biểu mẫu đầy đủ (không có điểm mặc định) */
export interface DraftEdit {
  content: string;
  questionType: QuestionTypeKey;
  choices: ChoiceDraft[];
  explanation: string;
}

export function validateDraftEdit(edit: DraftEdit, t: TranslateFn, locale: string): string {
  if (!edit.content.trim()) return t("questionBank.errEmptyQuestion");
  if (edit.choices.length < 2) return t("questionBank.errMinChoices");
  if (edit.choices.some((c) => !c.content.trim())) return t("questionBank.errEmptyChoice");
  const keys = edit.choices.map((c) => c.content.trim().toLocaleLowerCase(locale));
  if (new Set(keys).size !== keys.length) return t("questionBank.errDuplicateChoicesSimple");
  const correct = edit.choices.filter((c) => c.isCorrect).length;
  if (edit.questionType === "SINGLE" && correct !== 1) return t("questionBank.errSingleExactOne");
  if (edit.questionType === "MULTIPLE" && correct < 2) return t("questionBank.errMultiMinTwo");
  return "";
}

/** Đổi loại câu hỏi: về một đáp án thì giữ đáp án đúng đầu tiên (hoặc phương án đầu) */
export function changeChoicesForType(choices: ChoiceDraft[], next: QuestionTypeKey): ChoiceDraft[] {
  if (next !== "SINGLE") return choices;
  const firstCorrect = choices.findIndex((c) => c.isCorrect);
  const keep = firstCorrect >= 0 ? firstCorrect : 0;
  return choices.map((c, i) => ({ ...c, isCorrect: i === keep }));
}

/** Bấm chọn đáp án đúng: một đáp án → chỉ phương án này đúng; nhiều đáp án → đảo trạng thái */
export function toggleCorrectChoice(choices: ChoiceDraft[], index: number, type: QuestionTypeKey): ChoiceDraft[] {
  return choices.map((c, i) =>
    type === "SINGLE" ? { ...c, isCorrect: i === index } : i === index ? { ...c, isCorrect: !c.isCorrect } : c,
  );
}

/** Thông báo sau một lần sinh câu hỏi AI: đủ số câu, hết lượt trong ngày, hết lượt trong phút, AI bận, bài quá ngắn */
export function aiGeneratedMessage(result: Pick<GenerateAiQuestionsResult, "drafts" | "partial" | "partialReason">, requested: number): {
  key: TranslationKey;
  params: { created: number; requested: number };
  complete: boolean;
} {
  const created = result.drafts.length;
  const params = { created, requested };
  if (created >= requested) return { key: "questionBank.aiGeneratedFullToast", params, complete: true };
  if (result.partialReason === "QUOTA_EXCEEDED") return { key: "questionBank.aiGeneratedQuotaToast", params, complete: false };
  if (result.partialReason === "RATE_LIMITED") return { key: "questionBank.aiGeneratedRateLimitedToast", params, complete: false };
  if (result.partial) return { key: "questionBank.aiGeneratedPartialToast", params, complete: false };
  return { key: "questionBank.aiGeneratedShortLessonToast", params, complete: false };
}

/** Số câu xin AI sinh: chuỗi người dùng nhập → khóa lỗi (rỗng = hợp lệ) */
export function aiCountError(text: string, min: number, max: number): { key: TranslationKey; params: Record<string, number> } | null {
  if (!/^\d{1,3}$/.test(text.trim())) return { key: "questionBank.aiErrCountRange", params: { min, max } };
  const n = Number(text);
  if (n < min) return { key: "questionBank.aiErrCountMin", params: { min } };
  if (n > max) return { key: "questionBank.aiErrCountMax", params: { max } };
  return null;
}
