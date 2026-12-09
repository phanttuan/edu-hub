import { Injectable } from '@nestjs/common';
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import { type AiOutcome, type JobOutcome, Metrics } from './metrics.js';

/** Nhãn route khi yêu cầu không khớp route nào (404, quét đường dẫn) — gom chung để không nổ số nhãn */
export const UNMATCHED_ROUTE = 'unmatched';

const HTTP_BUCKETS = [0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30];
const AI_BUCKETS = [0.5, 1, 2.5, 5, 10, 20, 30, 45, 60, 90];
const JOB_BUCKETS = [0.1, 0.5, 1, 5, 15, 30, 60, 120, 300, 900];

/**
 * Chỉ số Prometheus (NC-A6). Mỗi thể hiện có Registry riêng (không dùng registry toàn cục của prom-client) để
 * kiểm thử tạo nhiều thể hiện không bị lỗi "đã đăng ký chỉ số trùng tên".
 */
@Injectable()
export class PromMetricsService extends Metrics {
  readonly registry = new Registry();

  private readonly httpDuration = new Histogram({
    name: 'eduhub_http_request_duration_seconds',
    help: 'Thời gian xử lý yêu cầu HTTP theo route mẫu',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: HTTP_BUCKETS,
    registers: [this.registry],
  });

  private readonly httpErrors = new Counter({
    name: 'eduhub_http_errors_total',
    help: 'Số yêu cầu HTTP lỗi (kind=client: 4xx, kind=server: 5xx)',
    labelNames: ['method', 'route', 'kind'] as const,
    registers: [this.registry],
  });

  private readonly aiRequests = new Counter({
    name: 'eduhub_ai_requests_total',
    help: 'Số lượt gọi nhà cung cấp AI theo kết quả',
    labelNames: ['feature', 'provider', 'outcome'] as const,
    registers: [this.registry],
  });

  private readonly aiDuration = new Histogram({
    name: 'eduhub_ai_request_duration_seconds',
    help: 'Thời gian một lượt gọi nhà cung cấp AI',
    labelNames: ['feature', 'provider'] as const,
    buckets: AI_BUCKETS,
    registers: [this.registry],
  });

  private readonly jobs = new Counter({
    name: 'eduhub_jobs_total',
    help: 'Số lượt chạy việc nền theo kết quả',
    labelNames: ['queue', 'type', 'outcome'] as const,
    registers: [this.registry],
  });

  private readonly jobDuration = new Histogram({
    name: 'eduhub_job_duration_seconds',
    help: 'Thời gian một lượt chạy việc nền',
    labelNames: ['queue', 'type'] as const,
    buckets: JOB_BUCKETS,
    registers: [this.registry],
  });

  private readonly queueDepth = new Gauge({
    name: 'eduhub_job_queue_depth',
    help: 'Số việc nền đang chờ / đang chạy theo hàng đợi',
    labelNames: ['queue', 'status'] as const,
    registers: [this.registry],
  });

  constructor() {
    super();
    collectDefaultMetrics({ register: this.registry, prefix: 'eduhub_' });
  }

  observeHttp(method: string, route: string, statusCode: number, durationMs: number): void {
    const labels = { method: method.toUpperCase(), route: route || UNMATCHED_ROUTE };
    this.httpDuration.observe({ ...labels, status_code: String(statusCode) }, durationMs / 1000);
    if (statusCode >= 500) this.httpErrors.inc({ ...labels, kind: 'server' });
    else if (statusCode >= 400) this.httpErrors.inc({ ...labels, kind: 'client' });
  }

  observeAiRequest(feature: string, provider: string, outcome: AiOutcome, durationMs: number): void {
    this.aiRequests.inc({ feature, provider, outcome });
    this.aiDuration.observe({ feature, provider }, durationMs / 1000);
  }

  observeJob(queue: string, type: string, outcome: JobOutcome, durationMs: number): void {
    this.jobs.inc({ queue, type, outcome });
    this.jobDuration.observe({ queue, type }, durationMs / 1000);
  }

  override setQueueDepth(queue: string, pending: number, running: number): void {
    this.queueDepth.set({ queue, status: 'pending' }, pending);
    this.queueDepth.set({ queue, status: 'running' }, running);
  }

  get contentType(): string {
    return this.registry.contentType;
  }

  render(): Promise<string> {
    return this.registry.metrics();
  }
}
