import { describe, expect, it } from "vitest";
import type { GradebookItemDto, GradebookStudentRowDto } from "@/lib/types/gradebook";
import {
  clampCell,
  filterGradebookRows,
  gridKeyAction,
  groupWeight,
  nextCell,
  parseScoreInput,
  scoreChanged,
  visibleGradeColumns,
} from "./gradebook-logic";

describe("nextCell", () => {
  const rows = 3;
  const cols = 2;
  it("đi lên / xuống trong cùng cột, dừng ở mép", () => {
    expect(nextCell({ row: 0, col: 1 }, "down", rows, cols)).toEqual({ row: 1, col: 1 });
    expect(nextCell({ row: 2, col: 1 }, "down", rows, cols)).toBeNull();
    expect(nextCell({ row: 1, col: 0 }, "up", rows, cols)).toEqual({ row: 0, col: 0 });
    expect(nextCell({ row: 0, col: 0 }, "up", rows, cols)).toBeNull();
  });
  it("trái / phải dừng ở mép", () => {
    expect(nextCell({ row: 0, col: 0 }, "right", rows, cols)).toEqual({ row: 0, col: 1 });
    expect(nextCell({ row: 0, col: 1 }, "right", rows, cols)).toBeNull();
    expect(nextCell({ row: 0, col: 0 }, "left", rows, cols)).toBeNull();
  });
  it("Tab xuống đầu dòng sau, Shift+Tab về cuối dòng trước, hết lưới thì null", () => {
    expect(nextCell({ row: 0, col: 1 }, "next", rows, cols)).toEqual({ row: 1, col: 0 });
    expect(nextCell({ row: 2, col: 1 }, "next", rows, cols)).toBeNull();
    expect(nextCell({ row: 1, col: 0 }, "prev", rows, cols)).toEqual({ row: 0, col: 1 });
    expect(nextCell({ row: 0, col: 0 }, "prev", rows, cols)).toBeNull();
  });
  it("Home / End", () => {
    expect(nextCell({ row: 1, col: 1 }, "home", rows, cols)).toEqual({ row: 1, col: 0 });
    expect(nextCell({ row: 1, col: 0 }, "end", rows, cols)).toEqual({ row: 1, col: 1 });
    expect(nextCell({ row: 1, col: 0 }, "home", rows, cols)).toBeNull();
  });
  it("lưới rỗng → null", () => {
    expect(nextCell({ row: 0, col: 0 }, "down", 0, 2)).toBeNull();
  });
});

describe("clampCell", () => {
  it("kéo vị trí về trong lưới khi số dòng giảm", () => {
    expect(clampCell({ row: 9, col: 3 }, 4, 2)).toEqual({ row: 3, col: 1 });
    expect(clampCell({ row: 1, col: 1 }, 0, 2)).toBeNull();
    expect(clampCell(null, 3, 3)).toBeNull();
  });
});

describe("gridKeyAction", () => {
  it("đang sửa: Enter/↓ xuống, Shift+Enter/↑ lên, Tab sang cột, Esc hủy", () => {
    expect(gridKeyAction({ key: "Enter" }, true)).toEqual({ type: "move", move: "down", commit: true });
    expect(gridKeyAction({ key: "ArrowDown" }, true)).toEqual({ type: "move", move: "down", commit: true });
    expect(gridKeyAction({ key: "Enter", shiftKey: true }, true)).toEqual({ type: "move", move: "up", commit: true });
    expect(gridKeyAction({ key: "ArrowUp" }, true)).toEqual({ type: "move", move: "up", commit: true });
    expect(gridKeyAction({ key: "Tab" }, true)).toEqual({ type: "move", move: "next", commit: true });
    expect(gridKeyAction({ key: "Tab", shiftKey: true }, true)).toEqual({ type: "move", move: "prev", commit: true });
    expect(gridKeyAction({ key: "Escape" }, true)).toEqual({ type: "cancel" });
    // Mũi tên trái/phải để di chuyển con trỏ trong ô nhập
    expect(gridKeyAction({ key: "ArrowLeft" }, true)).toEqual({ type: "none" });
    expect(gridKeyAction({ key: "5" }, true)).toEqual({ type: "none" });
  });
  it("đang chọn: mũi tên di chuyển không lưu, Enter/F2 sửa, gõ số sửa với ký tự đó", () => {
    expect(gridKeyAction({ key: "ArrowRight" }, false)).toEqual({ type: "move", move: "right", commit: false });
    expect(gridKeyAction({ key: "End" }, false)).toEqual({ type: "move", move: "end", commit: false });
    expect(gridKeyAction({ key: "Enter" }, false)).toEqual({ type: "edit", initial: null });
    expect(gridKeyAction({ key: "F2" }, false)).toEqual({ type: "edit", initial: null });
    expect(gridKeyAction({ key: "7" }, false)).toEqual({ type: "edit", initial: "7" });
    expect(gridKeyAction({ key: "," }, false)).toEqual({ type: "edit", initial: "." });
    expect(gridKeyAction({ key: "a" }, false)).toEqual({ type: "none" });
    // Tab khi không sửa: để trình duyệt rời khỏi lưới
    expect(gridKeyAction({ key: "Tab" }, false)).toEqual({ type: "none" });
  });
  it("Alt+Enter mở chi tiết ở cả hai chế độ; phím tắt có Ctrl bị bỏ qua", () => {
    expect(gridKeyAction({ key: "Enter", altKey: true }, false)).toEqual({ type: "details" });
    expect(gridKeyAction({ key: "Enter", altKey: true }, true)).toEqual({ type: "details" });
    expect(gridKeyAction({ key: "c", ctrlKey: true }, false)).toEqual({ type: "none" });
    expect(gridKeyAction({ key: "ArrowDown", ctrlKey: true }, false)).toEqual({ type: "none" });
  });
});

