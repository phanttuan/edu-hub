export const AI_CONFIG = Symbol('AI_CONFIG');

export interface AiConfig {
  provider: 'disabled' | 'mock' | 'gemini';
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimit: number;
  rateTtlMs: number;
  maxInputChars: number;
  maxOutputTokens: number;
}

// Chỉ in tên biến, không phản chiếu key hoặc giá trị cấu hình vào log.
export function readAiConfig(env: Record<string, unknown>): AiConfig {
  const provider = env.AI_PROVIDER ?? 'disabled';
  if (!['disabled', 'mock', 'gemini'].includes(String(provider))) {
    throw new Error('AI_PROVIDER không hợp lệ');
  }
  if (provider === 'mock' && env.NODE_ENV === 'production') {
    throw new Error('AI_PROVIDER=mock không được dùng ở production');
  }
  const apiKey = typeof env.AI_API_KEY === 'string' ? env.AI_API_KEY.trim() : '';
  const model = typeof env.AI_MODEL === 'string' ? env.AI_MODEL.trim() : '';
  if (provider === 'gemini' && (!apiKey || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model))) {
    throw new Error('AI_API_KEY và AI_MODEL hợp lệ là bắt buộc khi bật Gemini');
  }
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const raw = env[key] ?? fallback;
    const value = typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw)) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${key} không hợp lệ`);
    return value;
  };
  return {
    provider: provider as AiConfig['provider'], apiKey, model,
    timeoutMs: integer('AI_TIMEOUT_MS', 30_000, 1, 30_000),
    maxRetries: integer('AI_MAX_RETRIES', 1, 0, 2),
    rateLimit: integer('AI_RATE_LIMIT', 5, 1, 100_000),
    rateTtlMs: integer('AI_RATE_TTL_MS', 60_000, 1, 86_400_000),
    maxInputChars: integer('AI_MAX_INPUT_CHARS', 20_000, 1, 1_000_000),
    maxOutputTokens: integer('AI_MAX_OUTPUT_TOKENS', 4096, 1, 65_536),
  };
}
