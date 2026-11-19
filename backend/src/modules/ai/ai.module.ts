import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { AI_CONFIG, readAiConfig, type AiConfig } from '../../config/ai.config.js';
import { DatabaseModule } from '../../database/database.module.js';
import { RedisModule } from '../../common/redis/redis.module.js';
import { DEFAULT_REDIS_KEY_PREFIX, REDIS_CLIENT } from '../../common/redis/redis.constants.js';
import { RedisThrottlerStorage } from '../../common/redis/redis-throttler.storage.js';
import { AiService, AI_THROTTLE } from './ai.service.js';
import { AiLogMaintenanceService } from './ai-log-maintenance.service.js';
import { AI_PROVIDER } from './providers/ai-provider.interface.js';
import { GeminiAiProvider } from './providers/gemini-ai.provider.js';
import { MockAiProvider } from './providers/mock-ai.provider.js';
import { AiException } from './ai.errors.js';

@Module({
  imports: [ConfigModule, DatabaseModule, RedisModule],
  providers: [
    {
      provide: AI_CONFIG, inject: [ConfigService],
      useFactory: (config: ConfigService) => readAiConfig(Object.fromEntries([
        'NODE_ENV', 'AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODELS', 'AI_TIMEOUT_MS', 'AI_ATTEMPT_TIMEOUT_MS', 'AI_MAX_RETRIES',
        'AI_RATE_LIMIT', 'AI_RATE_TTL_MS', 'AI_MAX_INPUT_CHARS', 'AI_MAX_OUTPUT_TOKENS', 'AI_LOG_RETENTION_DAYS',
      ].map((key) => [key, config.get(key)]))),
    },
    {
      provide: AI_PROVIDER, inject: [AI_CONFIG],
      useFactory: (config: AiConfig) => {
        if (config.provider === 'gemini') return new GeminiAiProvider(config.apiKey);
        if (config.provider === 'mock') return new MockAiProvider();
        return { generate: async () => { throw new AiException('AI_DISABLED'); } };
      },
    },
    {
      provide: AI_THROTTLE, inject: [REDIS_CLIENT, ConfigService],
      useFactory: (redis: Redis | null, config: ConfigService) =>
        new RedisThrottlerStorage(redis, config.get<string>('REDIS_KEY_PREFIX') || DEFAULT_REDIS_KEY_PREFIX),
    },
    AiService,
    AiLogMaintenanceService,
  ],
  exports: [AiService, AI_CONFIG],
})
export class AiModule {}
