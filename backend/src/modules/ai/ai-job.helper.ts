import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JobQueue, PermanentJobError, type JobContext, type JobPayload } from '../../common/jobs/job-queue.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { serializeBigInt } from '../../common/interceptors/transform.interceptor.js';

/**
 * Khóa chống bấm trùng giữ trong suốt thời gian việc nền chờ + chạy. Lớn hơn trần một lần gọi AI (90 giây) nhiều lần
 * vì việc có thể phải xếp hàng; tiến trình chết giữa chừng thì khóa tự hết hạn.
 */
export const AI_JOB_LOCK_TTL_MS = 15 * 60_000;
/** Trường nội bộ trong payload mang khóa để tiến trình chạy việc (có thể là instance khác) nhả đúng khóa */
const LOCK_FIELD = '__aiJobLock';
const GENERIC_FAILURE = 'Không thể hoàn tất yêu cầu AI. Vui lòng thử lại sau.';
const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED']);

interface LockRef { key: string; token: string }
interface LockHolder { jobId: string; token: string }

export interface AiJobLock {
  /** Khóa theo đối tượng + người dùng, vd. `ai-question-generate:<userId>` */
  key: string;
  /**
   * join: đã có việc giống hệt đang chạy → trả lại mã việc đó (cùng chờ một kết quả, không gọi AI lần nữa).
   * reject: báo 409 `busyMessage` (yêu cầu mới có thể khác yêu cầu đang chạy).
   */
  mode: 'join' | 'reject';
  busyMessage: string;
}

export interface AiJobRequest<P extends JobPayload> {
  /** Loại việc dạng `ai.<thao-tác>`, đã đăng ký bằng `register` */
  type: string;
  userId: bigint;
  /** Chỉ chứa giá trị JSON (BigInt truyền dưới dạng chuỗi) */
  payload: P;
  lock?: AiJobLock;
}

export interface AiJobEnqueued {
  jobId: string;
  /** true khi trả về việc giống hệt đang chạy thay vì tạo việc mới */
  joined: boolean;
}

/** Lỗi bất kỳ → `PermanentJobError` mang thông điệp tiếng Việt an toàn (lỗi HTTP nghiệp vụ / lỗi AI giữ nguyên lời) */
export function toAiJobError(error: unknown): PermanentJobError {
  if (error instanceof PermanentJobError) return error;
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const message = typeof body === 'string'
      ? body
      : Array.isArray((body as { message?: unknown }).message)
        ? (body as { message: unknown[] }).message[0]
        : (body as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return new PermanentJobError(message);
  }
  return new PermanentJobError(GENERIC_FAILURE);
}

/** Kết quả lưu vào cột `result` (JSON): BigInt / Decimal → chuỗi, Date → chuỗi ISO — giống hệt thân phản hồi HTTP */
export function toJobResult(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(serializeBigInt(value))) as unknown;
}

/** Báo tiến độ không chặn: lỗi ghi tiến độ không được làm hỏng việc */
export async function reportAiProgress(ctx: Pick<JobContext, 'reportProgress'> | undefined, percent: number) {
  await ctx?.reportProgress(Math.max(0, Math.min(100, Math.round(percent)))).catch(() => undefined);
}

/**
 * NC-D1: chạy một thao tác AI như một việc nền trên hàng đợi `ai`.
 *
 * Cách dùng (module nghiệp vụ, kể cả ngoài `modules/ai`):
 *   constructor(private readonly aiJobs: AiJobRunner) {}
 *   onModuleInit() {
 *     this.aiJobs.register<{ userId: string; quizId: string }>('ai.quiz-advice',
 *       (payload, ctx) => this.adviseNow(BigInt(payload.userId), BigInt(payload.quizId), ctx));
 *   }
 *   async requestAdvice(userId, quizId) {
 *     await this.checkPermissionAndInput(...);                  // lỗi quyền / đầu vào → 4xx ngay
 *     await this.ai.preflight({ userId, operation, input }, …); // AI tắt / hết lượt trong ngày → 4xx/503 ngay
 *     return this.aiJobs.enqueue({ type: 'ai.quiz-advice', userId, payload: {...},
 *       lock: { key: `quiz-advice:${userId}:${quizId}`, mode: 'join', busyMessage: '…' } });
 *   }
 *   // controller: @HttpCode(202) → { message, data: { jobId } }; giao diện chờ `job:update` / GET /jobs/:id
 *
 * - `maxAttempts: 1`: gọi AI tốn phí, việc thử lại đã nằm trong AiService (đổi model, nhà cung cấp phụ).
 * - Khóa (`lock`) lấy khi xếp hàng, nhả khi việc xong / lỗi — ở bất kỳ instance nào chạy việc (token nằm trong
 *   payload). Việc bị hủy khi còn chờ: lần xếp hàng sau thấy việc đã kết thúc thì tự gỡ khóa cũ.
 * - Lỗi trong việc → `PermanentJobError` với thông điệp tiếng Việt an toàn (giống thông điệp HTTP trước đây).
 * - Kết quả việc là giá trị handler trả về, tuần tự hóa như thân phản hồi HTTP.
 */
