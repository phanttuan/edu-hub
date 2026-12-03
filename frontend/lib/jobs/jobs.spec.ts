import { afterEach, describe, expect, it, vi } from "vitest";

// Không mở Socket.IO / gọi mạng thật trong kiểm thử: run-job nhận phụ thuộc giả qua `deps`
vi.mock("../notifications/notification-store", () => ({
  onRealtimeEvent: vi.fn(() => () => {}),
  isRealtimeConnected: vi.fn(() => false),
}));

import {
  JOB_EVENT_FRESH_MS,
  JOB_POLL_INTERVAL_MS,
  JobFailedError,
  clampProgress,
  isTerminalStatus,
  jobPollInterval,
  mergeJobUpdate,
} from "./job-state";
import { extractJobId, type JobView } from "./jobs-api";
import { runJob, waitForJob, type JobWaitDeps } from "./run-job";

/** Lỗi bắt được trong kiểm thử, kèm các trường hay kiểm tra */
type CaughtError = Error & { status: number; retryAfterSeconds?: number; interrupted?: boolean; cancelled?: boolean };
const asErr = (e: unknown) => e as CaughtError;
/** Chờ một promise PHẢI thất bại, trả về lỗi */
const failure = (p: Promise<unknown>) =>
  p.then(() => {
    throw new Error("Lẽ ra phải lỗi");
  }, asErr);


function job(patch: Partial<JobView> = {}): JobView {
  return {
    id: "42",
    queue: "ai",
    type: "ai.teaching-plan",
    status: "RUNNING",
    progress: 10,
    result: null,
    error: null,
    attempts: 1,
    createdAt: "2026-11-30T00:00:00.000Z",
    finishedAt: null,
    ...patch,
  };
}

