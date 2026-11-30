/**
 * Chỉ số vận hành (NC-A6) — HỢP ĐỒNG dùng chung. Cài đặt bằng prom-client (`PromMetricsService`),
 * cung cấp toàn cục với token là lớp trừu tượng `Metrics`; xuất ở `GET /metrics` (bảo vệ bằng `METRICS_TOKEN`).
 * Module nghiệp vụ tiêm bằng `@Optional() private readonly metrics?: Metrics` để kiểm thử đơn vị không cần cài đặt.
 */
export type AiOutcome = 'success' | 'error' | 'timeout' | 'rate_limited' | 'quota_exceeded';
export type JobOutcome = 'succeeded' | 'failed' | 'retried' | 'cancelled';

export abstract class Metrics {
  /** Một lượt gọi nhà cung cấp AI: tính năng (vd. `generate-questions`), nhà cung cấp, kết quả, thời gian */
  abstract observeAiRequest(feature: string, provider: string, outcome: AiOutcome, durationMs: number): void;
  /** Một việc nền kết thúc một lượt chạy */
  abstract observeJob(queue: string, type: string, outcome: JobOutcome, durationMs: number): void;
  /**
   * Độ dài hàng đợi việc nền (đang chờ / đang chạy) — tiến trình worker cập nhật định kỳ.
   * Có thân mặc định rỗng (bổ sung, không phá hợp đồng): cài đặt giả trong kiểm thử không cần viết lại.
   */
  setQueueDepth(_queue: string, _pending: number, _running: number): void {}
}
