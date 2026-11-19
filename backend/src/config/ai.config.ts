export const AI_CONFIG = Symbol('AI_CONFIG');

export interface AiConfig {
  provider: 'disabled' | 'mock' | 'gemini';
  apiKey: string;
  /** Model chính (model đầu tiên được thử) */
  model: string;
  /** Toàn bộ chuỗi model theo thứ tự ưu tiên: model chính rồi tới các model dự phòng */
  models: string[];
  timeoutMs: number;
  /** Thời gian tối đa cho một model khi còn model dự phòng phía sau (model cuối dùng hết thời gian còn lại) */
  attemptTimeoutMs: number;
  maxRetries: number;
  rateLimit: number;
  rateTtlMs: number;
  maxInputChars: number;
  maxOutputTokens: number;
  /** Số ngày giữ nhật ký gọi AI (0 = giữ mãi) */
  logRetentionDays: number;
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
  const MODEL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
  if (provider === 'gemini' && (!apiKey || !MODEL_NAME.test(model))) {
    throw new Error('AI_API_KEY và AI_MODEL hợp lệ là bắt buộc khi bật Gemini');
  }
  // Model dự phòng: model chính hết quota / lỗi thì lần lượt chuyển sang các model này (thứ tự trong env)
  const fallbacks = typeof env.AI_FALLBACK_MODELS === 'string'
    ? env.AI_FALLBACK_MODELS.split(',').map((name) => name.trim()).filter(Boolean)
    : [];
  if (fallbacks.some((name) => !MODEL_NAME.test(name))) throw new Error('AI_FALLBACK_MODELS không hợp lệ');
  const models = [...new Set([model, ...fallbacks].filter(Boolean))];
  if (models.length > 8) throw new Error('AI_FALLBACK_MODELS không hợp lệ');
  const integer = (key: string, fallback: number, min: number, max: number) => {
    const raw = env[key] ?? fallback;
    const value = typeof raw === 'number' || (typeof raw === 'string' && /^\d+$/.test(raw)) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${key} không hợp lệ`);
    return value;
  };
  return {
    provider: provider as AiConfig['provider'], apiKey, model, models,
    timeoutMs: integer('AI_TIMEOUT_MS', 45_000, 1, 90_000),
    attemptTimeoutMs: integer('AI_ATTEMPT_TIMEOUT_MS', 15_000, 1, 60_000),
    maxRetries: integer('AI_MAX_RETRIES', 1, 0, 2),
    rateLimit: integer('AI_RATE_LIMIT', 5, 1, 100_000),
    rateTtlMs: integer('AI_RATE_TTL_MS', 60_000, 1, 86_400_000),
    maxInputChars: integer('AI_MAX_INPUT_CHARS', 24_000, 1, 1_000_000),
    maxOutputTokens: integer('AI_MAX_OUTPUT_TOKENS', 8192, 1, 65_536),
    logRetentionDays: integer('AI_LOG_RETENTION_DAYS', 180, 0, 3650),
  };
}
