import { describe, expect, it } from "vitest";
import { JobFailedError } from "@/lib/jobs/job-state";
import type { JobView } from "@/lib/jobs/jobs-api";
import { describeAiError } from "./ai-errors";
import {
  STORED_JOB_MAX_AGE_MS,
  aiJobStorageKey,
  clearStoredJob,
  readStoredJob,
  storeJob,
  type StorageLike,
} from "./ai-job-storage";

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const job = (status: JobView["status"]): JobView =>
  ({ id: "j1", queue: "ai", type: "x", status, progress: null, result: null, error: null, attempts: 1, createdAt: "", finishedAt: null }) as unknown as JobView;

describe("ai-job-storage", () => {
  it("tạo khóa theo tính năng và đối tượng", () => {
    expect(aiJobStorageKey("teaching-plan", "12")).toBe("eduhub:ai-job:teaching-plan:12");
    expect(aiJobStorageKey("quiz-skill", "1", "9")).toBe("eduhub:ai-job:quiz-skill:1:9");
  });

  it("lưu rồi đọc lại jobId còn hạn", () => {
    const s = memoryStorage();
    storeJob("k", "job-1", s, 1_000);
    expect(readStoredJob("k", s, 1_000 + 60_000)).toBe("job-1");
  });

  it("bỏ việc quá hạn và dữ liệu hỏng", () => {
    const s = memoryStorage();
    storeJob("k", "job-1", s, 0);
    expect(readStoredJob("k", s, STORED_JOB_MAX_AGE_MS + 1)).toBeNull();
    expect(s.data.has("k")).toBe(false);
    s.setItem("bad", "{không phải json");
    expect(readStoredJob("bad", s)).toBeNull();
    expect(s.data.has("bad")).toBe(false);
    s.setItem("empty", JSON.stringify({ jobId: "", startedAt: Date.now() }));
    expect(readStoredJob("empty", s)).toBeNull();
  });

  it("không có bộ nhớ → không lỗi", () => {
    expect(readStoredJob("k", null)).toBeNull();
    expect(() => storeJob("k", "j", null)).not.toThrow();
    expect(() => clearStoredJob("k", "j", null)).not.toThrow();
  });

  it("chỉ xóa khi khóa còn trỏ đúng việc", () => {
    const s = memoryStorage();
    storeJob("k", "new", s);
    clearStoredJob("k", "old", s);
    expect(readStoredJob("k", s)).toBe("new");
    clearStoredJob("k", "new", s);
    expect(readStoredJob("k", s)).toBeNull();
    storeJob("k", "x", s);
    clearStoredJob("k", undefined, s);
    expect(s.data.size).toBe(0);
  });
});

describe("describeAiError", () => {
  it("429 → hết lượt, giữ thông điệp máy chủ và thời gian chờ", () => {
    const err = Object.assign(new Error("Bạn đã dùng hết lượt AI hôm nay"), { status: 429, retryAfterSeconds: 120 });
    expect(describeAiError(err, "dự phòng")).toEqual({
      kind: "quota",
      message: "Bạn đã dùng hết lượt AI hôm nay",
      retryAfterSeconds: 120,
    });
  });

  it("409 → đang có yêu cầu khác", () => {
    const err = Object.assign(new Error("Đang có yêu cầu khác"), { status: 409 });
    expect(describeAiError(err, "x").kind).toBe("conflict");
  });

  it("việc nền thất bại / bị hủy", () => {
    expect(describeAiError(new JobFailedError("AI không phản hồi", job("FAILED")), "x")).toEqual({
      kind: "failed",
      message: "AI không phản hồi",
    });
    expect(describeAiError(new JobFailedError("Đã hủy", job("CANCELLED")), "x").kind).toBe("cancelled");
  });

  it("AbortError → hủy; lỗi không rõ → thông điệp dự phòng", () => {
    expect(describeAiError(new DOMException("stop", "AbortError"), "x").kind).toBe("cancelled");
    expect(describeAiError("lạ", "Không thực hiện được")).toEqual({ kind: "other", message: "Không thực hiện được" });
  });
});
