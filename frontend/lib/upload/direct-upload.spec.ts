import { describe, expect, it, vi } from "vitest";
import {
  MAX_CHUNK_ATTEMPTS,
  UploadError,
  contentRange,
  directUpload,
  isRetryableStatus,
  planChunks,
  type DirectUploadDeps,
  type SignedUpload,
  type UploadableFile,
  type XhrLike,
} from "./direct-upload";

/** Lỗi bắt được trong kiểm thử, kèm các trường hay kiểm tra */
type CaughtError = Error & { status: number; retryAfterSeconds?: number; interrupted?: boolean; cancelled?: boolean };
const asErr = (e: unknown) => e as CaughtError;
/** Chờ một promise PHẢI thất bại, trả về lỗi */
const failure = (p: Promise<unknown>) =>
  p.then(() => {
    throw new Error("Lẽ ra phải lỗi");
  }, asErr);


/** Tệp giả trong bộ nhớ (node có Blob) */
function fakeFile(size: number, name = "bai-nop.pdf", type = "application/pdf"): UploadableFile {
  const blob = new Blob([new Uint8Array(size)], { type });
  return { name, size, type, slice: (start?: number, end?: number, ct?: string) => blob.slice(start, end, ct) };
}

const SIGNED: SignedUpload = {
  mode: "direct",
  uploadId: "up-1",
  uploadUrl: "https://api.cloudinary.com/v1_1/demo/raw/upload",
  fields: { api_key: "k", timestamp: "1", signature: "s", public_id: "p" },
  chunkSize: 100,
  expiresAt: "2026-12-01T00:00:00Z",
};

type Behavior = { status: number; body?: unknown } | "network" | "hang";

/** XHR giả: mỗi lần `send` lấy hành vi kế tiếp trong hàng; ghi lại header + form đã gửi */
function fakeXhrFactory(behaviors: Behavior[]) {
  const sent: { headers: Record<string, string>; form: FormData; url: string }[] = [];
  const instances: XhrLike[] = [];
  const create = (): XhrLike => {
    const headers: Record<string, string> = {};
    let url = "";
    const xhr: XhrLike = {
      status: 0,
      responseText: "",
      upload: { onprogress: null },
      onload: null,
      onerror: null,
      onabort: null,
      open: (_m, u) => {
        url = u;
      },
      setRequestHeader: (n, v) => {
        headers[n] = v;
      },
      abort: () => queueMicrotask(() => xhr.onabort?.()),
      send: (form) => {
        sent.push({ headers, form, url });
        const b = behaviors.shift() ?? { status: 200, body: {} };
        if (b === "hang") return;
        queueMicrotask(() => {
          if (b === "network") return xhr.onerror?.();
          const blob = form.get("file") as Blob;
          xhr.upload.onprogress?.({ loaded: blob.size, total: blob.size, lengthComputable: true });
          xhr.status = b.status;
          xhr.responseText = b.body === undefined ? "" : JSON.stringify(b.body);
          xhr.onload?.();
        });
      },
    };
    instances.push(xhr);
    return xhr;
  };
  return { create, sent, instances };
}

function deps(behaviors: Behavior[], signed: SignedUpload = SIGNED) {
  const xhr = fakeXhrFactory(behaviors);
  const d: Partial<DirectUploadDeps> = {
    sign: vi.fn(async () => signed),
    createXhr: xhr.create,
    sleep: vi.fn(async () => {}),
    uniqueId: () => "phien-1",
  };
  return { d, xhr };
}

describe("tiện ích chia khối", () => {
  it("planChunks chia theo chunkSize, khối cuối ngắn hơn", () => {
    expect(planChunks(250, 100)).toEqual([
      { start: 0, end: 100 },
      { start: 100, end: 200 },
      { start: 200, end: 250 },
    ]);
    expect(planChunks(0, 100)).toEqual([{ start: 0, end: 0 }]);
    expect(planChunks(100, 100)).toHaveLength(1);
  });

  it("Content-Range tính byte cuối (inclusive)", () => {
    expect(contentRange(0, 100, 250)).toBe("bytes 0-99/250");
    expect(contentRange(200, 250, 250)).toBe("bytes 200-249/250");
  });

  it("lỗi đáng thử lại: mất kết nối, 408, 429, 5xx", () => {
    expect([0, 408, 429, 500, 503].every(isRetryableStatus)).toBe(true);
    expect([400, 401, 403, 404].some(isRetryableStatus)).toBe(false);
  });
});

