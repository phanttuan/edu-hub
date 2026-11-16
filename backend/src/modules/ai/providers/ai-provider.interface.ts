import type { AiPrompt } from '../ai.types.js';

export const AI_PROVIDER = Symbol('AI_PROVIDER');
export const AI_RESPONSE_MAX_BYTES = 1024 * 1024;

export interface AiUsage { inputTokens?: number; outputTokens?: number }
export interface AiProviderRequest {
  prompt: AiPrompt;
  outputSchema: Record<string, unknown>;
  model: string;
  maxOutputTokens: number;
  signal: AbortSignal;
}
export interface AiProviderResponse {
  text: string;
  resolvedModel?: string;
  usage?: AiUsage;
}
export interface AiProvider { generate(request: AiProviderRequest): Promise<AiProviderResponse> }

export class AiProviderError extends Error {
  constructor(
    readonly kind: 'unavailable' | 'invalid_output',
    readonly retryable = false,
    readonly retryAfterMs?: number,
    readonly usage?: AiUsage,
    readonly resolvedModel?: string,
  ) { super(kind); }
}
