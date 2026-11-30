import { describe, expect, it, vi } from 'vitest';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { PromMetricsService } from '../../common/observability/prom-metrics.service.js';
import { HealthController, runCheck } from './health.controller.js';
import { MetricsController, metricsAccess } from './metrics.controller.js';

function fakeRes() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    setHeader(k: string, v: string) {
      res.headers[k] = v;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    send(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

describe('HealthController (NC-A6)', () => {
  it('/health is always 200', () => {
    const res = fakeRes();
    new HealthController({} as never, null).health(res as never);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok' });
  });

  it('/ready is 200 when the database answers and Redis is not configured', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) };
    const res = fakeRes();
    await new HealthController(prisma as never, null).ready(res as never);
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: { status: 'ok' }, redis: { status: 'skipped' } } });
  });

  it('/ready is 503 when the database or a configured Redis fails, without leaking error details', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('password authentication failed for user x')) };
    const redis = { ping: vi.fn().mockResolvedValue('PONG') };
    const res = fakeRes();
    await new HealthController(prisma as never, redis as never).ready(res as never);
    expect(res.statusCode).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain('password');

    const okDb = { $queryRaw: vi.fn().mockResolvedValue([]) };
    const deadRedis = { ping: vi.fn().mockRejectedValue(new Error('Connection is closed')) };
    const res2 = fakeRes();
    await new HealthController(okDb as never, deadRedis as never).ready(res2 as never);
    expect(res2.statusCode).toBe(503);
    expect(res2.body).toMatchObject({ checks: { redis: { status: 'error' } } });
  });

  it('times out slow checks', async () => {
    const result = await runCheck(() => new Promise(() => undefined), 20);
    expect(result.status).toBe('error');
  });
});

describe('MetricsController (NC-A6)', () => {
  it('decides access from METRICS_TOKEN and environment', () => {
    expect(metricsAccess(undefined, undefined, false)).toBe('ok');
    expect(metricsAccess(undefined, undefined, true)).toBe('hidden');
    expect(metricsAccess(undefined, 'a-very-long-metrics-token', true)).toBe('unauthorized');
    expect(metricsAccess('Bearer wrong', 'a-very-long-metrics-token', false)).toBe('unauthorized');
    expect(metricsAccess('Bearer a-very-long-metrics-token', 'a-very-long-metrics-token', true)).toBe('ok');
  });

  const controller = (env: Record<string, string>) =>
    new MetricsController(new PromMetricsService(), { get: (k: string) => env[k] } as unknown as ConfigService);

  it('returns Prometheus text with the right content type', async () => {
    const res = fakeRes();
    await controller({ METRICS_TOKEN: 'a-very-long-metrics-token' }).scrape(
      { headers: { authorization: 'Bearer a-very-long-metrics-token' } } as never,
      res as never,
    );
    expect(res.headers['Content-Type']).toContain('text/plain');
    expect(String(res.body)).toContain('eduhub_');
  });

  it('is 404 in production without a token and 401 with a wrong token', async () => {
    await expect(controller({ NODE_ENV: 'production' }).scrape({ headers: {} } as never, fakeRes() as never)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      controller({ METRICS_TOKEN: 'a-very-long-metrics-token' }).scrape(
        { headers: { authorization: 'Bearer nope' } } as never,
        fakeRes() as never,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
