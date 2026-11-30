import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { buildPoolConfig } from './prisma.service.js';

const config = (env: Record<string, unknown>) => ({ get: (key: string) => env[key] }) as unknown as ConfigService;
const URL = 'postgresql://u:p@localhost:5432/db_test';

afterEach(() => vi.unstubAllEnvs());

describe('buildPoolConfig (CS-61)', () => {
  it('passes pool size, timeouts and SSL from the environment to the pg pool', () => {
    expect(buildPoolConfig(URL, config({
      DB_POOL_MAX: 30, DB_POOL_MIN: 5, DB_SSL: true, DB_STATEMENT_TIMEOUT_MS: '15000', DB_CONNECTION_TIMEOUT_MS: '4000',
    }))).toMatchObject({
      connectionString: URL, max: 30, min: 5, ssl: true, statement_timeout: 15_000, connectionTimeoutMillis: 4_000,
    });
  });

  it('uses safe defaults, ignores invalid values and never lets min exceed max', () => {
    const pool = buildPoolConfig(URL, config({ DB_POOL_MAX: 3, DB_POOL_MIN: 10, DB_STATEMENT_TIMEOUT_MS: 'abc' }));
    expect(pool).toMatchObject({ max: 3, min: 3, statement_timeout: 30_000, connectionTimeoutMillis: 10_000 });
    expect(pool).not.toHaveProperty('ssl');
  });

  it('falls back to process.env and lets 0 disable the statement timeout', () => {
    vi.stubEnv('DB_POOL_MAX', '7');
    vi.stubEnv('DB_STATEMENT_TIMEOUT_MS', '0');
    const pool = buildPoolConfig(URL);
    expect(pool.max).toBe(7);
    expect(pool).not.toHaveProperty('statement_timeout');
  });
});
