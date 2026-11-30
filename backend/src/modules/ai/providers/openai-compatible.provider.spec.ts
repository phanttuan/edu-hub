import { describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { OpenAiCompatibleProvider } from './openai-compatible.provider.js';
import { AI_RESPONSE_MAX_BYTES, type AiProviderRequest } from './ai-provider.interface.js';

const request = (signal = new AbortController().signal): AiProviderRequest => ({
  prompt: { system: 'JSON only', user: 'untrusted data' }, model: 'meta-llama/llama-3.3-70b:free',
  outputSchema: { type: 'object', properties: { ok: { type: 'boolean' } } }, maxOutputTokens: 100, signal,
});
const body = {
  model: 'llama-3.3-70b-versatile',
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{"ok":true}' } }],
  usage: { prompt_tokens: 12, completion_tokens: 3 },
};
const config = { apiKey: 'secret-key', baseUrl: 'https://api.example.test/v1', jsonMode: 'json_schema' as const };

describe('OpenAiCompatibleProvider (NC-D5)', () => {
  it('posts a chat completion with JSON schema output and maps usage / resolved model', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(body));
    const result = await new OpenAiCompatibleProvider(config, fetcher).generate(request());
    expect(result).toEqual({ text: '{"ok":true}', resolvedModel: 'llama-3.3-70b-versatile', usage: { inputTokens: 12, outputTokens: 3 } });
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe('https://api.example.test/v1/chat/completions');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer secret-key' });
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(init?.body as string)).toEqual({
      model: 'meta-llama/llama-3.3-70b:free',
      messages: [{ role: 'system', content: 'JSON only' }, { role: 'user', content: 'untrusted data' }],
      n: 1, max_tokens: 100,
      response_format: { type: 'json_schema', json_schema: { name: 'output', schema: request().outputSchema, strict: false } },
    });
  });

  it('works without an API key (local Ollama) and puts the schema into the prompt in json_object mode', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
      ...body, choices: [{ finish_reason: 'stop', message: { content: '```json\n{"ok":true}\n```' } }],
    }));
    const provider = new OpenAiCompatibleProvider({ apiKey: '', baseUrl: 'http://localhost:11434/v1', jsonMode: 'json_object' }, fetcher);
    await expect(provider.generate({ ...request(), temperature: 0.3 })).resolves.toMatchObject({ text: '{"ok":true}' });
    const init = fetcher.mock.calls[0][1];
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
    const sent = JSON.parse(init?.body as string);
    expect(sent.response_format).toEqual({ type: 'json_object' });
    expect(sent.temperature).toBe(0.3);
    expect(sent.messages[0].content).toContain('"properties":{"ok":{"type":"boolean"}}');
  });

  it('maps quota / overload / timeout statuses to retryable errors with Retry-After, and others to permanent ones', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      for (const [status, retryable] of [[429, true], [503, true], [408, true], [401, false], [404, false]] as const) {
        const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
          Response.json({ error: { message: 'secret upstream detail about the model', code: 'x' } }, { status, headers: { 'retry-after': '7' } }),
        );
        await expect(new OpenAiCompatibleProvider(config, fetcher).generate(request()))
          .rejects.toMatchObject({ kind: 'unavailable', retryable, httpStatus: status, retryAfterMs: 7000 });
      }
      expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
    } finally { warn.mockRestore(); }
  });

  it('reports filtered content as blocked, truncated or empty output as invalid', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const reply = (choice: unknown, status = 200) =>
        new OpenAiCompatibleProvider(config, vi.fn<typeof fetch>().mockResolvedValue(Response.json(status === 200 ? { ...body, choices: [choice] } : choice, { status }))).generate(request());
      await expect(reply({ finish_reason: 'content_filter', message: { content: null } })).rejects.toMatchObject({ kind: 'blocked' });
      await expect(reply({ finish_reason: 'stop', message: { content: null, refusal: 'Không thể giúp' } })).rejects.toMatchObject({ kind: 'blocked' });
      await expect(reply({ error: { code: 'content_filter', message: 'The prompt was filtered' } }, 400)).rejects.toMatchObject({ kind: 'blocked' });
      await expect(reply({ finish_reason: 'length', message: { content: '{"ok":' } })).rejects.toMatchObject({ kind: 'invalid_output', usage: { inputTokens: 12 } });
      await expect(reply({ finish_reason: 'stop', message: { content: '  ' } })).rejects.toMatchObject({ kind: 'invalid_output' });
    } finally { warn.mockRestore(); }
  });

  it('rejects oversized bodies, maps network errors and keeps the abort reason', async () => {
    const huge = new Response('x'.repeat(AI_RESPONSE_MAX_BYTES + 1));
    await expect(new OpenAiCompatibleProvider(config, vi.fn<typeof fetch>().mockResolvedValue(huge)).generate(request()))
      .rejects.toMatchObject({ kind: 'invalid_output' });
    await expect(new OpenAiCompatibleProvider(config, vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'))).generate(request()))
      .rejects.toMatchObject({ kind: 'unavailable', retryable: true });
    const controller = new AbortController();
    const reason = new Error('aborted');
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => { controller.abort(reason); throw new DOMException('aborted', 'AbortError'); });
    await expect(new OpenAiCompatibleProvider(config, fetcher).generate(request(controller.signal))).rejects.toBe(reason);
  });
});
