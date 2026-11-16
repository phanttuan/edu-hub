import { describe, expect, it } from 'vitest';
import { MockAiProvider } from './mock-ai.provider.js';
import { AiProviderError, type AiProviderRequest } from './ai-provider.interface.js';

const request = (signal = new AbortController().signal): AiProviderRequest => ({ prompt: { system: 'JSON', user: 'test' }, outputSchema: {}, model: 'mock', maxOutputTokens: 10, signal });

describe('MockAiProvider', () => {
  it('uses a deterministic default and a scripted sequence without network', async () => {
    expect(await new MockAiProvider().generate(request())).toMatchObject({ text: '{"mock":true}' });
    const mock = new MockAiProvider([new AiProviderError('unavailable', true), { text: 'not JSON' }, { text: '{"wrongSchema":true}' }]);
    await expect(mock.generate(request())).rejects.toMatchObject({ retryable: true });
    expect((await mock.generate(request())).text).toBe('not JSON');
    expect((await mock.generate(request())).text).toBe('{"wrongSchema":true}');
  });
  it('honors abort on a slow fixture', async () => {
    const controller = new AbortController();
    const pending = new MockAiProvider([{ delayMs: 5000, response: { text: '{}' } }]).generate(request(controller.signal));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
