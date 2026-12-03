import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { Redis } from 'ioredis';
import { AI_CONFIG, readAiConfig, type AiConfig } from '../../config/ai.config.js';
import { DatabaseModule } from '../../database/database.module.js';
import { RedisModule } from '../../common/redis/redis.module.js';
import { DEFAULT_REDIS_KEY_PREFIX, REDIS_CLIENT } from '../../common/redis/redis.constants.js';
import { RedisThrottlerStorage } from '../../common/redis/redis-throttler.storage.js';
import { AiService, AI_THROTTLE } from './ai.service.js';
import { AiLogMaintenanceService } from './ai-log-maintenance.service.js';
import { AiQuotaService } from './ai-quota.service.js';
import { AiJobRunner } from './ai-job.helper.js';
import { AiController } from './ai.controller.js';
import { AI_FALLBACK_PROVIDER, AI_PROVIDER, type AiProviderBinding } from './providers/ai-provider.interface.js';
import { GeminiAiProvider } from './providers/gemini-ai.provider.js';
import { MockAiProvider } from './providers/mock-ai.provider.js';
import { OPENAI_COMPATIBLE_PROVIDER, OpenAiCompatibleProvider } from './providers/openai-compatible.provider.js';
import { AiException } from './ai.errors.js';

/** Mọi biến môi trường cấu hình AI — readAiConfig kiểm tra kiểu và giới hạn */
const AI_ENV_KEYS = [
  'NODE_ENV', 'AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL', 'AI_FALLBACK_MODELS', 'AI_TIMEOUT_MS', 'AI_ATTEMPT_TIMEOUT_MS', 'AI_MAX_RETRIES',
  'AI_RATE_LIMIT', 'AI_RATE_TTL_MS', 'AI_MAX_INPUT_CHARS', 'AI_MAX_OUTPUT_TOKENS', 'AI_LOG_RETENTION_DAYS',
  'AI_DAILY_QUOTA_TEACHER', 'AI_DAILY_QUOTA_ADMIN',
  'AI_FALLBACK_PROVIDER', 'AI_FALLBACK_API_KEY', 'AI_FALLBACK_BASE_URL', 'AI_FALLBACK_MODEL', 'AI_FALLBACK_JSON_MODE',
];

@Module({
  imports: [ConfigModule, DatabaseModule, RedisModule, JwtModule.register({})],
  controllers: [AiController],
  providers: [
    {
      provide: AI_CONFIG, inject: [ConfigService],
      useFactory: (config: ConfigService) => readAiConfig(Object.fromEntries(AI_ENV_KEYS.map((key) => [key, config.get(key)]))),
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
      // NC-D5: nhà cung cấp phụ (null khi không cấu hình hoặc AI đang tắt)
      provide: AI_FALLBACK_PROVIDER, inject: [AI_CONFIG],
      useFactory: (config: AiConfig): AiProviderBinding | null =>
        config.fallback && config.provider !== 'disabled'
          ? { name: OPENAI_COMPATIBLE_PROVIDER, provider: new OpenAiCompatibleProvider(config.fallback), models: [config.fallback.model] }
          : null,
    },
    {
      provide: AI_THROTTLE, inject: [REDIS_CLIENT, ConfigService],
      useFactory: (redis: Redis | null, config: ConfigService) =>
        new RedisThrottlerStorage(redis, config.get<string>('REDIS_KEY_PREFIX') || DEFAULT_REDIS_KEY_PREFIX),
    },
    AiService,
    AiQuotaService,
    AiJobRunner,
    AiLogMaintenanceService,
  ],
  exports: [AiService, AI_CONFIG, AiQuotaService, AiJobRunner],
})
export class AiModule {}
