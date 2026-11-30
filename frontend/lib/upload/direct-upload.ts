import { apiFetch, unwrapData } from "../api/http-client";
import { translate } from "../i18n";

/**
 * NC-A8: tải tệp thẳng từ trình duyệt lên Cloudinary — khớp hợp đồng `backend/src/common/files/file-uploads.ts`.
 *
 * Luồng: `POST /uploads/sign` → tải thẳng lên `uploadUrl` (XHR để có tiến độ; tệp lớn chia khối theo `chunkSize`,
 * mỗi khối kèm `X-Unique-Upload-Id` + `Content-Range`, khối lỗi thử lại tối đa 3 lần có giãn cách — các khối đã lên
 * không phải gửi lại) → trả `uploadId` để nơi gọi gửi cho API nghiệp vụ (thêm tệp học liệu, nộp bài…).
 * Máy chủ không cấu hình Cloudinary → `{ mode: "multipart" }`: nơi gọi dùng luồng tải qua máy chủ như cũ.
 */
export type UploadPurpose = "lesson-file" | "submission-file" | "teaching-plan-source" | "content-image";

export type SignedUpload =
  | {
      mode: "direct";
      uploadId: string;
      uploadUrl: string;
      /** Trường form gửi kèm nguyên văn (api_key, timestamp, signature, public_id, folder…) */
      fields: Record<string, string>;
      chunkSize: number;
      expiresAt: string;
    }
  | { mode: "multipart" };

export type DirectUploadResult =
  | {
      mode: "direct";
      /** Gửi cho API nghiệp vụ để gắn tệp vào đối tượng (backend `FileUploads.consume`) */
      uploadId: string;
      /** Phản hồi của Cloudinary ở khối cuối (public_id, secure_url, bytes…) */
      storage: Record<string, unknown> | null;
    }
  | { mode: "multipart" };

export interface UploadProgressInfo {
  loaded: number;
  total: number;
  /** 0..100 */
  percent: number;
}

/** Tối thiểu cần cho một tệp — `File` của trình duyệt thỏa mãn */
export interface UploadableFile {
  name: string;
  size: number;
  type: string;
  slice(start?: number, end?: number, contentType?: string): Blob;
}

/** Đối tượng XHR tối thiểu dùng ở đây — tách ra để kiểm thử bằng XHR giả */
export interface XhrLike {
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  send(body: FormData): void;
  abort(): void;
  status: number;
  responseText: string;
  upload: { onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null };
  onload: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
}

export interface DirectUploadOptions {
  onProgress?: (info: UploadProgressInfo) => void;
  signal?: AbortSignal;
  /** Báo khi một khối lỗi đang được thử lại (vd. hiện "Kết nối chập chờn…") */
  onRetry?: (attempt: number) => void;
  /** Ghi đè phụ thuộc (kiểm thử) */
  deps?: Partial<DirectUploadDeps>;
}

export interface DirectUploadDeps {
  sign: (input: { purpose: UploadPurpose; fileName: string; mimeType: string; fileSize: number }) => Promise<SignedUpload>;
  createXhr: () => XhrLike;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Mã nhận diện phiên tải chia khối (Cloudinary yêu cầu giống nhau cho mọi khối của một tệp) */
  uniqueId: () => string;
}

/** Số lần thử tối đa cho MỖI khối (lần đầu + 2 lần thử lại) */
export const MAX_CHUNK_ATTEMPTS = 3;
const RETRY_BASE_MS = 800;

/** Lỗi tải tệp; `status` = mã HTTP của Cloudinary (0 = mất kết nối) */
export class UploadError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "UploadError";
  }
}

function abortError() {
  return new DOMException("Đã hủy tải lên", "AbortError");
}

