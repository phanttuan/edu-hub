import { describe, it, expect } from 'vitest';
import { validateEnvironment } from './env.validation.js';

describe('Environment Validation', () => {
  it('should pass with default/valid configuration', () => {
    const config = {
      NODE_ENV: 'development',
      PORT: '5000',
      JWT_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
      JWT_REFRESH_SECRET: 'classroom_hub_test_refresh_secret_key_minimum_32_chars',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USERNAME: 'postgres',
      DB_DATABASE: 'classroom_hub',
      DB_SSL: 'false',
    };

    const result = validateEnvironment(config);
    expect(result.PORT).toBe(5000);
    expect(result.DB_PORT).toBe(5432);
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
