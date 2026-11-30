import { describe, it, expect } from 'vitest';
import { describeEnvValue, validateEnvironment } from './env.validation.js';
import { readAiConfig } from './ai.config.js';

describe('AI config', () => {
  it('is disabled by default and never requires an API key', () => {
    expect(readAiConfig({})).toMatchObject({ provider: 'disabled', timeoutMs: 45000, attemptTimeoutMs: 15000, maxRetries: 1, rateLimit: 5 });
  });
  it.each(['AI_TIMEOUT_MS', 'AI_MAX_RETRIES', 'AI_RATE_LIMIT', 'AI_RATE_TTL_MS', 'AI_MAX_INPUT_CHARS', 'AI_MAX_OUTPUT_TOKENS'])('rejects non-integer %s without echoing it', (key) => {
    for (const value of ['10ms', '1.5', '', '-1', 'secret-value']) {
      expect(() => readAiConfig({ [key]: value })).toThrow(key);
      expect(() => readAiConfig({ [key]: value })).not.toThrow(value === '' ? /^$/ : new RegExp(value.replace('.', '\\.')));
    }
  });
  it('enforces upper limits and disallows mock in production', () => {
    expect(() => readAiConfig({ AI_TIMEOUT_MS: 90001 })).toThrow('AI_TIMEOUT_MS');
    expect(() => readAiConfig({ AI_MAX_RETRIES: 3 })).toThrow('AI_MAX_RETRIES');
    expect(() => readAiConfig({ NODE_ENV: 'production', AI_PROVIDER: 'mock' })).toThrow('production');
  });
  it('validates Gemini key/model and masks secrets through startup validation', () => {
    expect(() => readAiConfig({ AI_PROVIDER: 'gemini' })).toThrow('AI_API_KEY');
    expect(() => readAiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'secret-value', AI_MODEL: '../invalid?key=x' })).toThrow('AI_MODEL');
    expect(() => validateEnvironment({ AI_PROVIDER: 'gemini', AI_API_KEY: 'secret-value' })).not.toThrow(/secret-value/);
    expect(readAiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'test', AI_MODEL: 'test-model' })).toMatchObject({ provider: 'gemini', model: 'test-model' });
    expect(readAiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'test', AI_MODEL: 'a', AI_FALLBACK_MODELS: 'b, a, c' }).models).toEqual(['a', 'b', 'c']);
    expect(() => readAiConfig({ AI_PROVIDER: 'gemini', AI_API_KEY: 'test', AI_MODEL: 'a', AI_FALLBACK_MODELS: 'b, ../x' })).toThrow('AI_FALLBACK_MODELS');
  });
});

