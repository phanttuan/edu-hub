import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { AiService } from './ai.service.js';
import { readAiConfig } from '../../config/ai.config.js';
import { RedisThrottlerStorage } from '../../common/redis/redis-throttler.storage.js';
import type { PrismaService } from '../../database/prisma.service.js';
import type { Metrics } from '../../common/observability/metrics.js';
import type { AiOperation } from './ai.types.js';
import { MockAiProvider } from './providers/mock-ai.provider.js';
import { AiProviderError, type AiProvider, type AiProviderBinding } from './providers/ai-provider.interface.js';
import { OpenAiCompatibleProvider } from './providers/openai-compatible.provider.js';
import { AiQuotaService } from './ai-quota.service.js';

const operation: AiOperation<string, { title: string }> = {
  feature: 'AI_1', promptVersion: 'test.v1',
  outputSchema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] },
  validateInput(input) { if (!input.trim()) throw new Error('empty'); },
  render(input) { return { system: 'Return JSON', user: input }; },
  validateOutput(value) {
    if (!value || typeof value !== 'object' || typeof (value as { title?: unknown }).title !== 'string') throw new Error('bad');
    return { title: (value as { title: string }).title };
  },
};
const success = { text: '{"title":"Bài học"}', usage: { inputTokens: 10, outputTokens: 5 } };
const quota429 = () => new AiProviderError('unavailable', true, undefined, undefined, undefined, 429);

function setup(options: {
  env?: Record<string, unknown>;
  primary?: AiProvider;
  fallback?: AiProviderBinding | null;
  role?: string;
  quota?: boolean;
} = {}) {
  const config = readAiConfig({ AI_PROVIDER: 'mock', AI_MODEL: 'strong-model', AI_FALLBACK_MODELS: 'light-model', ...options.env });
  const log = { create: vi.fn().mockResolvedValue({ id: 42n }), update: vi.fn().mockResolvedValue({}) };
  const prisma = { aiRequestLog: log, user: { findUnique: vi.fn().mockResolvedValue({ role: options.role ?? 'TEACHER' }) } } as unknown as PrismaService;
  const metrics = { observeAiRequest: vi.fn(), observeJob: vi.fn() };
  const daily = options.quota === false ? undefined : new AiQuotaService(config, prisma, null);
  const primary = options.primary ?? new MockAiProvider([success]);
  const service = new AiService(
    config, primary, prisma, new RedisThrottlerStorage(null, `t${Math.random()}:`), undefined,
    options.fallback ?? null, daily, metrics as unknown as Metrics,
  );
  const request = { userId: 1n, operation, input: 'nội dung', source: { courseId: '2' } };
  return { service, log, metrics, daily, request, primary };
}

afterEach(() => vi.restoreAllMocks());

describe('AiService — second provider (NC-D5)', () => {
  it('switches to the fallback provider only after every primary model fails transiently, logging the real provider', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      model: 'gpt-x', choices: [{ finish_reason: 'stop', message: { content: '{"title":"Dự phòng"}' } }], usage: { prompt_tokens: 3, completion_tokens: 2 },
    }));
    const fallback: AiProviderBinding = {
      name: 'openai-compatible', models: ['gpt-x'],
      provider: new OpenAiCompatibleProvider({ apiKey: 'k', baseUrl: 'https://api.test/v1', jsonMode: 'json_schema' }, fetcher),
    };
    const s = setup({ primary: new MockAiProvider([quota429(), quota429()]), fallback });
    await expect(s.service.generateStructured(s.request)).resolves.toMatchObject({ data: { title: 'Dự phòng' } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(s.log.create.mock.calls[0][0].data).toMatchObject({ provider: 'mock', status: 'STARTED' });
    expect(s.log.update.mock.calls[0][0].data).toMatchObject({ status: 'SUCCESS', provider: 'openai-compatible', model: 'gpt-x', resolvedModel: 'gpt-x', attemptCount: 3 });
    // Mỗi lượt gọi nhà cung cấp một chỉ số, kèm nhà cung cấp thật
    expect(s.metrics.observeAiRequest.mock.calls.map(([feature, provider, outcome]) => [feature, provider, outcome])).toEqual([
      ['AI_1', 'mock', 'rate_limited'], ['AI_1', 'mock', 'rate_limited'], ['AI_1', 'openai-compatible', 'success'],
    ]);
  });

  it('does not use the fallback for content or input errors', async () => {
    const fallbackProvider = new MockAiProvider([success]);
    const generate = vi.spyOn(fallbackProvider, 'generate');
    const fallback = { name: 'openai-compatible', models: ['gpt-x'], provider: fallbackProvider };
    const blocked = setup({ primary: new MockAiProvider([new AiProviderError('blocked')]), fallback });
    await expect(blocked.service.generateStructured(blocked.request)).rejects.toMatchObject({ code: 'AI_CONTENT_BLOCKED' });
    const invalid = setup({ primary: new MockAiProvider([new AiProviderError('invalid_output')]), fallback });
    await expect(invalid.service.generateStructured(invalid.request)).rejects.toMatchObject({ code: 'AI_INVALID_OUTPUT' });
    const input = setup({ fallback });
    await expect(input.service.generateStructured({ ...input.request, input: ' ' })).rejects.toMatchObject({ code: 'AI_INPUT_INVALID' });
    expect(generate).not.toHaveBeenCalled();
  });

  it('wires and validates the fallback configuration', () => {
    expect(readAiConfig({}).fallback).toBeNull();
    expect(readAiConfig({ AI_FALLBACK_PROVIDER: 'openai-compatible', AI_FALLBACK_BASE_URL: 'https://api.groq.com/openai/v1/', AI_FALLBACK_MODEL: 'llama-3.3-70b-versatile', AI_FALLBACK_API_KEY: ' k ' }).fallback)
      .toEqual({ provider: 'openai-compatible', apiKey: 'k', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', jsonMode: 'json_schema' });
    expect(() => readAiConfig({ AI_FALLBACK_PROVIDER: 'other' })).toThrow('AI_FALLBACK_PROVIDER');
    expect(() => readAiConfig({ AI_FALLBACK_PROVIDER: 'openai-compatible', AI_FALLBACK_BASE_URL: 'ftp://x', AI_FALLBACK_MODEL: 'm' })).toThrow('AI_FALLBACK_BASE_URL');
    expect(() => readAiConfig({ AI_FALLBACK_PROVIDER: 'openai-compatible', AI_FALLBACK_BASE_URL: 'https://u:p@x.test/v1', AI_FALLBACK_MODEL: 'm' })).toThrow('AI_FALLBACK_BASE_URL');
    expect(() => readAiConfig({ AI_FALLBACK_PROVIDER: 'openai-compatible', AI_FALLBACK_BASE_URL: 'https://x.test/v1', AI_FALLBACK_MODEL: '../m' })).toThrow('AI_FALLBACK_MODEL');
    expect(() => readAiConfig({ AI_FALLBACK_PROVIDER: 'openai-compatible', AI_FALLBACK_BASE_URL: 'https://x.test/v1', AI_FALLBACK_MODEL: 'm', AI_FALLBACK_JSON_MODE: 'xml' })).toThrow('AI_FALLBACK_JSON_MODE');
  });
});