@Injectable()
export class AiJobRunner {
  private readonly logger = new Logger(AiJobRunner.name);
  private readonly locks: RedisLockService;

  constructor(
    // Hàng đợi do JobsModule (toàn cục) cung cấp; thiếu → lỗi rõ ràng khi xếp hàng thay vì hỏng khi khởi động
    @Optional() @Inject(JobQueue) private readonly jobs?: JobQueue,
    @Optional() @Inject(RedisLockService) locks?: RedisLockService,
    @Optional() @Inject(CacheService) private readonly cache?: CacheService,
  ) {
    this.locks = locks ?? new RedisLockService();
  }

  private holderKey(lockKey: string) {
    return `ai-job:holder:${lockKey}`;
  }

  register<P extends JobPayload>(type: string, run: (payload: P, ctx: JobContext<P>) => Promise<unknown>): void {
    if (!this.jobs) {
      this.logger.error(`AI_JOB_QUEUE_MISSING type=${type}`);
      return;
    }
    this.jobs.registerHandler<P>(type, async (ctx) => {
      const { [LOCK_FIELD]: lock, ...payload } = ctx.payload as P & { [LOCK_FIELD]?: LockRef };
      try {
        return toJobResult(await run(payload as P, { ...ctx, payload: payload as P }));
      } catch (error) {
        if (!(error instanceof HttpException)) this.logger.warn(`AI_JOB_FAILED type=${type} jobId=${ctx.id} reason=${(error as Error)?.name ?? 'unknown'}`);
        throw toAiJobError(error);
      } finally {
        if (lock) await this.releaseLock(lock, ctx.id.toString());
      }
    });
  }

  private async releaseLock(lock: LockRef, jobId: string) {
    const holder = await this.cache?.get<LockHolder>(this.holderKey(lock.key), { localTtlMs: 1_000 }).catch(() => undefined);
    if (holder?.jobId === jobId) await this.cache?.del(this.holderKey(lock.key)).catch(() => undefined);
    await this.locks.release(`ai-job:${lock.key}`, lock.token);
  }

  async enqueue<P extends JobPayload>(request: AiJobRequest<P>): Promise<AiJobEnqueued> {
    const jobs = this.jobs;
    if (!jobs) throw new ServiceUnavailableException('Hàng đợi việc nền chưa sẵn sàng. Vui lòng thử lại sau.');
    const base = { queue: 'ai' as const, type: request.type, createdBy: request.userId, maxAttempts: 1 };
    const { lock } = request;
    if (!lock) {
      const job = await jobs.enqueue({ ...base, payload: request.payload });
      return { jobId: job.id.toString(), joined: false };
    }
    const lockKey = `ai-job:${lock.key}`;
    for (let round = 0; round < 2; round++) {
      const token = await this.locks.tryAcquire(lockKey, AI_JOB_LOCK_TTL_MS);
      if (token) {
        try {
          const job = await jobs.enqueue({ ...base, payload: { ...request.payload, [LOCK_FIELD]: { key: lock.key, token } } });
          const jobId = job.id.toString();
          await this.cache?.set(this.holderKey(lock.key), { jobId, token } satisfies LockHolder, AI_JOB_LOCK_TTL_MS).catch(() => undefined);
          return { jobId, joined: false };
        } catch (error) {
          await this.locks.release(lockKey, token);
          throw error;
        }
      }
      const holder = await this.cache?.get<LockHolder>(this.holderKey(lock.key), { localTtlMs: 1_000 }).catch(() => undefined);
      if (!holder) break;
      const view = await jobs.getJob(BigInt(holder.jobId), request.userId, false).catch(() => undefined);
      if (view === undefined) break;
      // Việc giữ khóa đã kết thúc mà không nhả khóa (bị hủy khi còn chờ, tiến trình chết) → gỡ khóa cũ rồi thử lại
      if (view === null || TERMINAL.has(view.status)) {
        await this.locks.release(lockKey, holder.token);
        await this.cache?.del(this.holderKey(lock.key)).catch(() => undefined);
        continue;
      }
      if (lock.mode === 'join') return { jobId: holder.jobId, joined: true };
      break;
    }
    throw new ConflictException(lock.busyMessage);
  }
}