describe('Environment Validation', () => {
  it('should pass with default/valid configuration', () => {
    const config = {
      NODE_ENV: 'development',
      PORT: '5000',
      JWT_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
      JWT_REFRESH_SECRET: 'classroom_hub_test_refresh_secret_key_minimum_32_chars',
      DATABASE_URL: 'postgresql://postgres:x@localhost:5432/classroom_hub',
      DB_STATEMENT_TIMEOUT_MS: '15000',
      DB_SSL: 'false',
    };

    const result = validateEnvironment(config);
    expect(result.PORT).toBe(5000);
    expect(result.DB_STATEMENT_TIMEOUT_MS).toBe(15000);
    expect(result.DB_CONNECTION_TIMEOUT_MS).toBe(10000);
    expect(result.DB_SSL).toBe(false);
    expect(result.NODE_ENV).toBe('development');
    expect(result.JWT_SECRET).toBe('classroom_hub_test_jwt_secret_key_minimum_32_chars');
  });

  it('should throw an error if JWT_SECRET is missing', () => {
    const invalidConfig = {
      PORT: '5000',
    };

    expect(() => validateEnvironment(invalidConfig)).toThrow(
      /LỖI CẤU HÌNH BIẾN MÔI TRƯỜNG/,
    );
  });

  it('should throw an error if JWT_REFRESH_SECRET is missing (no hardcoded default)', () => {
    expect(() =>
      validateEnvironment({
        JWT_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
      }),
    ).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('should throw an error if JWT_SECRET is shorter than 32 characters', () => {
    expect(() =>
      validateEnvironment({
        JWT_SECRET: 'short',
        JWT_REFRESH_SECRET: 'classroom_hub_test_refresh_secret_key_minimum_32_chars',
      }),
    ).toThrow(/JWT_SECRET/);
  });

  it('should throw an error if JWT_REFRESH_SECRET equals JWT_SECRET', () => {
    expect(() =>
      validateEnvironment({
        JWT_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
        JWT_REFRESH_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
      }),
    ).toThrow(/phải khác JWT_SECRET/);
  });

  it('should throw an error if PORT is out of valid range', () => {
    const invalidConfig = {
      PORT: '999999', // Port lớn hơn 65535
    };

    expect(() => validateEnvironment(invalidConfig)).toThrow(
      /LỖI CẤU HÌNH BIẾN MÔI TRƯỜNG/,
    );
  });

  it('should throw an error if NODE_ENV is invalid', () => {
    const invalidConfig = {
      NODE_ENV: 'invalid_env_name',
    };

    expect(() => validateEnvironment(invalidConfig)).toThrow(
      /LỖI CẤU HÌNH BIẾN MÔI TRƯỜNG/,
    );
  });
});

describe('describeEnvValue — không lộ bí mật trong log lỗi cấu hình', () => {
  it('ẩn giá trị của biến chứa bí mật', () => {
    expect(describeEnvValue('JWT_SECRET', 'short')).toBe('(ẩn, dài 5 ký tự)');
    expect(describeEnvValue('DATABASE_URL', 'postgres://u:p@h/db')).not.toContain('p@h');
    expect(describeEnvValue('RESEND_API_KEY', 're_123')).not.toContain('re_123');
  });

  it('vẫn in giá trị của biến thường để dễ sửa', () => {
    expect(describeEnvValue('PORT', 'abc')).toBe('"abc"');
    expect(describeEnvValue('NODE_ENV', '')).toBe('(trống)');
  });

  it('thông báo lỗi khi JWT_SECRET quá ngắn không chứa giá trị bí mật', () => {
    let message = '';
    try {
      validateEnvironment({
        JWT_SECRET: 'leaked-secret',
        JWT_REFRESH_SECRET: 'x'.repeat(40),
      });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/JWT_SECRET/);
    expect(message).not.toContain('leaked-secret');
  });
});

describe('Environment Validation – platform upgrades (NC-A1, A3, A6)', () => {
  const base = {
    JWT_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
    JWT_REFRESH_SECRET: 'classroom_hub_test_refresh_secret_key_minimum_32_chars',
  };

  it('applies defaults and converts types for the new variables', () => {
    const result = validateEnvironment({ ...base, JOB_WORKER_ENABLED: 'false', SENTRY_TRACES_SAMPLE_RATE: '0.2' });
    expect(result).toMatchObject({
      DB_SLOW_QUERY_MS: 500,
      JOB_WORKER_ENABLED: false,
      JOB_STALE_AFTER_MS: 600000,
      JOB_RETENTION_DAYS: 14,
      SENTRY_TRACES_SAMPLE_RATE: 0.2,
    });
    expect(validateEnvironment(base).JOB_WORKER_ENABLED).toBeUndefined();
  });

  it.each([
    ['JOB_WORKER_QUEUES', 'ai,unknown'],
    ['JOB_CONCURRENCY', 'ai:2'],
    ['LOG_LEVEL', 'loud'],
    ['LOG_FORMAT', 'xml'],
    ['SENTRY_TRACES_SAMPLE_RATE', '2'],
    ['DB_SLOW_QUERY_MS', '-1'],
  ])('rejects invalid %s', (key, value) => {
    expect(() => validateEnvironment({ ...base, [key]: value })).toThrow(key);
  });

  it('never echoes METRICS_TOKEN / SENTRY_DSN values in errors', () => {
    expect(() => validateEnvironment({ ...base, METRICS_TOKEN: 'short-tok' })).toThrow(/METRICS_TOKEN[\s\S]*ẩn/);
    expect(describeEnvValue('SENTRY_DSN', 'https://abc@o1.ingest.sentry.io/1')).toBe('(ẩn, dài 33 ký tự)');
  });
});