/** Phụ thuộc giả: `emit` phát sự kiện socket, `fetchJob` trả lần lượt các trạng thái */
function fakeDeps(states: JobView[] = [], connected = false) {
  const listeners = new Set<(j: JobView) => void>();
  const fetchJob = vi.fn(async () => states.shift() ?? job());
  const deps: JobWaitDeps = {
    fetchJob,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isConnected: () => connected,
    cancelJob: vi.fn(async () => {}),
  };
  return { deps, fetchJob, emit: (j: JobView) => listeners.forEach((l) => l(j)), listeners };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("job-state", () => {
  it("nhận diện trạng thái kết thúc", () => {
    expect(isTerminalStatus("SUCCEEDED")).toBe(true);
    expect(isTerminalStatus("FAILED")).toBe(true);
    expect(isTerminalStatus("CANCELLED")).toBe(true);
    expect(isTerminalStatus("RUNNING")).toBe(false);
    expect(isTerminalStatus(null)).toBe(false);
  });

  it("gộp cập nhật lệch thứ tự: không lùi trạng thái kết thúc, không lùi tiến độ", () => {
    const done = job({ status: "SUCCEEDED", progress: 100 });
    expect(mergeJobUpdate(done, job({ status: "RUNNING", progress: 50 }))).toBe(done);
    expect(mergeJobUpdate(job({ progress: 60 }), job({ progress: 40 })).progress).toBe(60);
    expect(mergeJobUpdate(job({ progress: null }), job({ progress: null })).progress).toBeNull();
    expect(mergeJobUpdate(undefined, job()).id).toBe("42");
    const other = job({ id: "7" });
    expect(mergeJobUpdate(job(), other).id).toBe("42");
    expect(mergeJobUpdate(job({ status: "PENDING" }), job({ status: "RUNNING", progress: 0 })).status).toBe("RUNNING");
  });

  it("khoảng thăm dò: dừng khi xong, thưa khi socket vừa có sự kiện, 4 giây khi im lặng", () => {
    const now = 100_000;
    expect(jobPollInterval("SUCCEEDED", { connected: true, lastEventAt: now, now })).toBe(false);
    expect(jobPollInterval("RUNNING", { connected: true, lastEventAt: now - 1000, now })).toBe(JOB_EVENT_FRESH_MS);
    expect(jobPollInterval("RUNNING", { connected: true, lastEventAt: null, now })).toBe(JOB_POLL_INTERVAL_MS);
    expect(jobPollInterval("RUNNING", { connected: false, lastEventAt: now, now })).toBe(JOB_POLL_INTERVAL_MS);
    expect(jobPollInterval(undefined, { connected: true, lastEventAt: now - JOB_EVENT_FRESH_MS, now })).toBe(JOB_POLL_INTERVAL_MS);
  });

  it("kẹp tiến độ 0..100", () => {
    expect(clampProgress(120)).toBe(100);
    expect(clampProgress(-3)).toBe(0);
    expect(clampProgress(33.6)).toBe(34);
    expect(clampProgress(null)).toBeNull();
    expect(clampProgress(Number.NaN)).toBeNull();
  });

  it("lấy jobId từ phản hồi 202 (có / không có lớp vỏ)", () => {
    expect(extractJobId({ message: "ok", data: { jobId: "9" } })).toBe("9");
    expect(extractJobId({ jobId: 12 })).toBe("12");
    expect(extractJobId({ data: { plan: {} } })).toBeNull();
    expect(extractJobId(null)).toBeNull();
  });
});

describe("waitForJob", () => {
  it("việc đã xong trước khi kịp nghe socket → lấy kết quả ngay từ lần hỏi đầu", async () => {
    const { deps } = fakeDeps([job({ status: "SUCCEEDED", progress: 100, result: { ok: 1 } })]);
    await expect(waitForJob("42", { deps })).resolves.toEqual({ ok: 1 });
  });

  it("nhận kết quả qua sự kiện job:update và báo tiến độ", async () => {
    const { deps, emit } = fakeDeps([job({ status: "PENDING", progress: 0 })], true);
    const updates: (number | null)[] = [];
    const promise = waitForJob("42", { deps, onUpdate: (j) => updates.push(j.progress), pollIntervalMs: 60_000 });
    await Promise.resolve();
    await Promise.resolve();
    emit(job({ id: "khác", status: "SUCCEEDED" }));
    emit(job({ progress: 50 }));
    emit(job({ status: "SUCCEEDED", progress: 100, result: "xong" }));
    await expect(promise).resolves.toBe("xong");
    expect(updates).toContain(50);
    expect(updates.at(-1)).toBe(100);
  });

  it("thất bại → JobFailedError mang thông báo của máy chủ; bị hủy → cancelled", async () => {
    const failed = fakeDeps([job({ status: "FAILED", error: "AI đang quá tải, thử lại sau" })]);
    const err = await failure(waitForJob("42", { deps: failed.deps }));
    expect(err).toBeInstanceOf(JobFailedError);
    expect(err.message).toBe("AI đang quá tải, thử lại sau");
    expect(err.cancelled).toBe(false);

    const cancelled = fakeDeps([job({ status: "CANCELLED" })]);
    const err2 = await failure(waitForJob("42", { deps: cancelled.deps }));
    expect(err2.cancelled).toBe(true);
  });

  it("thăm dò dự phòng mỗi khoảng khi socket im lặng, dừng khi xong", async () => {
    vi.useFakeTimers();
    const { deps, fetchJob } = fakeDeps([job({ progress: 10 }), job({ progress: 40 }), job({ status: "SUCCEEDED", result: 3 })]);
    const promise = waitForJob("42", { deps, pollIntervalMs: 4000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchJob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(fetchJob).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(promise).resolves.toBe(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchJob).toHaveBeenCalledTimes(3);
  });

  it("lỗi mạng khi thăm dò → thử lại lượt sau; 404 → dừng và báo lỗi", async () => {
    vi.useFakeTimers();
    const net = fakeDeps();
    net.fetchJob.mockRejectedValueOnce(Object.assign(new Error("mạng"), { status: 0 })).mockResolvedValueOnce(job({ status: "SUCCEEDED", result: 1 }));
    const p1 = waitForJob("42", { deps: net.deps, pollIntervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p1).resolves.toBe(1);

    const missing = fakeDeps();
    missing.fetchJob.mockRejectedValueOnce(Object.assign(new Error("Không tìm thấy"), { status: 404 }));
    await expect(waitForJob("42", { deps: missing.deps })).rejects.toThrow("Không tìm thấy");
  });

  it("hủy chờ bằng AbortSignal; cancelOnAbort thì hủy luôn việc trên máy chủ", async () => {
    const { deps, listeners } = fakeDeps([job()]);
    const controller = new AbortController();
    const promise = waitForJob("42", { deps, signal: controller.signal, cancelOnAbort: true, pollIntervalMs: 60_000 });
    controller.abort();
    const err = await failure(promise);
    expect(err.name).toBe("AbortError");
    expect(deps.cancelJob).toHaveBeenCalledWith("42");
    expect(listeners.size).toBe(0);

    const pre = new AbortController();
    pre.abort();
    await expect(waitForJob("42", { deps, signal: pre.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("runJob", () => {
  it("202 { jobId } → chờ việc xong rồi trả kết quả", async () => {
    const { deps } = fakeDeps([job({ id: "77", status: "SUCCEEDED", result: { plan: 1 } })]);
    const onStart = vi.fn();
    const result = await runJob(async () => ({ message: "Đã nhận", data: { jobId: "77" } }), { deps, onStart });
    expect(onStart).toHaveBeenCalledWith("77");
    expect(result).toEqual({ plan: 1 });
  });

  it("API trả kết quả ngay (không có jobId) → trả nguyên dữ liệu đã bóc vỏ", async () => {
    await expect(runJob(async () => ({ data: { plan: 2 } }))).resolves.toEqual({ plan: 2 });
    await expect(runJob(async () => ({ plan: 3 }), { mapResult: (r) => (r as { plan: number }).plan })).resolves.toBe(3);
  });

  it("lỗi khi khởi chạy được ném thẳng cho nơi gọi", async () => {
    await expect(runJob(async () => Promise.reject(new Error("Hết lượt AI hôm nay")))).rejects.toThrow("Hết lượt AI hôm nay");
  });
});
