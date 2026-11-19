import { Inject, Injectable, Logger } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { AI_CONFIG, type AiConfig } from '../../config/ai.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisThrottlerStorage } from '../../common/redis/redis-throttler.storage.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AiException } from './ai.errors.js';
import { AI_FEATURES, type AiRequest, type AiSource, type AiPrompt } from './ai.types.js';
import {
  AI_PROVIDER, AI_RESPONSE_MAX_BYTES, AiProviderError,
  type AiProvider, type AiUsage,
} from './providers/ai-provider.interface.js';

export const AI_THROTTLE = Symbol('AI_THROTTLE');
const SOURCE_KEYS = ['courseId', 'lessonId', 'quizId', 'quizQuestionId', 'moduleId'];

function sourceMetadata(source?: AiSource): Record<string, string> | undefined {
  if (source === undefined) return undefined;
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new AiException('AI_INPUT_INVALID');
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!SOURCE_KEYS.includes(key) || typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)) {
      throw new AiException('AI_INPUT_INVALID');
    }
    result[key] = value;
  }
  return result;
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    @Inject(AI_CONFIG) private readonly config: AiConfig,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AI_THROTTLE) private readonly quota: RedisThrottlerStorage,
  ) {}

  async generateStructured<TInput, TOutput>(request: AiRequest<TInput, TOutput>): Promise<{ data: TOutput; requestId: string }> {
    const startedAt = Date.now();
    const { userId, operation } = request;
    if (typeof userId !== 'bigint' || userId <= 0n || userId > 9_223_372_036_854_775_807n ||
        !operation || !AI_FEATURES.includes(operation.feature) || !/^[a-zA-Z0-9._-]{1,100}$/.test(operation.promptVersion)) {
      throw new AiException('AI_INPUT_INVALID');
    }
    const logBase = {
      userId, feature: operation.feature, promptVersion: operation.promptVersion,
      provider: this.config.provider, model: this.config.provider === 'mock' ? 'mock' : this.config.model,
    };
    let prompt: AiPrompt;
    let schema: Record<string, unknown>;
    let source: Record<string, string> | undefined;
    try {
      source = sourceMetadata(request.source);
      operation.validateInput(request.input);
      prompt = operation.render(request.input);
      schema = operation.outputSchema;
      if (!prompt || typeof prompt.system !== 'string' || typeof prompt.user !== 'string' ||
          !prompt.system.trim() || !prompt.user.trim() || !schema || Array.isArray(schema) || typeof schema !== 'object' ||
          prompt.system.length + prompt.user.length + JSON.stringify(schema).length > this.config.maxInputChars) {
        throw new AiException('AI_INPUT_INVALID');
      }
    } catch {
      // createLog đã ghi Logger; lỗi log REJECTED không được che lỗi từ chối gốc.
      await this.createLog({ ...logBase, status: 'REJECTED', errorCode: 'AI_INPUT_INVALID', finishedAt: new Date(), durationMs: Date.now() - startedAt }).catch(() => undefined);
      throw new AiException('AI_INPUT_INVALID');
    }
    let rejection: AiException | undefined;
    if (this.config.provider === 'disabled') rejection = new AiException('AI_DISABLED');
    else {
      try {
        const count = await this.quota.increment(`ai:user:${userId}`, this.config.rateTtlMs, this.config.rateLimit, 0, 'ai');
        if (count.totalHits > this.config.rateLimit) rejection = new AiException('AI_RATE_LIMITED', count.timeToExpire);
      } catch { rejection = new AiException('AI_PROVIDER_UNAVAILABLE'); }
    }
    if (rejection) {
      await this.createLog({ ...logBase, source, status: 'REJECTED', errorCode: rejection.code, finishedAt: new Date(), durationMs: Date.now() - startedAt }).catch(() => undefined);
      throw rejection;
    }

    const log = await this.createLog({ ...logBase, source, status: 'STARTED' });
    const controller = new AbortController();
    const deadline = Date.now() + this.config.timeoutMs;
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    let attemptCount = 0;
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    let usageComplete = true;
    let resolvedModel: string | undefined;
    let data!: TOutput;
    let failure: AiException | undefined;
    const trackUsage = (usage?: AiUsage, model?: string) => {
      if (model) resolvedModel = model;
      if (usage?.inputTokens === undefined || usage.outputTokens === undefined) usageComplete = false;
      if (usage?.inputTokens !== undefined) inputTokens = (inputTokens ?? 0) + usage.inputTokens;
      if (usage?.outputTokens !== undefined) outputTokens = (outputTokens ?? 0) + usage.outputTokens;
    };
    try {
      for (;;) {
        if (Date.now() >= deadline) throw new AiException('AI_TIMEOUT');
        attemptCount++;
        let result;
        try {
          result = await this.provider.generate({ prompt, outputSchema: schema, model: this.config.model, maxOutputTokens: this.config.maxOutputTokens, signal: controller.signal });
          trackUsage(result.usage, result.resolvedModel);
        } catch (error) {
          trackUsage(error instanceof AiProviderError ? error.usage : undefined, error instanceof AiProviderError ? error.resolvedModel : undefined);
          if (controller.signal.aborted || Date.now() >= deadline) throw new AiException('AI_TIMEOUT');
          if (!(error instanceof AiProviderError)) throw new AiException('AI_PROVIDER_UNAVAILABLE');
          if (error.kind === 'invalid_output') throw new AiException('AI_INVALID_OUTPUT');
          const waitMs = Math.max(500 * attemptCount, error.retryAfterMs ?? 0);
          if (!error.retryable || attemptCount > this.config.maxRetries || waitMs >= deadline - Date.now()) {
            throw new AiException('AI_PROVIDER_UNAVAILABLE');
          }
          await delay(waitMs, undefined, { signal: controller.signal });
          continue;
        }
        if (controller.signal.aborted || Date.now() >= deadline) throw new AiException('AI_TIMEOUT');
        let outputStage = 'size';
        try {
          if (typeof result.text !== 'string' || Buffer.byteLength(result.text, 'utf8') > AI_RESPONSE_MAX_BYTES) throw new Error();
          outputStage = 'json';
          const parsed: unknown = JSON.parse(result.text.trim());
          outputStage = 'validation';
          data = operation.validateOutput(parsed);
          if (data === undefined) throw new Error();
        } catch {
          this.logger.warn(`AI_INVALID_OUTPUT requestId=${log.id} feature=${operation.feature} stage=${outputStage}`);
          throw new AiException('AI_INVALID_OUTPUT');
        }
        break;
      }
    } catch (error) {
      failure = controller.signal.aborted ? new AiException('AI_TIMEOUT')
        : error instanceof AiException ? error : new AiException('AI_PROVIDER_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
    try {
      await this.prisma.aiRequestLog.update({
        where: { id: log.id },
        data: {
          status: failure ? 'FAILED' : 'SUCCESS', errorCode: failure?.code ?? null,
          attemptCount, inputTokens, outputTokens, usageComplete, resolvedModel,
          finishedAt: new Date(), durationMs: Date.now() - startedAt,
        },
      });
    } catch {
      this.logger.error(`AI_LOG_UNAVAILABLE requestId=${log.id}`);
      throw new AiException('AI_LOG_UNAVAILABLE');
    }
    if (failure) throw failure;
    return { data, requestId: log.id.toString() };
  }

  private async createLog(data: Prisma.AiRequestLogUncheckedCreateInput) {
    try { return await this.prisma.aiRequestLog.create({ data, select: { id: true } }); }
    catch {
      this.logger.error('AI_LOG_UNAVAILABLE');
      throw new AiException('AI_LOG_UNAVAILABLE');
    }
  }
}