describe("directUpload", () => {
  it("máy chủ chưa cấu hình Cloudinary → { mode: 'multipart' }, không tải gì", async () => {
    const { d, xhr } = deps([], { mode: "multipart" });
    await expect(directUpload(fakeFile(10), { purpose: "submission-file" }, { deps: d })).resolves.toEqual({ mode: "multipart" });
    expect(xhr.sent).toHaveLength(0);
    expect(d.sign).toHaveBeenCalledWith({ purpose: "submission-file", fileName: "bai-nop.pdf", mimeType: "application/pdf", fileSize: 10 });
  });

  it("tệp nhỏ: một lần gửi, đủ trường ký, không có header chia khối", async () => {
    const { d, xhr } = deps([{ status: 200, body: { public_id: "p", bytes: 50 } }]);
    const progress: number[] = [];
    const res = await directUpload(fakeFile(50), { purpose: "lesson-file" }, { deps: d, onProgress: (p) => progress.push(p.percent) });
    expect(res).toEqual({ mode: "direct", uploadId: "up-1", storage: { public_id: "p", bytes: 50 } });
    expect(xhr.sent).toHaveLength(1);
    expect(xhr.sent[0].url).toBe(SIGNED.uploadUrl);
    expect(xhr.sent[0].headers).toEqual({});
    expect(xhr.sent[0].form.get("signature")).toBe("s");
    expect(progress.at(-1)).toBe(100);
  });

  it("tệp lớn: chia khối với X-Unique-Upload-Id + Content-Range, tiến độ tăng dần", async () => {
    const { d, xhr } = deps([{ status: 200, body: { done: false } }, { status: 200, body: { done: false } }, { status: 200, body: { public_id: "p" } }]);
    const progress: number[] = [];
    await directUpload(fakeFile(250), { purpose: "lesson-file" }, { deps: d, onProgress: (p) => progress.push(p.percent) });
    expect(xhr.sent.map((s) => s.headers["Content-Range"])).toEqual(["bytes 0-99/250", "bytes 100-199/250", "bytes 200-249/250"]);
    expect(new Set(xhr.sent.map((s) => s.headers["X-Unique-Upload-Id"]))).toEqual(new Set(["phien-1"]));
    expect((xhr.sent[2].form.get("file") as Blob).size).toBe(50);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(100);
  });

  it("khối lỗi mạng / 5xx được thử lại có giãn cách, khối đã lên không gửi lại", async () => {
    const { d, xhr } = deps([{ status: 200, body: {} }, "network", { status: 503 }, { status: 200, body: { public_id: "p" } }]);
    const onRetry = vi.fn();
    await directUpload(fakeFile(150), { purpose: "lesson-file" }, { deps: d, onRetry });
    expect(xhr.sent.map((s) => s.headers["Content-Range"])).toEqual(["bytes 0-99/150", "bytes 100-149/150", "bytes 100-149/150", "bytes 100-149/150"]);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(d.sleep).toHaveBeenNthCalledWith(1, 800, undefined);
    expect(d.sleep).toHaveBeenNthCalledWith(2, 1600, undefined);
  });

  it(`hết ${MAX_CHUNK_ATTEMPTS} lần thử → UploadError; lỗi 4xx không thử lại`, async () => {
    const many = deps(["network", "network", "network", "network"]);
    const err = await failure(directUpload(fakeFile(10), { purpose: "lesson-file" }, { deps: many.d }));
    expect(err).toBeInstanceOf(UploadError);
    expect(many.xhr.sent).toHaveLength(MAX_CHUNK_ATTEMPTS);

    const bad = deps([{ status: 401 }]);
    const err2 = await failure(directUpload(fakeFile(10), { purpose: "lesson-file" }, { deps: bad.d }));
    expect(err2.status).toBe(401);
    expect(bad.xhr.sent).toHaveLength(1);
  });

  it("hủy bằng AbortSignal giữa lúc tải → AbortError, không thử lại", async () => {
    const { d, xhr } = deps(["hang"]);
    const controller = new AbortController();
    const promise = directUpload(fakeFile(10), { purpose: "lesson-file" }, { deps: d, signal: controller.signal });
    await vi.waitFor(() => expect(xhr.sent).toHaveLength(1));
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(xhr.sent).toHaveLength(1);

    const pre = new AbortController();
    pre.abort();
    await expect(directUpload(fakeFile(10), { purpose: "lesson-file" }, { deps: d, signal: pre.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});
