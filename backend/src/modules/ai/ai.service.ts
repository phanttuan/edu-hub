import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { AI_CONFIG, type AiConfig } from '../../config/ai.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { RedisThrottlerStorage } from '../../common/redis/redis-throttler.storage.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { Metrics, type AiOutcome } from '../../common/observability/metrics.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AiException } from './ai.errors.js';
import { AI_FEATURES, type AiRequest, type AiSource, type AiPrompt } from './ai.types.js';
import { AiQuotaService, formatReset } from './ai-quota.service.js';
import {
  AI_FALLBACK_PROVIDER, AI_PROVIDER, AI_RESPONSE_MAX_BYTES, AiProviderError,
  type AiProvider, type AiProviderBinding, type AiUsage,
} from './providers/ai-provider.interface.js';

export const AI_THROTTLE = Symbol('AI_THROTTLE');
const SOURCE_KEYS = ['courseId', 'lessonId', 'quizId', 'quizQuestionId', 'moduleId'];
/** Model vừa hết quota / quá tải được tạm bỏ qua trong khoảng này (khi bên cung cấp không nói thời gian chờ) */
const MODEL_COOLDOWN_MS = 60_000;
/**
 * Model trả lời quá ngân sách thời gian bị tạm bỏ qua một lúc. Không để lâu: model chậm do cao điểm thường
 * hồi phục sau ít phút, và nếu nó là model tốt nhất thì bỏ qua quá lâu làm mọi yêu cầu sau dồn vào model dự phòng.
 */
const SLOW_MODEL_COOLDOWN_MS = 60_000;
/**
 * Model báo lỗi vĩnh viễn với khóa API này (403 không có quyền, 404 không tồn tại / không mở cho khóa) được bỏ qua
 * lâu: gọi lại mỗi lần chỉ tốn một lượt và vài trăm ms trước khi tới model dùng được.
 */
const UNUSABLE_MODEL_COOLDOWN_MS = 30 * 60_000;
/** Chờ trước khi thử lại model vừa báo quá tải tạm thời */
const OVERLOAD_RETRY_MS = 1_000;
/** Thời gian dành sẵn cho model dự phòng khi model đầu dùng hết ngân sách của nó */
const FALLBACK_RESERVE_MS = 15_000;
/** Trần cứng cho một yêu cầu AI, kể cả khi thao tác xin ngân sách lớn */
export const MAX_REQUEST_MS = 90_000;
/**
 * Khóa Redis lưu "model đang tạm nghỉ tới thời điểm …" — dùng chung mọi instance (CS-72, NC-A4).
 * Model của nhà cung cấp phụ mang tiền tố tên nhà cung cấp để không trùng tên model của nhà cung cấp chính.
 */
const COOLDOWN_KEY = (model: string) => `ai:model-cooldown:${model}`;
/** Bản sao trong bộ nhớ tiến trình của trạng thái nghỉ: đủ ngắn để instance khác thấy thay đổi trong vài giây */
const COOLDOWN_LOCAL_TTL_MS = 2_000;
/** Thời gian lâu nhất một yêu cầu AI có thể chạy — dùng cho khóa xử lý và việc dọn log treo */
export const aiRequestCeilingMs = (config: Pick<AiConfig, 'timeoutMs'>) => Math.max(config.timeoutMs, MAX_REQUEST_MS);

