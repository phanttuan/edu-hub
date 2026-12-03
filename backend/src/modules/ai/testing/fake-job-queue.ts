import {
  JobQueue,
  PermanentJobError,
  type EnqueueInput,
  type EnqueuedJob,
  type JobHandler,
  type JobPayload,
  type JobStatusValue,
  type JobView,
} from '../../../common/jobs/job-queue.js';

interface FakeJob {
  id: bigint;
  input: EnqueueInput;
  status: JobStatusValue;
  progress: number | null;
  result: unknown;
  error: string | null;
}

/**
 * Hàng đợi giả trong bộ nhớ cho kiểm thử đơn vị (NC-D1): xếp việc không chạy ngay, `runAll()` chạy các việc đang chờ
 * bằng handler đã đăng ký, theo đúng ngữ nghĩa hợp đồng (`PermanentJobError` → FAILED kèm thông điệp).
 */
export class FakeJobQueue extends JobQueue {
  readonly handlers = new Map<string, JobHandler>();
  readonly jobs: FakeJob[] = [];

  async enqueue(input: EnqueueInput): Promise<EnqueuedJob> {
    const id = BigInt(this.jobs.length + 1);
    this.jobs.push({ id, input, status: 'PENDING', progress: null, result: null, error: null });
    return { id, created: true };
  }

  registerHandler<P extends JobPayload = JobPayload>(type: string, handler: JobHandler<P>): void {
    this.handlers.set(type, handler as unknown as JobHandler);
  }

  async getJob(id: bigint, viewerId: bigint, viewerIsAdmin: boolean): Promise<JobView | null> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || (!viewerIsAdmin && job.input.createdBy !== viewerId)) return null;
    return {
      id: job.id.toString(), queue: job.input.queue, type: job.input.type, status: job.status, progress: job.progress,
      result: job.result, error: job.error, attempts: job.status === 'PENDING' ? 0 : 1,
      createdAt: new Date(0).toISOString(), finishedAt: null,
    };
  }

  async cancel(id: bigint): Promise<boolean> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || job.status !== 'PENDING') return false;
    job.status = 'CANCELLED';
    return true;
  }

  /** Chạy một việc đang chờ; trả về việc sau khi chạy */
  async run(id: bigint): Promise<FakeJob> {
    const job = this.jobs.find((item) => item.id === id);
    if (!job || job.status !== 'PENDING') throw new Error(`job ${id} is not pending`);
    const handler = this.handlers.get(job.input.type);
    if (!handler) throw new Error(`no handler for ${job.input.type}`);
    job.status = 'RUNNING';
    try {
      job.result = await handler({
        id: job.id, type: job.input.type, payload: job.input.payload, attempt: 1,
        maxAttempts: job.input.maxAttempts ?? 3, createdBy: job.input.createdBy ?? null,
        reportProgress: async (percent) => { job.progress = percent; },
        isCancelled: async () => false,
      });
      job.status = 'SUCCEEDED';
    } catch (error) {
      job.status = 'FAILED';
      job.error = error instanceof PermanentJobError ? error.message : 'Lỗi không xác định';
    }
    return job;
  }

  async runAll(): Promise<FakeJob[]> {
    const pending = this.jobs.filter((job) => job.status === 'PENDING');
    for (const job of pending) await this.run(job.id);
    return pending;
  }
}
