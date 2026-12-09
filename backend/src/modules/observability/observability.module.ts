import { type BeforeApplicationShutdown, Global, Module } from '@nestjs/common';
import { Metrics } from '../../common/observability/metrics.js';
import { PromMetricsService } from '../../common/observability/prom-metrics.service.js';
import { flushSentry } from '../../common/observability/sentry.js';
import { HealthController } from './health.controller.js';
import { MetricsController } from './metrics.controller.js';

/**
 * Quan sát và vận hành (NC-A6): chỉ số Prometheus dùng chung (token `Metrics`), `/metrics`, `/health`, `/ready`.
 * Global để module nghiệp vụ tiêm `Metrics` mà không phải import.
 */
@Global()
@Module({
  controllers: [HealthController, MetricsController],
  providers: [PromMetricsService, { provide: Metrics, useExisting: PromMetricsService }],
  exports: [PromMetricsService, Metrics],
})
export class ObservabilityModule implements BeforeApplicationShutdown {
  /** Gửi nốt các lỗi Sentry còn trong bộ đệm trước khi tiến trình thoát */
  async beforeApplicationShutdown(): Promise<void> {
    await flushSentry();
  }
}
