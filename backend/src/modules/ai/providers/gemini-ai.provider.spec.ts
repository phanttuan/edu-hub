import { describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { GeminiAiProvider } from './gemini-ai.provider.js';
import { AI_RESPONSE_MAX_BYTES, type AiProviderRequest } from './ai-provider.interface.js';

const request = (): AiProviderRequest => ({
  prompt: { system: 'JSON only', user: 'untrusted data' }, model: 'test-model',
  outputSchema: { type: 'object' }, maxOutputTokens: 100, signal: new AbortController().signal,
});
const body = { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"ok":true}' }] } }], usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4, thoughtsTokenCount: 2 }, modelVersion: 'test-version' };

describe('GeminiAiProvider', () => {
  it('classifies schema rejection without exposing upstream text or secrets', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ error: { message: 'Schema has too many states; secret upstream data' } }, { status: 400 }));
      await expect(new GeminiAiProvider('secret-key', fetcher).generate(request())).rejects.toMatchObject({ kind: 'unavailable', retryable: false });
      expect(warn).toHaveBeenCalledWith('GEMINI_REQUEST_FAILED httpStatus=400 reason=SCHEMA_TOO_COMPLEX');
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
    } finally { warn.mockRestore(); }
  });
  it('sends REST JSON schema/auth headers and maps usage including thinking tokens', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    const result = await new GeminiAiProvider('secret-key', fetcher).generate(request());
    expect(result).toEqual({ text: '{"ok":true}', resolvedModel: 'test-version', usage: { inputTokens: 8, outputTokens: 6 } });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent');
    expect(url).not.toContain('secret-key');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json', 'x-goog-api-key': 'secret-key' });
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(init?.body as string)).toEqual({
      systemInstruction: { parts: [{ text: 'JSON only' }] }, contents: [{ role: 'user', parts: [{ text: 'untrusted data' }] }],
      generationConfig: { candidateCount: 1, maxOutputTokens: 100, responseMimeType: 'application/json', responseJsonSchema: { type: 'object' } },
    });
  });

  it('sends temperature only when the operation sets one', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    await new GeminiAiProvider('key', fetcher).generate({ ...request(), temperature: 0.4 });
    expect(JSON.parse(fetcher.mock.calls[0][1]?.body as string).generationConfig.temperature).toBe(0.4);
  });

  it.each([
    [{ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }, 'blocked', 'GEMINI_CONTENT_BLOCKED reason=SAFETY'],
    [{ candidates: [{ finishReason: 'RECITATION', content: { parts: [] } }] }, 'blocked', 'GEMINI_CONTENT_BLOCKED reason=RECITATION'],
    [{ promptFeedback: { blockReason: 'BLOCKLIST' }, candidates: [] }, 'blocked', 'GEMINI_CONTENT_BLOCKED reason=PROMPT_BLOCKLIST'],
    [{ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"ok":' }] } }] }, 'invalid_output', 'GEMINI_UNUSABLE_OUTPUT finishReason=MAX_TOKENS candidates=1'],
  ])('classifies why a response cannot be used %#', async (response, kind, log) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(response));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({ kind });
    expect(warn).toHaveBeenCalledWith(log);
    warn.mockRestore();
  });

  it.each([400, 401, 403, 429, 500, 503])('maps HTTP %i without exposing response body', async (status) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('secret upstream body', { status, headers: { 'Retry-After': '2' } }));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({
      kind: 'unavailable', retryable: status === 429 || status >= 500, retryAfterMs: 2000, message: 'unavailable',
    });
    expect(warn).toHaveBeenCalledWith(`GEMINI_REQUEST_FAILED httpStatus=${status} reason=UNKNOWN`);
    warn.mockRestore();
  });

  it('honors date Retry-After and maps network errors', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 429, headers: { 'Retry-After': new Date(Date.now() + 30_000).toUTCString() } }));
    const error = await new GeminiAiProvider('key', fetcher).generate(request()).catch((e) => e);
    expect(error.retryAfterMs).toBeGreaterThan(28_000);
    fetcher.mockRejectedValue(new TypeError('private connection details'));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({ kind: 'unavailable', retryable: true, message: 'unavailable' });
  });

  // Bị bộ lọc an toàn chặn được báo riêng (kind=blocked); bị cắt vì hết token vẫn là đầu ra không dùng được
  it.each([['SAFETY', 'blocked'], ['MAX_TOKENS', 'invalid_output'], ['RECITATION', 'blocked']])('rejects finish reason %s as %s but keeps reported usage', async (finishReason, kind) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ...body, candidates: [{ ...body.candidates[0], finishReason }] }));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({ kind, retryable: false, usage: { inputTokens: 8, outputTokens: 6 } });
  });

  it.each([
    [{ promptFeedback: { blockReason: 'SAFETY' } }, 'blocked'],
    [{}, 'invalid_output'],
    [{ candidates: [{ finishReason: 'STOP', content: { parts: [{ functionCall: {} }] } }] }, 'invalid_output'],
  ])('rejects refusal and malformed envelopes %#', async (response, kind) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(response));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({ kind });
    warn.mockRestore();
  });

  it('keeps unknown usage undefined and excludes thought text', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true, text: 'private reasoning' }, { text: '{}' }] } }] }));
    expect(await new GeminiAiProvider('key', fetcher).generate(request())).toMatchObject({ text: '{}', usage: { inputTokens: undefined, outputTokens: undefined } });
  });

  it('rejects malformed JSON', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('not-json'));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({ kind: 'invalid_output' });
  });

  it('caps streaming body size without Content-Length and cancels the reader', async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(AI_RESPONSE_MAX_BYTES + 1)); }, cancel });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream));
    await expect(new GeminiAiProvider('key', fetcher).generate(request())).rejects.toMatchObject({ kind: 'invalid_output' });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('propagates abort before headers and while reading response body', async () => {
    for (const waitingForBody of [false, true]) {
      const controller = new AbortController();
      const fetcher = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
        if (waitingForBody) return new Response(new ReadableStream({ start(c) { init?.signal?.addEventListener('abort', () => c.error(controller.signal.reason), { once: true }); } }));
        return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(controller.signal.reason), { once: true }));
      });
      const result = new GeminiAiProvider('key', fetcher).generate({ ...request(), signal: controller.signal });
      controller.abort();
      await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    }
  });
});
