import { describe, expect, it } from "vitest";
import { evidenceKey, processingNotice, type LearningReport } from "./learning-report";

const report = (patch: Partial<LearningReport> = {}): LearningReport => ({
  health: "OK",
  fingerprint: "f1",
  processing: false,
  completedAt: null,
  members: [],
  findings: [],
  limitedFindings: [],
  snapshot: { totalStudents: 0, participated: 0, hasEvidence: false, modules: [] },
  interpretation: null,
  ...patch,
});

describe("processingNotice", () => {
  it("chỉ báo khi báo cáo trước đó đang xử lý", () => {
    expect(processingNotice(null, report())).toBe("");
    expect(processingNotice(report(), report({ fingerprint: "f2" }))).toBe("");
  });

  it("dữ liệu lớp đổi trong lúc xử lý", () => {
    expect(processingNotice(report({ processing: true }), report({ fingerprint: "f2" }))).toBe("newData");
  });

  it("xử lý xong mà chưa có diễn giải", () => {
    expect(processingNotice(report({ processing: true }), report())).toBe("incomplete");
  });

  it("vẫn đang xử lý / đã có diễn giải / cùng một đối tượng → không báo", () => {
    const prev = report({ processing: true });
    expect(processingNotice(prev, report({ processing: true }))).toBe("");
    expect(processingNotice(prev, report({ interpretation: { summary: "Ổn", priorities: [] } }))).toBe("");
    expect(processingNotice(prev, prev)).toBe("");
  });
});

describe("evidenceKey", () => {
  it("ghép loại và mã hoạt động", () => {
    expect(evidenceKey({ kind: "quiz", id: "7" })).toBe("quiz-7");
  });
});