/** Một mắt xích trong chuỗi thử: model của nhà cung cấp chính, rồi model của nhà cung cấp phụ (NC-D5) */
interface ChainEntry {
  provider: AiProvider;
  providerName: string;
  model: string;
  /** Tên dùng cho trạng thái "cho model nghỉ" */
  cooldownName: string;
}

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
  /**
   * Trạng thái "cho model nghỉ" (CS-72, NC-A4): lưu trong Redis qua CacheService (TTL = thời gian nghỉ) để mọi
   * instance cùng bỏ qua model vừa hết quota / không dùng được. Không cấu hình Redis hoặc Redis lỗi → CacheService tự
   * dùng bộ nhớ tiến trình; không có CacheService (kiểm thử đơn vị dựng tay) → Map cục bộ.
   */
  private readonly localCooldown = new Map<string, number>();

  constructor(
    @Inject(AI_CONFIG) private readonly config: AiConfig,
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AI_THROTTLE) private readonly quota: RedisThrottlerStorage,
    @Optional() @Inject(CacheService) private readonly cache?: CacheService,
    // NC-D5: nhà cung cấp phụ, chỉ dùng khi mọi model của nhà cung cấp chính đều lỗi tạm thời
    @Optional() @Inject(AI_FALLBACK_PROVIDER) private readonly fallback?: AiProviderBinding | null,
    // NC-D4: hạn mức theo ngày theo vai trò; thiếu (kiểm thử dựng tay) thì chỉ còn giới hạn theo phút
    @Optional() @Inject(AiQuotaService) private readonly dailyQuota?: AiQuotaService,
    @Optional() @Inject(Metrics) private readonly metrics?: Metrics,
  ) {}

  private get primaryName(): string {
    return this.config.provider;
  }

  private logBase(userId: bigint, operation: AiRequest<unknown, unknown>['operation']) {
    return {
      userId, feature: operation.feature, promptVersion: operation.promptVersion,
      provider: this.primaryName, model: this.config.provider === 'mock' ? 'mock' : this.config.model,
    };
  }

  private assertRequestShape(request: AiRequest<unknown, unknown>) {
    const { userId, operation } = request;
    if (typeof userId !== 'bigint' || userId <= 0n || userId > 9_223_372_036_854_775_807n ||
        !operation || !AI_FEATURES.includes(operation.feature) || !/^[a-zA-Z0-9._-]{1,100}$/.test(operation.promptVersion)) {
      throw new AiException('AI_INPUT_INVALID');
    }
  }

  /** Kiểm tra đầu vào và dựng lời nhắc; ném lỗi bất kỳ khi không hợp lệ (nơi gọi quy về AI_INPUT_INVALID) */
  private prepare<TInput, TOutput>(request: AiRequest<TInput, TOutput>) {
    const { operation } = request;
    const source = sourceMetadata(request.source);
    operation.validateInput(request.input);
    const prompt: AiPrompt = operation.render(request.input);
    // Schema dựng cùng prompt (nếu có) được ưu tiên — không phụ thuộc thứ tự render / đọc schema
    const schema = prompt?.outputSchema ?? operation.outputSchema;
    if (!prompt || typeof prompt.system !== 'string' || typeof prompt.user !== 'string' ||
        !prompt.system.trim() || !prompt.user.trim() || !schema || Array.isArray(schema) || typeof schema !== 'object' ||
        prompt.system.length + prompt.user.length + JSON.stringify(schema).length > this.config.maxInputChars ||
        (operation.temperature !== undefined && !(operation.temperature >= 0 && operation.temperature <= 2))) {
      throw new AiException('AI_INPUT_INVALID');
    }
    return { prompt, schema, source };
  }

  private quotaExceeded(limit: number, resetsAt: Date): AiException {
    return new AiException(
      'AI_QUOTA_EXCEEDED',
      Math.max(1, Math.ceil((resetsAt.getTime() - Date.now()) / 1000)),
      `Bạn đã dùng hết ${limit} lượt AI hôm nay. Lượt dùng được làm mới lúc ${formatReset(resetsAt)}.`,
    );
  }

  private observe(feature: string, provider: string, outcome: AiOutcome, ms: number) {
    try { this.metrics?.observeAiRequest(feature, provider, outcome, Math.max(0, ms)); }
    catch { /* chỉ số không được làm hỏng yêu cầu */ }
  }

  /**
   * NC-D1: kiểm tra trước khi xếp một thao tác AI vào hàng đợi — tính năng đang tắt, đầu vào (khi đã biết) và hạn mức
   * trong ngày — để lỗi này trả 4xx/503 ngay cho người dùng thay vì thành một việc nền thất bại.
   * Không trừ lượt: lượt chỉ bị trừ khi việc nền thực sự gọi nhà cung cấp. Lần bị từ chối được ghi nhật ký như cũ.
   * @param options.validateInput false khi đầu vào chỉ có trong việc nền (vd. văn bản đọc từ tệp bài học)
   */
  async preflight<TInput, TOutput>(request: AiRequest<TInput, TOutput>, options: { validateInput?: boolean } = {}): Promise<void> {
    const startedAt = Date.now();
    this.assertRequestShape(request);
    const logBase = this.logBase(request.userId, request.operation);
    const reject = async (error: AiException, source?: Record<string, string>) => {
      await this.createLog({ ...logBase, source, status: 'REJECTED', errorCode: error.code, finishedAt: new Date(), durationMs: Date.now() - startedAt }).catch(() => undefined);
      throw error;
    };
    let source: Record<string, string> | undefined;
    try {
      if (options.validateInput === false) source = sourceMetadata(request.source);
      else ({ source } = this.prepare(request));
    } catch {
      return reject(new AiException('AI_INPUT_INVALID'));
    }
    if (this.config.provider === 'disabled') return reject(new AiException('AI_DISABLED'), source);
    if (!this.dailyQuota) return;
    let status;
    try { status = await this.dailyQuota.status(request.userId); }
    catch { return; }
    if (status.limit !== null && status.remaining === 0) {
      this.observe(request.operation.feature, this.primaryName, 'quota_exceeded', 0);
      return reject(this.quotaExceeded(status.limit, new Date(status.resetsAt)), source);
    }
  }

  async generateStructured<TInput, TOutput>(request: AiRequest<TInput, TOutput>): Promise<{ data: TOutput; requestId: string }> {
    const startedAt = Date.now();
    this.assertRequestShape(request);
    const { userId, operation } = request;
    const logBase = this.logBase(userId, operation);
    let prompt: AiPrompt;
    let schema: Record<string, unknown>;
    let source: Record<string, string> | undefined;
    try {
      ({ prompt, schema, source } = this.prepare(request));
    } catch {
      // createLog đã ghi Logger; lỗi log REJECTED không được che lỗi từ chối gốc.
      await this.createLog({ ...logBase, status: 'REJECTED', errorCode: 'AI_INPUT_INVALID', finishedAt: new Date(), durationMs: Date.now() - startedAt }).catch(() => undefined);
      throw new AiException('AI_INPUT_INVALID');
    }
    let rejection: AiException | undefined;
    /** Đã trừ một lượt trong ngày — phải trả lại nếu yêu cầu dừng trước khi tới nhà cung cấp */
    let consumed = false;
    if (this.config.provider === 'disabled') rejection = new AiException('AI_DISABLED');
    else {
      try {
        const count = await this.quota.increment(`ai:user:${userId}`, this.config.rateTtlMs, this.config.rateLimit, 0, 'ai');
        if (count.totalHits > this.config.rateLimit) {
          // Nói rõ hạn mức để người dùng biết vì sao bị chặn và khi nào dùng lại được
          const windowText = this.config.rateTtlMs % 60_000 === 0 ? `${this.config.rateTtlMs / 60_000} phút` : `${Math.ceil(this.config.rateTtlMs / 1000)} giây`;
          rejection = new AiException(
            'AI_RATE_LIMITED',
            count.timeToExpire,
            `Bạn đã dùng hết ${this.config.rateLimit} lượt AI trong ${windowText}. Vui lòng thử lại sau ${Math.max(1, count.timeToExpire)} giây.`,
          );
          this.observe(operation.feature, this.primaryName, 'rate_limited', 0);
        }
      } catch { rejection = new AiException('AI_PROVIDER_UNAVAILABLE'); }
      if (!rejection && this.dailyQuota) {
        // NC-D4: lỗi đếm (không bao giờ xảy ra với dự phòng bộ nhớ) không được chặn người dùng
        const daily = await this.dailyQuota.consume(userId).catch(() => undefined);
        if (daily && !daily.allowed) {
          rejection = this.quotaExceeded(daily.limit, daily.resetsAt);
          this.observe(operation.feature, this.primaryName, 'quota_exceeded', 0);
        } else if (daily) consumed = true;
      }
    }
    if (rejection) {
      await this.createLog({ ...logBase, source, status: 'REJECTED', errorCode: rejection.code, finishedAt: new Date(), durationMs: Date.now() - startedAt }).catch(() => undefined);
      throw rejection;
    }

    let log: { id: bigint };
    try {
      log = await this.createLog({ ...logBase, source, status: 'STARTED' });
    } catch (error) {
      if (consumed) await this.dailyQuota?.refund(userId);
      throw error;
    }
    // Chuỗi thử theo thứ tự ưu tiên; model đang tạm nghỉ đứng sau cùng thay vì bị bỏ hẳn
    const { chain, resting } = await this.modelChain();
    // Thao tác có đầu ra dài được xin thêm thời gian cho mỗi model: không vì trả lời dài mà bị coi là model chậm
    const perModelMs = Math.max(this.config.attemptTimeoutMs, operation.attemptTimeoutMs ?? 0);
    // Thao tác tự xin ngân sách lớn → hạn chót chung đủ cho model đầu dùng trọn ngân sách đó mà vẫn còn chỗ
    // cho một model dự phòng. Thao tác không xin thì giữ đúng AI_TIMEOUT_MS.
    const requestedMs = operation.attemptTimeoutMs
      ? operation.attemptTimeoutMs + (chain.length > 1 ? FALLBACK_RESERVE_MS : 0)
      : 0;
    const totalMs = Math.min(MAX_REQUEST_MS, Math.max(this.config.timeoutMs, requestedMs));
    const controller = new AbortController();
    const deadline = Date.now() + totalMs;
    const timer = setTimeout(() => controller.abort(), totalMs);
    let attemptCount = 0;
    let index = 0;
    let attemptsOnModel = 0;
    /** Mắt xích của lần gọi gần nhất đã thực sự gửi đi — ghi vào log (không phải mắt xích định chuyển sang) */
    let called = chain[0];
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
        attemptsOnModel++;
        const entry = chain[index];
        const { model } = entry;
        called = entry;
        const next = chain[index + 1];
        const hasNext = next !== undefined;
        // Ngân sách thời gian riêng cho model này khi còn model dự phòng phía sau: model chậm không được
        // ăn hết hạn chót chung, người dùng không phải chờ. Model cuối dùng toàn bộ thời gian còn lại.
        const attempt = new AbortController();
        const forwardAbort = () => attempt.abort();
        controller.signal.addEventListener('abort', forwardAbort, { once: true });
        const budgetMs = hasNext ? Math.min(perModelMs, deadline - Date.now()) : deadline - Date.now();
        const attemptTimer = setTimeout(() => attempt.abort(), Math.max(1, budgetMs));
        const callStartedAt = Date.now();
        let result;
        try {
          result = await entry.provider.generate({
            prompt: { system: prompt.system, user: prompt.user },
            outputSchema: schema,
            model,
            maxOutputTokens: this.config.maxOutputTokens,
            temperature: operation.temperature,
            signal: attempt.signal,
          });
          trackUsage(result.usage, result.resolvedModel);
          // Model vừa trả lời kịp → không còn lý do để tạm nghỉ (chỉ xóa khi đang nghỉ: tránh một lệnh Redis mỗi lần gọi)
          if (resting.has(entry.cooldownName)) await this.clearCooldown(entry.cooldownName);
        } catch (error) {
          trackUsage(error instanceof AiProviderError ? error.usage : undefined, error instanceof AiProviderError ? error.resolvedModel : undefined);
          const elapsed = Date.now() - callStartedAt;
          if (attempt.signal.aborted) this.observe(operation.feature, entry.providerName, 'timeout', elapsed);
          else this.observe(operation.feature, entry.providerName, error instanceof AiProviderError && error.httpStatus === 429 ? 'rate_limited' : 'error', elapsed);
          if (controller.signal.aborted || Date.now() >= deadline) throw new AiException('AI_TIMEOUT');
          if (attempt.signal.aborted && hasNext) {
            await this.coolDown(entry.cooldownName, SLOW_MODEL_COOLDOWN_MS);
            this.logger.warn(`AI_MODEL_SLOW requestId=${log.id} provider=${entry.providerName} model=${model} budgetMs=${budgetMs} to=${next.model}`);
            index++;
            attemptsOnModel = 0;
            continue;
          }
          if (!(error instanceof AiProviderError)) throw new AiException('AI_PROVIDER_UNAVAILABLE');
          if (error.kind === 'invalid_output') throw new AiException('AI_INVALID_OUTPUT');
          // Bị bộ lọc an toàn chặn: model / nhà cung cấp khác cũng sẽ chặn nội dung này → báo ngay, không tốn thêm lượt
          if (error.kind === 'blocked') throw new AiException('AI_CONTENT_BLOCKED');
          // Quá tải tạm thời (5xx, "high demand") ở lần đầu trên model này: thường hết sau một giây — thử lại chính
          // model đó thay vì cho nó nghỉ và dồn sang model dự phòng (đo thực tế: ~1/8 lần gọi gặp 503 lẻ tẻ)
          if (
            error.retryable && (error.httpStatus ?? 0) >= 500 && attemptsOnModel === 1 &&
            deadline - Date.now() > OVERLOAD_RETRY_MS + 5_000
          ) {
            this.logger.warn(`AI_MODEL_OVERLOADED requestId=${log.id} provider=${entry.providerName} model=${model} retry=same`);
            await delay(OVERLOAD_RETRY_MS, undefined, { signal: controller.signal });
            continue;
          }
          // Hết quota / vẫn quá tải / model không dùng được → chuyển ngay sang mắt xích kế tiếp (model dự phòng,
          // rồi nhà cung cấp phụ) thay vì thử lại model cũ
          if (error.retryable) await this.coolDown(entry.cooldownName, error.retryAfterMs);
          else if (error.httpStatus === 403 || error.httpStatus === 404 || error.httpStatus === 401) {
            this.logger.warn(`AI_MODEL_UNUSABLE requestId=${log.id} provider=${entry.providerName} model=${model} httpStatus=${error.httpStatus}`);
            await this.coolDown(entry.cooldownName, UNUSABLE_MODEL_COOLDOWN_MS);
          }
          if (hasNext) {
            const switching = next.providerName !== entry.providerName;
            this.logger.warn(
              `${switching ? 'AI_PROVIDER_FALLBACK' : 'AI_MODEL_FALLBACK'} requestId=${log.id} from=${entry.providerName}:${model} to=${next.providerName}:${next.model}`,
            );
            index++;
            attemptsOnModel = 0;
            continue;
          }
          const waitMs = Math.max(500 * attemptCount, error.retryAfterMs ?? 0);
          if (!error.retryable || attemptsOnModel > this.config.maxRetries || waitMs >= deadline - Date.now()) {
            throw new AiException('AI_PROVIDER_UNAVAILABLE');
          }
          await delay(waitMs, undefined, { signal: controller.signal });
          continue;
        } finally {
          clearTimeout(attemptTimer);
          controller.signal.removeEventListener('abort', forwardAbort);
        }
        if (controller.signal.aborted || Date.now() >= deadline) {
          this.observe(operation.feature, entry.providerName, 'timeout', Date.now() - callStartedAt);
          throw new AiException('AI_TIMEOUT');
        }
        let outputStage = 'size';
        try {
          if (typeof result.text !== 'string' || Buffer.byteLength(result.text, 'utf8') > AI_RESPONSE_MAX_BYTES) throw new Error();
          outputStage = 'json';
          const parsed: unknown = JSON.parse(result.text.trim());
          outputStage = 'validation';
          data = operation.validateOutput(parsed);
          if (data === undefined) throw new Error();
        } catch {
          this.observe(operation.feature, entry.providerName, 'error', Date.now() - callStartedAt);
          this.logger.warn(`AI_INVALID_OUTPUT requestId=${log.id} feature=${operation.feature} stage=${outputStage}`);
          throw new AiException('AI_INVALID_OUTPUT');
        }
        this.observe(operation.feature, entry.providerName, 'success', Date.now() - callStartedAt);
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
          // Nhà cung cấp + model thực sự được dùng ở lần thử cuối (khác nhà cung cấp / model chính khi đã chuyển dự phòng)
          provider: called.providerName,
          ...(called.providerName === 'mock' ? {} : { model: called.model }),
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

  /**
   * Chuỗi thử cho một yêu cầu: model của nhà cung cấp chính theo thứ tự cấu hình, rồi model của nhà cung cấp phụ
   * (NC-D5). Mắt xích đang tạm nghỉ xếp sau cùng, cái sắp hết thời gian nghỉ đứng trước (nhiều khả năng dùng lại được
   * nhất khi mọi mắt xích cùng nghỉ) — khi mọi model chính đang nghỉ, nhà cung cấp phụ được thử trước tiên.
   */
  private async modelChain(): Promise<{ chain: ChainEntry[]; resting: Set<string> }> {
    const primaryModels = this.config.models.length ? this.config.models : [this.config.model];
    const entries: ChainEntry[] = primaryModels.map((model) => ({
      provider: this.provider, providerName: this.primaryName, model, cooldownName: model,
    }));
    for (const model of this.fallback?.models ?? []) {
      entries.push({ provider: this.fallback!.provider, providerName: this.fallback!.name, model, cooldownName: `${this.fallback!.name}:${model}` });
    }
    const untilList = await Promise.all(entries.map((entry) => this.cooldownUntil(entry.cooldownName)));
    const now = Date.now();
    const until = new Map(entries.map((entry, i) => [entry, untilList[i]]));
    const of = (entry: ChainEntry) => until.get(entry) ?? 0;
    const ready = entries.filter((entry) => of(entry) <= now);
    const resting = entries.filter((entry) => of(entry) > now).sort((a, b) => of(a) - of(b));
    return { chain: [...ready, ...resting], resting: new Set(resting.map((entry) => entry.cooldownName)) };
  }

  /** Thời điểm model được dùng lại (0 = đang sẵn sàng). Lỗi đọc Redis → coi như sẵn sàng, không chặn yêu cầu */
  private async cooldownUntil(model: string): Promise<number> {
    if (!this.cache) {
      const until = this.localCooldown.get(model) ?? 0;
      if (until && until <= Date.now()) this.localCooldown.delete(model);
      return until;
    }
    const until = await this.cache.get<number>(COOLDOWN_KEY(model), { localTtlMs: COOLDOWN_LOCAL_TTL_MS }).catch(() => undefined);
    return typeof until === 'number' ? until : 0;
  }

  private async coolDown(model: string, retryAfterMs?: number) {
    const ms = Math.min(Math.max(retryAfterMs ?? MODEL_COOLDOWN_MS, 1_000), 3_600_000);
    const until = Date.now() + ms;
    if (!this.cache) {
      this.localCooldown.set(model, until);
      return;
    }
    await this.cache.set(COOLDOWN_KEY(model), until, ms, { localTtlMs: COOLDOWN_LOCAL_TTL_MS }).catch(() => undefined);
  }

  private async clearCooldown(model: string) {
    if (!this.cache) {
      this.localCooldown.delete(model);
      return;
    }
    await this.cache.del(COOLDOWN_KEY(model)).catch(() => undefined);
  }

  private async createLog(data: Prisma.AiRequestLogUncheckedCreateInput) {
    try { return await this.prisma.aiRequestLog.create({ data, select: { id: true } }); }
    catch {
      this.logger.error('AI_LOG_UNAVAILABLE');
      throw new AiException('AI_LOG_UNAVAILABLE');
    }
  }
}
