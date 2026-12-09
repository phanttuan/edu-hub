import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createHttpMetricsMiddleware, routeTemplate } from './http-observability.js';
import { PromMetricsService, UNMATCHED_ROUTE } from './prom-metrics.service.js';

describe('PromMetricsService (NC-A6)', () => {
  it('exposes HTTP, AI, job and queue-depth metrics in Prometheus text format', async () => {
    const metrics = new PromMetricsService();
    metrics.observeHttp('get', '/api/v1/courses/:courseId', 200, 12);
    metrics.observeHttp('POST', '/api/v1/courses', 500, 40);
    metrics.observeHttp('GET', '/api/v1/x', 404, 3);
    metrics.observeAiRequest('generate-questions', 'gemini', 'timeout', 45_000);
    metrics.observeJob('ai', 'ai.generate-questions', 'succeeded', 1_200);
    metrics.setQueueDepth('ai', 3, 1);

    const text = await metrics.render();
    expect(text).toContain('eduhub_http_request_duration_seconds_count{method="GET",route="/api/v1/courses/:courseId",status_code="200"} 1');
    expect(text).toContain('eduhub_http_errors_total{method="POST",route="/api/v1/courses",kind="server"} 1');
    expect(text).toContain('eduhub_http_errors_total{method="GET",route="/api/v1/x",kind="client"} 1');
    expect(text).toContain('eduhub_ai_requests_total{feature="generate-questions",provider="gemini",outcome="timeout"} 1');
    expect(text).toContain('eduhub_jobs_total{queue="ai",type="ai.generate-questions",outcome="succeeded"} 1');
    expect(text).toContain('eduhub_job_queue_depth{queue="ai",status="pending"} 3');
    expect(text).toContain('eduhub_process_cpu_user_seconds_total');
    expect(metrics.contentType).toContain('text/plain');
  });

  it('allows several instances (own registry each)', () => {
    expect(() => [new PromMetricsService(), new PromMetricsService()]).not.toThrow();
  });
});

describe('HTTP metrics middleware', () => {
  it('labels by route template, never by raw URL, and falls back to "unmatched"', async () => {
    expect(routeTemplate({ baseUrl: '', route: { path: '/api/v1/courses/:courseId' } } as never)).toBe(
      '/api/v1/courses/:courseId',
    );
    expect(routeTemplate({ baseUrl: '' } as never)).toBe(UNMATCHED_ROUTE);

    const metrics = new PromMetricsService();
    const middleware = createHttpMetricsMiddleware(metrics);
    const res = Object.assign(new EventEmitter(), { statusCode: 201 });
    const req = { method: 'POST', baseUrl: '', originalUrl: '/api/v1/courses/123', route: undefined as unknown };
    let nextCalled = false;
    middleware(req as never, res as never, () => (nextCalled = true));
    req.route = { path: '/api/v1/courses/:courseId' };
    res.emit('finish');

    expect(nextCalled).toBe(true);
    const text = await metrics.render();
    expect(text).toContain('route="/api/v1/courses/:courseId",status_code="201"');
    expect(text).not.toContain('/api/v1/courses/123');
  });
});
