import { afterEach, describe, expect, it, vi } from "vitest";
import { backupKeyOf, readBackup, sameChoices, writeBackup } from "./attempt-backup";

function stubStorage() {
  const data = new Map<string, string>();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    },
  });
  return data;
}

describe("attempt-backup", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("so sánh lựa chọn không phụ thuộc thứ tự", () => {
    expect(sameChoices(["b", "a"], ["a", "b"])).toBe(true);
    expect(sameChoices(undefined, [])).toBe(true);
    expect(sameChoices(["a"], ["a", "b"])).toBe(false);
  });

  it("lưu, đọc lại và xóa bản sao khi không còn đáp án", () => {
    const data = stubStorage();
    writeBackup("7", { answers: { q1: ["c1"] }, changedAt: 5 });
    expect(readBackup("7")).toEqual({ answers: { q1: ["c1"] }, changedAt: 5 });
    writeBackup("7", { answers: {}, changedAt: null });
    expect(data.has(backupKeyOf("7"))).toBe(false);
  });

  it("dữ liệu hỏng / không có bộ nhớ → null, không ném lỗi", () => {
    const data = stubStorage();
    data.set(backupKeyOf("9"), "{hỏng");
    expect(readBackup("9")).toBeNull();
    vi.unstubAllGlobals();
    expect(readBackup("9")).toBeNull();
  });
});
