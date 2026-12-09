import type { AiPrompt } from '../ai.types.js';

export const AI_PROVIDER = Symbol('AI_PROVIDER');
export const AI_RESPONSE_MAX_BYTES = 1024 * 1024;

export interface AiUsage { inputTokens?: number; outputTokens?: number }
export interface AiProviderRequest {
  prompt: AiPrompt;
  outputSchema: Record<string, unknown>;
  model: string;
  maxOutputTokens: number;
  temperature?: number;
  signal: AbortSignal;
}
export interface AiProviderResponse {
  text: string;
  resolvedModel?: string;
  usage?: AiUsage;
}
export interface AiProvider { generate(request: AiProviderRequest): Promise<AiProviderResponse> }

/** NC-D5: nhà cung cấp dự phòng thứ hai (null khi không cấu hình) */
export const AI_FALLBACK_PROVIDER = Symbol('AI_FALLBACK_PROVIDER');
export interface AiProviderBinding {
  /** Tên ghi vào nhật ký AI và chỉ số vận hành, vd. `openai-compatible` */
  name: string;
  provider: AiProvider;
  /** Các model thử theo thứ tự, sau khi mọi model của nhà cung cấp chính đều không dùng được */
  models: string[];
}

export class AiProviderError extends Error {
  constructor(
    /** blocked: nội dung bị bộ lọc an toàn của nhà cung cấp chặn — đổi model hay thử lại cũng không giúp được */
    readonly kind: 'unavailable' | 'invalid_output' | 'blocked',
    readonly retryable = false,
    readonly retryAfterMs?: number,
    readonly usage?: AiUsage,
    readonly resolvedModel?: string,
    /** Mã HTTP của nhà cung cấp (nếu có): 5xx là quá tải tạm thời, 429 là hết quota */
    readonly httpStatus?: number,
  ) { super(kind); }
}
