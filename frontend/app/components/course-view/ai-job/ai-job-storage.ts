/**
 * NC-D1: lưu `jobId` của một yêu cầu AI đang chạy vào sessionStorage (theo khóa học / câu hỏi) để người dùng rời
 * trang rồi quay lại vẫn tiếp tục theo dõi được việc đó. Chỉ là tiện ích theo tab — mất dữ liệu cũng không sao
 * (việc vẫn chạy trên máy chủ, người dùng chỉ không thấy tiến độ).
 */

/** Phần tối thiểu của Storage cần dùng — tách ra để kiểm thử */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Việc cũ hơn ngần này coi như bỏ (hàng đợi AI không giữ việc lâu như vậy) */
export const STORED_JOB_MAX_AGE_MS = 30 * 60_000;

const PREFIX = "eduhub:ai-job:";

interface StoredJob {
  jobId: string;
  startedAt: number;
}

function sessionStore(): StorageLike | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    // Trình duyệt chặn bộ nhớ (chế độ riêng tư, chính sách bảo mật)
    return null;
  }
}

export function aiJobStorageKey(feature: string, ...parts: string[]): string {
  return `${PREFIX}${[feature, ...parts].join(":")}`;
}

export function readStoredJob(key: string, storage: StorageLike | null = sessionStore(), now = Date.now()): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredJob> | null;
    const fresh =
      typeof parsed?.jobId === "string" &&
      parsed.jobId !== "" &&
      typeof parsed.startedAt === "number" &&
      now - parsed.startedAt >= 0 &&
      now - parsed.startedAt < STORED_JOB_MAX_AGE_MS;
    if (fresh) return parsed!.jobId!;
    storage.removeItem(key);
    return null;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      /* bỏ qua */
    }
    return null;
  }
}

export function storeJob(key: string, jobId: string, storage: StorageLike | null = sessionStore(), now = Date.now()): void {
  try {
    storage?.setItem(key, JSON.stringify({ jobId, startedAt: now } satisfies StoredJob));
  } catch {
    /* hết dung lượng / bị chặn — chỉ mất khả năng theo dõi lại */
  }
}

/** Xóa khóa; có `jobId` → chỉ xóa khi khóa còn trỏ đúng việc đó (không xóa nhầm việc mới hơn ở tab này) */
export function clearStoredJob(key: string, jobId?: string, storage: StorageLike | null = sessionStore()): void {
  if (!storage) return;
  try {
    if (jobId) {
      const raw = storage.getItem(key);
      const current = raw ? (JSON.parse(raw) as Partial<StoredJob> | null)?.jobId : null;
      if (current && current !== jobId) return;
    }
    storage.removeItem(key);
  } catch {
    /* bỏ qua */
  }
}
