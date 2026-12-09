import { Logger } from '@nestjs/common';
import type { AiFallbackConfig } from '../../../config/ai.config.js';
import {
  AiProviderError,
  type AiProvider, type AiProviderRequest, type AiProviderResponse, type AiUsage,
} from './ai-provider.interface.js';
import { object, readJson, retryAfter, safeToken, tokenCount } from './provider-http.js';

/** Tên nhà cung cấp ghi vào nhật ký AI và chỉ số vận hành */
export const OPENAI_COMPATIBLE_PROVIDER = 'openai-compatible';

/**
 * NC-D5: nhà cung cấp kiểu OpenAI (`POST {baseUrl}/chat/completions`) — dùng được với OpenAI, Groq, OpenRouter,
 * Ollama, vLLM… Làm nhà cung cấp dự phòng thứ hai: các model dự phòng cùng một nhà cung cấp thường hỏng cùng lúc.
 * Ánh xạ lỗi giống Gemini: 408/429/5xx là lỗi tạm thời (có thể thử lại / chuyển tiếp), nội dung bị chặn là `blocked`,
 * đầu ra bị cắt / sai định dạng là `invalid_output`. Không bao giờ ghi thân phản hồi, lời nhắc hay khóa API vào log.
 */
export class OpenAiCompatibleProvider implements AiProvider {
  private readonly logger = new Logger(OpenAiCompatibleProvider.name);
  constructor(
    private readonly config: Pick<AiFallbackConfig, 'apiKey' | 'baseUrl' | 'jsonMode'>,
    private readonly transport: typeof fetch = fetch,
  ) {}

  async generate(request: AiProviderRequest): Promise<AiProviderResponse> {
    // json_object: nhà cung cấp chỉ bảo đảm JSON hợp lệ, schema đưa vào lời nhắc để model làm theo
    const system = this.config.jsonMode === 'json_object'
      ? `${request.prompt.system}\n\nChỉ trả về một đối tượng JSON đúng JSON Schema sau:\n${JSON.stringify(request.outputSchema)}`
      : request.prompt.system;
    try {
      const response = await this.transport(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST', redirect: 'error', signal: request.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: request.model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: request.prompt.user }],
          n: 1,
          max_tokens: request.maxOutputTokens,
          ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
          response_format: this.config.jsonMode === 'json_schema'
            // strict=false: schema của hệ thống có trường tùy chọn, chế độ strict của OpenAI đòi mọi trường bắt buộc
            ? { type: 'json_schema', json_schema: { name: 'output', schema: request.outputSchema, strict: false } }
            : { type: 'json_object' },
        }),
      });
      if (!response.ok) {
        let reason = 'UNKNOWN';
        try {
          const error = object(object(await readJson(response)).error);
          const code = typeof error.code === 'string' ? error.code : typeof error.type === 'string' ? error.type : '';
          const message = typeof error.message === 'string' ? error.message : '';
          if (/response_format|json_schema|schema/i.test(message)) reason = 'RESPONSE_FORMAT_UNSUPPORTED';
          else if (/content.?(policy|filter)|safety|moderation/i.test(`${code} ${message}`)) reason = 'CONTENT_FILTERED';
          else if (/quota|rate.?limit|insufficient/i.test(`${code} ${message}`)) reason = 'UPSTREAM_QUOTA';
          else if (/api.?key|auth|permission/i.test(`${code} ${message}`)) reason = 'KEY_OR_PROJECT_RESTRICTION';
          else if (/model/i.test(message)) reason = 'MODEL_UNAVAILABLE';
        } catch { /* Thân lỗi có thể rỗng hoặc không phải JSON */ }
        this.logger.warn(`OPENAI_COMPATIBLE_REQUEST_FAILED httpStatus=${response.status} reason=${reason}`);
        // Lời nhắc bị bộ lọc nội dung từ chối (400 content_filter) → đổi model cũng không giúp được
        if (reason === 'CONTENT_FILTERED' && response.status === 400) throw new AiProviderError('blocked', false, undefined, undefined, undefined, 400);
        const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
        throw new AiProviderError('unavailable', retryable, retryAfter(response.headers.get('retry-after')), undefined, undefined, response.status);
      }
      const raw = object(await readJson(response));
      const usageRaw = object(raw.usage);
      const usage: AiUsage = {
        inputTokens: tokenCount(usageRaw.prompt_tokens),
        outputTokens: tokenCount(usageRaw.completion_tokens),
      };
      const resolvedModel = typeof raw.model === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,127}$/.test(raw.model) ? raw.model : undefined;
      const choices = Array.isArray(raw.choices) ? raw.choices : [];
      const choice = object(choices[0]);
      const message = object(choice.message);
      const finishReason = typeof choice.finish_reason === 'string' ? choice.finish_reason : 'missing';
      if (finishReason === 'content_filter' || (typeof message.refusal === 'string' && message.refusal)) {
        this.logger.warn(`OPENAI_COMPATIBLE_CONTENT_BLOCKED reason=${safeToken(finishReason)}`);
        throw new AiProviderError('blocked', false, undefined, usage, resolvedModel);
      }
      // length: đầu ra bị cắt vì vượt AI_MAX_OUTPUT_TOKENS; JSON dở dang không dùng được
      if (choices.length < 1 || finishReason !== 'stop' || typeof message.content !== 'string' || !message.content.trim()) {
        this.logger.warn(`OPENAI_COMPATIBLE_UNUSABLE_OUTPUT finishReason=${safeToken(finishReason)} choices=${choices.length}`);
        throw new AiProviderError('invalid_output', false, undefined, usage, resolvedModel);
      }
      return { text: stripJsonFence(message.content), usage, resolvedModel };
    } catch (error) {
      if (request.signal.aborted) throw request.signal.reason;
      if (error instanceof AiProviderError) throw error;
      // fetch dùng TypeError cho lỗi mạng; không mang lỗi gốc / header ra khỏi adapter
      throw new AiProviderError('unavailable', error instanceof TypeError);
    }
  }
}

/** Một số model nội bộ (Ollama) vẫn bọc JSON trong khối ```json … ``` dù đã yêu cầu JSON thuần */
function stripJsonFence(text: string): string {
  const match = /^\s*```(?:json)?\s*\n([\s\S]*?)\n?```\s*$/i.exec(text);
  return match ? match[1] : text;
}