async function signUpload(input: { purpose: UploadPurpose; fileName: string; mimeType: string; fileSize: number }): Promise<SignedUpload> {
  const res = await apiFetch<unknown>("/uploads/sign", { method: "POST", body: JSON.stringify(input) });
  return unwrapData<SignedUpload>(res);
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function defaultUniqueId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const defaultDeps: DirectUploadDeps = {
  sign: signUpload,
  createXhr: () => new XMLHttpRequest() as unknown as XhrLike,
  sleep: defaultSleep,
  uniqueId: defaultUniqueId,
};

/** Các khối [start, end) theo `chunkSize`; tệp rỗng vẫn là một khối */
export function planChunks(size: number, chunkSize: number): Array<{ start: number; end: number }> {
  const step = Math.max(1, Math.floor(chunkSize));
  if (size <= 0) return [{ start: 0, end: 0 }];
  const chunks: Array<{ start: number; end: number }> = [];
  for (let start = 0; start < size; start += step) chunks.push({ start, end: Math.min(size, start + step) });
  return chunks;
}

/** Header `Content-Range` của Cloudinary: byte cuối tính cả (inclusive) */
export function contentRange(start: number, end: number, total: number): string {
  return `bytes ${start}-${Math.max(start, end - 1)}/${total}`;
}

/** Lỗi đáng thử lại: mất kết nối (0), quá tải (429), lỗi máy chủ (5xx) */
export function isRetryableStatus(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

function sendOnce(
  deps: DirectUploadDeps,
  url: string,
  form: FormData,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
  onChunkProgress: (loaded: number) => void,
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const xhr = deps.createXhr();
    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const done = () => signal?.removeEventListener("abort", onAbort);

    xhr.open("POST", url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onChunkProgress(e.loaded);
    };
    xhr.onload = () => {
      done();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(xhr.responseText ? (JSON.parse(xhr.responseText) as Record<string, unknown>) : null);
        } catch {
          resolve(null);
        }
        return;
      }
      reject(new UploadError(translate("upload.failed"), xhr.status));
    };
    xhr.onerror = () => {
      done();
      reject(new UploadError(translate("upload.failed"), 0));
    };
    xhr.onabort = () => {
      done();
      reject(abortError());
    };
    xhr.send(form);
  });
}

/**
 * Tải một tệp thẳng lên kho lưu trữ.
 *
 *   const controller = new AbortController();
 *   const res = await directUpload(file, { purpose: "submission-file" }, { onProgress: (p) => setPercent(p.percent), signal: controller.signal });
 *   if (res.mode === "multipart") await uploadViaServer(file);   // luồng cũ
 *   else await submitAssignment({ uploadId: res.uploadId });
 *
 * Hủy bằng `signal` → ném DOMException "AbortError" (kiểm tra bằng `isAbortError` trong http-client).
 */
export async function directUpload(
  file: UploadableFile,
  { purpose }: { purpose: UploadPurpose },
  options: DirectUploadOptions = {},
): Promise<DirectUploadResult> {
  const deps: DirectUploadDeps = { ...defaultDeps, ...options.deps };
  const { signal, onProgress, onRetry } = options;
  if (signal?.aborted) throw abortError();

  const signed = await deps.sign({ purpose, fileName: file.name, mimeType: file.type || "application/octet-stream", fileSize: file.size });
  if (signed.mode !== "direct") return { mode: "multipart" };
  if (signal?.aborted) throw abortError();

  const total = file.size;
  const report = (loaded: number) =>
    onProgress?.({ loaded, total, percent: total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 100 });

  const chunks = planChunks(total, signed.chunkSize);
  const chunked = chunks.length > 1;
  const uploadSession = chunked ? deps.uniqueId() : "";
  let uploaded = 0;
  let storage: Record<string, unknown> | null = null;
  report(0);

  for (const { start, end } of chunks) {
    for (let attempt = 1; ; attempt++) {
      const form = new FormData();
      for (const [name, value] of Object.entries(signed.fields)) form.append(name, value);
      form.append("file", chunked ? file.slice(start, end, file.type) : file.slice(0, total, file.type), file.name);
      const headers: Record<string, string> = chunked
        ? { "X-Unique-Upload-Id": uploadSession, "Content-Range": contentRange(start, end, total) }
        : {};
      try {
        storage = await sendOnce(deps, signed.uploadUrl, form, headers, signal, (loaded) => report(uploaded + Math.min(loaded, end - start)));
        break;
      } catch (err) {
        if ((err as Error)?.name === "AbortError") throw err;
        const status = err instanceof UploadError ? err.status : 0;
        if (!isRetryableStatus(status) || attempt >= MAX_CHUNK_ATTEMPTS) throw err;
        onRetry?.(attempt);
        // Giãn cách tăng dần: 0,8 giây → 1,6 giây
        await deps.sleep(RETRY_BASE_MS * 2 ** (attempt - 1), signal);
      }
    }
    uploaded = end;
    report(uploaded);
  }

  return { mode: "direct", uploadId: signed.uploadId, storage };
}
