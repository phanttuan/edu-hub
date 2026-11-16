import { setTimeout as delay } from 'node:timers/promises';
import { AiProviderError, type AiProvider, type AiProviderRequest, type AiProviderResponse } from './ai-provider.interface.js';

export type MockAiStep = AiProviderResponse | AiProviderError | { delayMs: number; response: AiProviderResponse };

export class MockAiProvider implements AiProvider {
  private index = 0;
  constructor(private readonly steps: readonly MockAiStep[] = [{ text: '{"mock":true}', resolvedModel: 'mock' }]) {}

  async generate(request: AiProviderRequest): Promise<AiProviderResponse> {
    request.signal.throwIfAborted();
    const step = this.steps[Math.min(this.index++, this.steps.length - 1)];
    if (!step) throw new AiProviderError('unavailable');
    if (step instanceof AiProviderError) throw step;
    if ('delayMs' in step) {
      await delay(step.delayMs, undefined, { signal: request.signal });
      return step.response;
    }
    return step;
  }
}
