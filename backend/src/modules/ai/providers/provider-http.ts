import { AI_RESPONSE_MAX_BYTES, AiProviderError } from './ai-provider.interface.js';

/** Tiện ích HTTP dùng chung cho các nhà cung cấp AI gọi bằng fetch (Gemini, kiểu OpenAI) */

export function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : undefined;
}

/** Header Retry-After (số giây hoặc ngày giờ HTTP) → ms */
export function retryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

/** Đọc thân phản hồi JSON có giới hạn kích thước — nhà cung cấp trả về quá lớn coi như đầu ra không hợp lệ */
export async function readJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new AiProviderError('invalid_output');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > AI_RESPONSE_MAX_BYTES) {
        await reader.cancel();
        throw new AiProviderError('invalid_output');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AiProviderError('invalid_output'); }
}

/** Chỉ ghi vào log chuỗi mã đơn giản từ phía nhà cung cấp */
export const safeToken = (value: string) => (/^[A-Za-z_]{1,40}$/.test(value) ? value.toUpperCase() : 'OTHER');
