import { describe, expect, it } from "vitest";
import type { TeachingPlanInput, TeachingPlanItem, TeachingPlanModule } from "@/lib/types/teaching-plan";
import {
  MAX_ITEMS_PER_MODULE,
  blankPlanModules,
  collectPlanIssues,
  countPlanActivities,
  countPlanItems,
  movePlanEntry,
  planItemHasWork,
  planItemHref,
  proposeInputError,
  totalPlanItems,
} from "./plan-model";

const item = (clientKey: string, kind: TeachingPlanItem["kind"] = "LESSON", extra: Partial<TeachingPlanItem> = {}): TeachingPlanItem => ({
  clientKey,
  kind,
  title: clientKey,
  summary: "",
  status: "DRAFT",
  ...(kind === "LESSON" ? { lessonType: "PAGE" as const, content: "" } : {}),
  ...extra,
});
const mod = (title: string, ...items: TeachingPlanItem[]): TeachingPlanModule => ({ title, items });
const keys = (modules: TeachingPlanModule[] | null) => modules?.map((m) => `${m.title}:${m.items.map((i) => i.clientKey).join(",")}`);

const input: TeachingPlanInput = {
  subjectName: "Lập trình web",
  description: "",
  audience: "",
  syllabus: "x".repeat(40),
  learningObjectives: "Hiểu HTML",
  mainTopics: "HTML, CSS",
  moduleCount: 4,
};

describe("countPlanItems", () => {
  it("đếm theo loại và số hoạt động có lịch", () => {
    const modules = [mod("A", item("a"), item("b", "QUIZ")), mod("B", item("c", "ASSIGNMENT"), item("d", "ASSIGNMENT"))];
    const counts = countPlanItems(modules);
    expect(counts).toEqual({ LESSON: 1, ASSIGNMENT: 2, QUIZ: 1 });
    expect(totalPlanItems(counts)).toBe(4);
    expect(countPlanActivities(modules)).toBe(3);
  });
});

describe("movePlanEntry", () => {
  const modules = [mod("A", item("a1"), item("a2"), item("a3")), mod("B", item("b1"))];

  it("đổi thứ tự chủ đề, không sửa mảng gốc", () => {
    expect(keys(movePlanEntry(modules, 0, undefined, 1))).toEqual(["B:b1", "A:a1,a2,a3"]);
    expect(keys(modules)).toEqual(["A:a1,a2,a3", "B:b1"]);
  });

  it("đổi vị trí mục trong cùng chủ đề", () => {
    expect(keys(movePlanEntry(modules, 0, 0, 0, 2))).toEqual(["A:a2,a3,a1", "B:b1"]);
    expect(keys(movePlanEntry(modules, 0, 2, 0, 0))).toEqual(["A:a3,a1,a2", "B:b1"]);
  });

  it("chuyển mục sang chủ đề khác (cuối danh sách khi không nêu vị trí)", () => {
    expect(keys(movePlanEntry(modules, 0, 1, 1))).toEqual(["A:a1,a3", "B:b1,a2"]);
    expect(keys(movePlanEntry(modules, 0, 1, 1, 0))).toEqual(["A:a1,a3", "B:a2,b1"]);
  });

  it("từ chối khi chủ đề đích đã đủ mục hoặc chỉ số sai", () => {
    const full = mod("F", ...Array.from({ length: MAX_ITEMS_PER_MODULE }, (_, i) => item(`f${i}`)));
    expect(movePlanEntry([modules[0], full], 0, 0, 1)).toBeNull();
    expect(movePlanEntry(modules, 5, undefined, 0)).toBeNull();
    expect(movePlanEntry(modules, 0, 9, 1)).toBeNull();
  });
});

describe("collectPlanIssues", () => {
  it("liệt kê mục thiếu thông tin kèm số chủ đề", () => {
    const issues = collectPlanIssues([mod("A", item("ok")), mod("B", item("x", "LESSON", { title: "  " }))]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: "x", title: "", module: 2 });
    expect(issues[0].issue).toBeTruthy();
  });
});

describe("proposeInputError", () => {
  it("đủ thông tin → hợp lệ", () => {
    expect(proposeInputError(input, true)).toBe("");
  });
  it("thiếu trường bắt buộc hoặc số chủ đề sai", () => {
    expect(proposeInputError({ ...input, mainTopics: " " }, false)).toBe("missing");
    expect(proposeInputError({ ...input, moduleCount: NaN }, false)).toBe("missing");
    expect(proposeInputError({ ...input, moduleCount: 31 }, false)).toBe("missing");
  });
  it("AI cần đề cương đủ dài (không tính khoảng trắng); soạn tay thì không", () => {
    const short = { ...input, syllabus: "a b c ".repeat(10) };
    expect(proposeInputError(short, true)).toBe("syllabusShort");
    expect(proposeInputError(short, false)).toBe("");
  });
});

describe("tiện ích khác", () => {
  it("khung trống có tên theo thứ tự", () => {
    const modules = blankPlanModules(3, (i) => `Chủ đề ${i}`);
    expect(modules.map((m) => m.title)).toEqual(["Chủ đề 1", "Chủ đề 2", "Chủ đề 3"]);
    expect(modules.every((m) => m.items.length === 1)).toBe(true);
  });
  it("nhận biết mục đã có nội dung", () => {
    expect(planItemHasWork(item("a"), 0)).toBe(false);
    expect(planItemHasWork(item("a", "LESSON", { content: "<p> </p>" }), 0)).toBe(false);
    expect(planItemHasWork(item("a", "LESSON", { content: "<p>Bài 1</p>" }), 0)).toBe(true);
    expect(planItemHasWork(item("a", "LESSON", { externalUrl: "https://x" }), 0)).toBe(true);
    expect(planItemHasWork(item("a"), 2)).toBe(true);
  });
  it("đường dẫn nội dung đã tạo", () => {
    expect(planItemHref("/c/1", "LESSON", "5")).toBe("/c/1/lessons/5");
    expect(planItemHref("/c/1", "QUIZ", "5")).toBe("/c/1/quizzes/5");
    expect(planItemHref("/c/1", "ASSIGNMENT", "5")).toBe("/c/1/assignments/5");
  });
});
