import 'reflect-metadata';
import { Injectable, Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { AiModule } from './ai.module.js';
import { AiService } from './ai.service.js';
import { AI_PROVIDER } from './providers/ai-provider.interface.js';
import { MockAiProvider } from './providers/mock-ai.provider.js';
import { PrismaService } from '../../database/prisma.service.js';
import { REDIS_CLIENT } from '../../common/redis/redis.constants.js';

@Injectable()
class Consumer {
  constructor(@Inject(AiService) readonly ai: AiService) {}
}

describe('AiModule wiring', () => {
  it.each(['mock', 'disabled'])('injects an exported service with %s without DB/network', async (mode) => {
    const env: Record<string, string> = { AI_PROVIDER: mode };
    const log = { create: vi.fn().mockResolvedValue({ id: 9n }), update: vi.fn().mockResolvedValue({}) };
    const builder = Test.createTestingModule({ imports: [AiModule], providers: [Consumer] })
      .overrideProvider(ConfigService).useValue({ get: (key: string) => env[key] })
      .overrideProvider(PrismaService).useValue({ aiRequestLog: log })
      .overrideProvider(REDIS_CLIENT).useValue(null);
    if (mode === 'mock') builder.overrideProvider(AI_PROVIDER).useValue(new MockAiProvider([{ text: '{"ok":true}' }]));
    const module = await builder.compile();
    await module.init();
    try {
      const consumer = module.get(Consumer);
      const promise = consumer.ai.generateStructured({
        userId: 1n, input: 'text', operation: {
          feature: 'GV_2', promptVersion: 'test.v1', outputSchema: { type: 'object' },
          validateInput() {}, render: (input) => ({ system: 'JSON', user: input }),
          validateOutput: (value) => value,
        },
      });
      if (mode === 'mock') await expect(promise).resolves.toMatchObject({ data: { ok: true }, requestId: '9' });
      else await expect(promise).rejects.toMatchObject({ code: 'AI_DISABLED' });
    } finally { await module.close(); }
  });
});
