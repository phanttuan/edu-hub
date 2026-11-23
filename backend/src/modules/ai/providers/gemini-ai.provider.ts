import {
  AI_RESPONSE_MAX_BYTES, AiProviderError,
  type AiProvider, type AiProviderRequest, type AiProviderResponse, type AiUsage,
} from './ai-provider.interface.js';
import { Logger } from '@nestjs/common';

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function tokenCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : undefined;
}

function retryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

async function readJson(response: Response): Promise<unknown> {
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

/** Lý do dừng nghĩa là nội dung bị chặn (an toàn, danh sách cấm, dữ liệu cá nhân, trích nguyên văn có bản quyền) */
const BLOCKED_FINISH_REASONS = new Set(['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'RECITATION', 'IMAGE_SAFETY']);
/** Chỉ ghi vào log chuỗi mã đơn giản từ phía nhà cung cấp */
const safeToken = (value: string) => (/^[A-Z_]{1,40}$/.test(value) ? value : 'OTHER');

export class GeminiAiProvider implements AiProvider {
  private readonly logger = new Logger(GeminiAiProvider.name);
  constructor(private readonly apiKey: string, private readonly transport: typeof fetch = fetch) {}

  async generate(request: AiProviderRequest): Promise<AiProviderResponse> {
    try {
      const response = await this.transport(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
        {
          method: 'POST', redirect: 'error', signal: request.signal,
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: request.prompt.system }] },
            contents: [{ role: 'user', parts: [{ text: request.prompt.user }] }],
            generationConfig: {
              candidateCount: 1, maxOutputTokens: request.maxOutputTokens,
              ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
              responseMimeType: 'application/json', responseJsonSchema: request.outputSchema,
            },
          }),
        },
      );
      if (!response.ok) {
        // Only classify upstream text; never log its body, prompt or credentials.
        let reason = 'UNKNOWN';
        try {
          const error = object(object(await readJson(response)).error);
          const message = typeof error.message === 'string' ? error.message : '';
          if (/schema|constraint|states|nesting/i.test(message)) reason = /complex|states|nesting|too (many|large)/i.test(message) ? 'SCHEMA_TOO_COMPLEX' : 'SCHEMA_INVALID';
          else if (/unknown name|unknown field|not supported|unsupported/i.test(message)) reason = 'UNSUPPORTED_FIELD_OR_OPTION';
          else if (/api.?key|credential|permission|billing|location|region/i.test(message)) reason = 'KEY_OR_PROJECT_RESTRICTION';
          else if (/quota|resource.exhausted|rate.limit/i.test(message)) reason = 'UPSTREAM_QUOTA';
          else if (/token|generation.config|candidate/i.test(message)) reason = 'GENERATION_CONFIG_INVALID';
        } catch { /* Error bodies may be empty or non-JSON. */ }
        this.logger.warn(`GEMINI_REQUEST_FAILED httpStatus=${response.status} reason=${reason}`);
        throw new AiProviderError('unavailable', response.status === 429 || response.status >= 500, retryAfter(response.headers.get('retry-after')), undefined, undefined, response.status);
      }
      const raw = object(await readJson(response));
      const metadata = object(raw.usageMetadata);
      const candidatesTokens = tokenCount(metadata.candidatesTokenCount);
      const thoughtsTokens = metadata.thoughtsTokenCount === undefined ? 0 : tokenCount(metadata.thoughtsTokenCount);
      const usage: AiUsage = {
        inputTokens: tokenCount(metadata.promptTokenCount),
        outputTokens: candidatesTokens !== undefined && thoughtsTokens !== undefined
          ? tokenCount(candidatesTokens + thoughtsTokens) : undefined,
      };
      const resolvedModel = typeof raw.modelVersion === 'string' && /^[a-zA-Z0-9._-]{1,128}$/.test(raw.modelVersion) ? raw.modelVersion : undefined;
      const candidates = Array.isArray(raw.candidates) ? raw.candidates : [];
      const candidate = object(candidates[0]);
      const parts = object(candidate.content).parts;
      // Phân loại lý do dừng: bị bộ lọc an toàn chặn (báo riêng cho người dùng) khác với bị cắt / lỗi định dạng
      const blockReason = object(raw.promptFeedback).blockReason;
      const finishReason = typeof candidate.finishReason === 'string' ? candidate.finishReason : 'MISSING';
      if (typeof blockReason === 'string' || BLOCKED_FINISH_REASONS.has(finishReason)) {
        this.logger.warn(`GEMINI_CONTENT_BLOCKED reason=${typeof blockReason === 'string' ? `PROMPT_${safeToken(blockReason)}` : safeToken(finishReason)}`);
        throw new AiProviderError('blocked', false, undefined, usage, resolvedModel);
      }
      if (candidates.length !== 1 || finishReason !== 'STOP' || !Array.isArray(parts)) {
        // MAX_TOKENS: đầu ra bị cắt vì vượt AI_MAX_OUTPUT_TOKENS
        this.logger.warn(`GEMINI_UNUSABLE_OUTPUT finishReason=${safeToken(finishReason)} candidates=${candidates.length}`);
        throw new AiProviderError('invalid_output', false, undefined, usage, resolvedModel);
      }
      const output = parts.filter((part) => object(part).thought !== true);
      if (!output.length || output.some((part) => typeof object(part).text !== 'string')) {
        throw new AiProviderError('invalid_output', false, undefined, usage, resolvedModel);
      }
      return { text: output.map((part) => object(part).text).join(''), usage, resolvedModel };
    } catch (error) {
      if (request.signal.aborted) throw request.signal.reason;
      if (error instanceof AiProviderError) throw error;
      // fetch dùng TypeError cho lỗi mạng; không mang raw error/headers ra khỏi adapter.
      throw new AiProviderError('unavailable', error instanceof TypeError);
    }
  }
}
