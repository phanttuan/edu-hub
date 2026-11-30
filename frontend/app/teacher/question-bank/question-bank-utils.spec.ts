import { describe, expect, it } from "vitest";
import {
  aiCountError,
  aiGeneratedMessage,
  bankFiltersFor,
  changeChoicesForType,
  defaultSetIdFor,
  toggleCorrectChoice,
  validateDraftEdit,
  validateQuestionForm,
} from "./question-bank-utils";

const t = (key: string) => key;

describe("bankFiltersFor / defaultSetIdFor", () => {
  it("đổi mục thanh bên thành bộ lọc API", () => {
    expect(bankFiltersFor("all")).toBeUndefined();
    expect(bankFiltersFor("ai-pending")).toBeUndefined();
    expect(bankFiltersFor("hidden")).toEqual({ status: "HIDDEN" });
    expect(bankFiltersFor("unfiled")).toEqual({ unfiled: true });
    expect(bankFiltersFor("42")).toEqual({ setId: "42" });
  });

  it("chỉ gợi ý bộ mặc định khi đang xem một bộ cụ thể", () => {
    expect(defaultSetIdFor("all")).toBeNull();
    expect(defaultSetIdFor("hidden")).toBeNull();
    expect(defaultSetIdFor("7")).toBe("7");
  });
});

describe("validateQuestionForm", () => {
  const base = {
    content: "Câu hỏi?",
    questionType: "SINGLE" as const,
    defaultScore: "1",
    choices: [
      { content: "A", isCorrect: true },
      { content: "B", isCorrect: false },
    ],
  };

  it("hợp lệ → null", () => {
    expect(validateQuestionForm(base, "vi")).toBeNull();
  });

  it("bắt lỗi theo thứ tự", () => {
    expect(validateQuestionForm({ ...base, content: "  " }, "vi")?.key).toBe("questionBank.errEmptyQuestion");
    expect(validateQuestionForm({ ...base, choices: [{ content: "A", isCorrect: true }] }, "vi")?.key).toBe("questionBank.errMinChoices");
    expect(validateQuestionForm({ ...base, choices: [{ content: "A", isCorrect: false }, { content: "B", isCorrect: false }] }, "vi")?.key).toBe(
      "questionBank.errNoCorrect",
    );
    expect(
      validateQuestionForm({ ...base, questionType: "MULTIPLE", choices: [{ content: "A", isCorrect: true }, { content: "B", isCorrect: true }] }, "vi")
        ?.key,
    ).toBe("questionBank.errMultiNeedWrong");
    expect(validateQuestionForm({ ...base, defaultScore: "0" }, "vi")?.key).toBe("questionBank.errMinDefaultScore");
  });

  it("phương án trùng (bỏ khác biệt hoa thường, khoảng trắng) → báo vị trí", () => {
    const result = validateQuestionForm(
      { ...base, choices: [{ content: "Hà  Nội", isCorrect: true }, { content: "B", isCorrect: false }, { content: "hà nội", isCorrect: false }] },
      "vi",
    );
    expect(result).toEqual({ key: "questionBank.errDuplicateChoice", params: { second: 3, first: 1 } });
  });
});

describe("validateDraftEdit", () => {
  it("một đáp án cần đúng một phương án đúng", () => {
    expect(
      validateDraftEdit(
        { content: "Q", questionType: "SINGLE", explanation: "", choices: [{ content: "A", isCorrect: true }, { content: "B", isCorrect: true }] },
        t,
        "vi",
      ),
    ).toBe("questionBank.errSingleExactOne");
  });
});

describe("đáp án đúng", () => {
  const choices = [
    { content: "A", isCorrect: false },
    { content: "B", isCorrect: true },
    { content: "C", isCorrect: true },
  ];

  it("về một đáp án giữ đáp án đúng đầu tiên", () => {
    expect(changeChoicesForType(choices, "SINGLE").map((c) => c.isCorrect)).toEqual([false, true, false]);
    expect(changeChoicesForType(choices, "MULTIPLE")).toBe(choices);
  });

  it("bấm chọn: một đáp án thay thế, nhiều đáp án đảo trạng thái", () => {
    expect(toggleCorrectChoice(choices, 0, "SINGLE").map((c) => c.isCorrect)).toEqual([true, false, false]);
    expect(toggleCorrectChoice(choices, 2, "MULTIPLE").map((c) => c.isCorrect)).toEqual([false, true, false]);
  });
});

describe("aiGeneratedMessage", () => {
  const drafts = (n: number) => Array.from({ length: n }, () => ({}) as never);

  it("đủ số câu", () => {
    expect(aiGeneratedMessage({ drafts: drafts(5) }, 5)).toMatchObject({ key: "questionBank.aiGeneratedFullToast", complete: true });
  });

  it("thiếu câu theo lý do", () => {
    expect(aiGeneratedMessage({ drafts: drafts(2), partial: true, partialReason: "QUOTA_EXCEEDED" }, 5).key).toBe("questionBank.aiGeneratedQuotaToast");
    expect(aiGeneratedMessage({ drafts: drafts(2), partial: true, partialReason: "RATE_LIMITED" }, 5).key).toBe(
      "questionBank.aiGeneratedRateLimitedToast",
    );
    expect(aiGeneratedMessage({ drafts: drafts(2), partial: true, partialReason: "UNAVAILABLE" }, 5).key).toBe("questionBank.aiGeneratedPartialToast");
    expect(aiGeneratedMessage({ drafts: drafts(2) }, 5)).toMatchObject({
      key: "questionBank.aiGeneratedShortLessonToast",
      params: { created: 2, requested: 5 },
      complete: false,
    });
  });
});

describe("aiCountError", () => {
  it("kiểm tra số câu trong khoảng", () => {
    expect(aiCountError("5", 1, 20)).toBeNull();
    expect(aiCountError("", 1, 20)?.key).toBe("questionBank.aiErrCountRange");
    expect(aiCountError("0", 1, 20)?.key).toBe("questionBank.aiErrCountMin");
    expect(aiCountError("21", 1, 20)?.key).toBe("questionBank.aiErrCountMax");
  });
});