describe('AiService — daily quota (NC-D4)', () => {
  it('charges one request per provider call and refuses with a Vietnamese 429 naming the reset time', async () => {
    const s = setup({ env: { AI_DAILY_QUOTA_TEACHER: 1, AI_RATE_LIMIT: 100 } });
    await s.service.generateStructured(s.request);
    const error = await s.service.generateStructured(s.request).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'AI_QUOTA_EXCEEDED', status: 429 });
    expect((error as { message: string }).message).toMatch(/^Bạn đã dùng hết 1 lượt AI hôm nay\. Lượt dùng được làm mới lúc 00:00 ngày \d{2}\/\d{2}\/\d{4} \(giờ Việt Nam\)\.$/);
    expect(Number((error as { getResponse(): { errors: { retryAfterSeconds: string } } }).getResponse().errors.retryAfterSeconds)).toBeGreaterThan(0);
    expect(s.log.create.mock.calls[1][0].data).toMatchObject({ status: 'REJECTED', errorCode: 'AI_QUOTA_EXCEEDED' });
    expect(s.metrics.observeAiRequest).toHaveBeenLastCalledWith('AI_1', 'mock', 'quota_exceeded', 0);
  });

  it('does not charge input errors, disabled AI or a failed log write', async () => {
    const s = setup({ env: { AI_DAILY_QUOTA_TEACHER: 1 } });
    await expect(s.service.generateStructured({ ...s.request, input: ' ' })).rejects.toMatchObject({ code: 'AI_INPUT_INVALID' });
    s.log.create.mockRejectedValueOnce(new Error('db down'));
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await expect(s.service.generateStructured(s.request)).rejects.toMatchObject({ code: 'AI_LOG_UNAVAILABLE' });
    await expect(s.daily!.status(1n)).resolves.toMatchObject({ used: 0, remaining: 1 });
    await expect(s.service.generateStructured(s.request)).resolves.toBeDefined();
    await expect(s.daily!.status(1n)).resolves.toMatchObject({ used: 1, remaining: 0 });
  });

  it('preflight rejects disabled AI, invalid input and an exhausted quota without charging', async () => {
    const s = setup({ env: { AI_DAILY_QUOTA_TEACHER: 1 } });
    await expect(s.service.preflight(s.request)).resolves.toBeUndefined();
    await expect(s.service.preflight({ ...s.request, input: ' ' })).rejects.toMatchObject({ code: 'AI_INPUT_INVALID' });
    // Đầu vào chỉ có trong việc nền → bỏ qua kiểm tra đầu vào
    await expect(s.service.preflight({ ...s.request, input: ' ' }, { validateInput: false })).resolves.toBeUndefined();
    await expect(s.daily!.status(1n)).resolves.toMatchObject({ used: 0 });
    await s.service.generateStructured(s.request);
    await expect(s.service.preflight(s.request)).rejects.toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });

    const disabled = setup({ env: { AI_PROVIDER: 'disabled' } });
    await expect(disabled.service.preflight(disabled.request, { validateInput: false })).rejects.toMatchObject({ code: 'AI_DISABLED' });
    expect(disabled.log.create.mock.calls[0][0].data).toMatchObject({ status: 'REJECTED', errorCode: 'AI_DISABLED', source: { courseId: '2' } });
  });

  it('keeps admins unlimited by default and works without the quota service', async () => {
    const admin = setup({ role: 'ADMIN', env: { AI_RATE_LIMIT: 100 } });
    for (let i = 0; i < 3; i++) await admin.service.generateStructured(admin.request);
    await expect(admin.daily!.status(1n)).resolves.toMatchObject({ limit: null, used: 3 });
    const none = setup({ quota: false });
    await expect(none.service.preflight(none.request)).resolves.toBeUndefined();
  });
});