describe("parseScoreInput", () => {
  it("nhận dấu phẩy và làm tròn 2 chữ số", () => {
    expect(parseScoreInput("8,5", 10)).toEqual({ ok: true, value: 8.5 });
    expect(parseScoreInput(" 7.256 ", 10)).toEqual({ ok: true, value: 7.26 });
    expect(parseScoreInput(".5", 10)).toEqual({ ok: true, value: 0.5 });
    expect(parseScoreInput("10", 10)).toEqual({ ok: true, value: 10 });
    expect(parseScoreInput("0", 10)).toEqual({ ok: true, value: 0 });
  });
  it("rỗng / sai định dạng / ngoài thang", () => {
    expect(parseScoreInput("  ", 10)).toEqual({ ok: false, reason: "empty" });
    expect(parseScoreInput("abc", 10)).toEqual({ ok: false, reason: "invalid" });
    expect(parseScoreInput("1e1", 10)).toEqual({ ok: false, reason: "invalid" });
    expect(parseScoreInput("-1", 10)).toEqual({ ok: false, reason: "invalid" });
    expect(parseScoreInput("10.5", 10)).toEqual({ ok: false, reason: "range" });
  });
});

describe("scoreChanged", () => {
  it("so theo giá trị số", () => {
    expect(scoreChanged("8.50", 8.5)).toBe(false);
    expect(scoreChanged("8.50", 8.25)).toBe(true);
    expect(scoreChanged(null, 0)).toBe(true);
  });
});

const row = (id: string, fullName: string, email: string, pending: string[] = []): GradebookStudentRowDto => ({
  student: { id, fullName, email, avatarUrl: null, joinedAt: "2026-01-01" },
  grades: {},
  assignmentAvg: null,
  assignmentGradedCount: 0,
  quizAvg: null,
  quizGradedCount: 0,
  finalScore: null,
  weightNormalized: false,
  provisional: { assignmentAvg: null, quizAvg: null, finalScore: null },
  missingItemIds: [],
  pendingItemIds: pending,
});

describe("filterGradebookRows", () => {
  const rows = [row("1", "Trần Bình", "binh@x.vn", ["a"]), row("2", "An Nguyễn", "an@x.vn"), row("3", "Cường Lê", "cuong@x.vn")];
  it("tìm theo tên / email và sắp xếp theo họ tên", () => {
    expect(filterGradebookRows(rows, { search: "", pendingOnly: false, sortAsc: true, locale: "vi" }).map((r) => r.student.id)).toEqual([
      "2",
      "3",
      "1",
    ]);
    expect(filterGradebookRows(rows, { search: "CUONG@", pendingOnly: false, sortAsc: true, locale: "vi" }).map((r) => r.student.id)).toEqual([
      "3",
    ]);
    expect(filterGradebookRows(rows, { search: "", pendingOnly: false, sortAsc: false, locale: "vi" })[0].student.id).toBe("1");
  });
  it("chỉ học viên có bài chờ chấm; không đổi mảng gốc", () => {
    expect(filterGradebookRows(rows, { search: "", pendingOnly: true, sortAsc: true, locale: "vi" }).map((r) => r.student.id)).toEqual(["1"]);
    expect(rows[0].student.id).toBe("1");
  });
});

const item = (id: string, category: "ASSIGNMENT" | "QUIZ"): GradebookItemDto => ({
  id,
  category,
  sourceId: id,
  title: id,
  maxScore: "10",
  status: "PUBLISHED",
  dueAt: "2026-01-01",
});

describe("visibleGradeColumns / groupWeight", () => {
  const items = [item("q1", "QUIZ"), item("a1", "ASSIGNMENT"), item("a2", "ASSIGNMENT")];
  it("cột điều hướng: bài tập trước, đề sau, theo bộ lọc", () => {
    expect(visibleGradeColumns(items, "ALL").navigable.map((i) => i.id)).toEqual(["a1", "a2", "q1"]);
    expect(visibleGradeColumns(items, "QUIZ").navigable.map((i) => i.id)).toEqual(["q1"]);
    expect(visibleGradeColumns(items, "ALL").hasBoth).toBe(true);
  });
  it("chỉ một nhóm → trọng số 100%", () => {
    const config = { assignmentWeight: "40", quizWeight: "60", missingAsZero: false, aggregation: "MEAN_OF_PERCENT" as const, isDefault: false, updatedAt: null };
    expect(groupWeight(config, "ASSIGNMENT", true)).toBe(40);
    expect(groupWeight(config, "ASSIGNMENT", false)).toBe(100);
    expect(groupWeight({ ...config, quizWeight: "0" }, "QUIZ", false)).toBe(0);
  });
});
