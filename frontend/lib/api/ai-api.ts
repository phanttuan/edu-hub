import { apiFetch, unwrapData } from "./http-client";

/** Hạn mức lượt AI trong ngày (NC-D4). `limit`/`remaining` = null nghĩa là không giới hạn. */
export interface AiQuota {
  limit: number | null;
  used: number;
  remaining: number | null;
  /** Thời điểm làm mới (ISO) — 00:00 giờ Việt Nam ngày kế tiếp */
  resetsAt: string;
}

export async function fetchAiQuota(signal?: AbortSignal): Promise<AiQuota> {
  return unwrapData<AiQuota>(await apiFetch("/ai/quota", { signal }));
}
