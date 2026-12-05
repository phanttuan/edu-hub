import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import {
  buildLogDefinitions,
  buildPoolConfig,
  createQueryLogHandler,
  resolveQueryLogSettings,
  SLOW_QUERY_MAX_CHARS,
} from './prisma.service.js';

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

  it('always pins the session time zone to UTC, whatever the database server is configured with', () => {
    expect(buildPoolConfig(URL, config({}))).toMatchObject({ options: '-c TimeZone=UTC' });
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

describe('Slow query logging (NC-A1)', () => {
  const event = (duration: number, query = 'SELECT 1') =>
    ({ duration, query, params: '["secret@example.com"]', target: 'quaint::connector', timestamp: new Date() }) as never;

  it('emits query events only when slow-query logging or DB_LOGGING is on, and keeps warn/error on stdout', () => {
    expect(buildLogDefinitions(resolveQueryLogSettings(config({})))).toEqual([
      { level: 'query', emit: 'event' },
      { level: 'warn', emit: 'stdout' },
      { level: 'error', emit: 'stdout' },
    ]);
    expect(buildLogDefinitions(resolveQueryLogSettings(config({ DB_SLOW_QUERY_MS: 0 })))).toEqual([
      { level: 'warn', emit: 'stdout' },
      { level: 'error', emit: 'stdout' },
    ]);
    expect(resolveQueryLogSettings(config({ DB_LOGGING: 'true', DB_SLOW_QUERY_MS: '0' }))).toEqual({ logAll: true, slowMs: 0 });
  });

  it('warns about queries at or above the threshold, never logs parameters, and truncates long SQL', () => {
    const logger = { warn: vi.fn(), log: vi.fn() };
    const handle = createQueryLogHandler(logger, { logAll: false, slowMs: 500 });
    handle(event(499));
    expect(logger.warn).not.toHaveBeenCalled();
    handle(event(500, `SELECT ${'x, '.repeat(400)} FROM users`));
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const line = logger.warn.mock.calls[0][0] as string;
    expect(line).toContain('500ms');
    expect(line).not.toContain('secret@example.com');
    expect(line.length).toBeLessThan(SLOW_QUERY_MAX_CHARS + 50);
    expect(logger.log).not.toHaveBeenCalled();
  });

  it('DB_LOGGING still logs every query in full (debug mode)', () => {
    const logger = { warn: vi.fn(), log: vi.fn() };
    createQueryLogHandler(logger, { logAll: true, slowMs: 0 })(event(3, 'SELECT * FROM courses'));
    expect(logger.log).toHaveBeenCalledWith('3ms: SELECT * FROM courses');
  });
});
