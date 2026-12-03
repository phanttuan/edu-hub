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
  /** NC-D4: số lượt gọi AI mỗi ngày (theo giờ Việt Nam) theo vai trò; 0 = không giới hạn */
  dailyQuota: { TEACHER: number; ADMIN: number };
  /** NC-D5: nhà cung cấp dự phòng thứ hai, dùng khi mọi model của nhà cung cấp chính đều lỗi tạm thời */
  fallback: AiFallbackConfig | null;
}

export interface AiFallbackConfig {
  provider: 'openai-compatible';
  /** Có thể rỗng (vd. Ollama chạy nội bộ không cần khóa) */
  apiKey: string;
  /** Gốc API kiểu OpenAI: https://api.openai.com/v1, https://api.groq.com/openai/v1, http://localhost:11434/v1… */
  baseUrl: string;
  model: string;
  /**
   * json_schema: gửi kèm schema đầu ra (OpenAI, OpenRouter, Ollama bản mới);
   * json_object: chỉ ép trả JSON, schema đưa vào lời nhắc (nhà cung cấp chưa hỗ trợ json_schema).
   */
  jsonMode: 'json_schema' | 'json_object';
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
  const text = (key: string) => {
    const value = env[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  // NC-D5: tên model kiểu OpenRouter có "/" và ":" (vd. meta-llama/llama-3.3-70b-instruct:free)
  let fallback: AiFallbackConfig | null = null;
  const fallbackProvider = text('AI_FALLBACK_PROVIDER');
  if (fallbackProvider) {
    if (fallbackProvider !== 'openai-compatible') throw new Error('AI_FALLBACK_PROVIDER không hợp lệ');
    const baseUrl = text('AI_FALLBACK_BASE_URL').replace(/\/+$/, '');
    let url: URL | null = null;
    try { url = new URL(baseUrl); } catch { url = null; }
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error('AI_FALLBACK_BASE_URL không hợp lệ');
    }
    const fallbackModel = text('AI_FALLBACK_MODEL');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,127}$/.test(fallbackModel)) throw new Error('AI_FALLBACK_MODEL không hợp lệ');
    const jsonMode = text('AI_FALLBACK_JSON_MODE') || 'json_schema';
    if (jsonMode !== 'json_schema' && jsonMode !== 'json_object') throw new Error('AI_FALLBACK_JSON_MODE không hợp lệ');
    fallback = { provider: 'openai-compatible', apiKey: text('AI_FALLBACK_API_KEY'), baseUrl, model: fallbackModel, jsonMode };
  }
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
    dailyQuota: {
      TEACHER: integer('AI_DAILY_QUOTA_TEACHER', 100, 0, 1_000_000),
      ADMIN: integer('AI_DAILY_QUOTA_ADMIN', 0, 0, 1_000_000),
    },
    fallback,
  };
}
