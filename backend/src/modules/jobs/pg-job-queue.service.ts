import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';
import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { Cron } from '@nestjs/schedule';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';
import { Prisma } from '../../generated/prisma/client.js';
import { JobStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  type EnqueuedJob,
  type EnqueueInput,
  type JobContext,
  type JobHandler,
  type JobPayload,
  JobQueue,
  type JobView,
  PermanentJobError,
  type QueueName,
} from '../../common/jobs/job-queue.js';
import { Metrics, type JobOutcome } from '../../common/observability/metrics.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { NotificationGateway } from '../notification/notification.gateway.js';
import {
  MISSING_HANDLER_ERROR,
  QUEUE_NAMES,
  STALE_JOB_ERROR,
  decideFailure,
  formatLastError,
  parseConcurrency,
  parseQueues,
  toJobView,
  toJsonValue,
} from './job-queue.utils.js';

/*
 * Thời điểm trong SQL luôn truyền từ ứng dụng (tham số), KHÔNG dùng now() của PostgreSQL: driver adapter-pg ghi /
 * đọc timestamptz theo giờ UTC bỏ phần múi giờ, nên khi DB đặt TimeZone khác UTC (vd. Asia/Bangkok ở máy phát triển)
 * now() lệch nhiều giờ so với giá trị Prisma ghi (run_at, locked_at…) → so sánh sai. Truyền tham số thì cùng quy ước.
 */

/** Có việc → hỏi lại sau 1 giây; rảnh → giãn dần tới 5 giây */
const POLL_BUSY_MS = 1_000;
const POLL_IDLE_MAX_MS = 5_000;
/** Kiểm tra việc treo + cập nhật chỉ số độ dài hàng đợi */
const MAINTENANCE_EVERY_MS = 30_000;
/** Tắt máy: chờ việc đang chạy tối đa chừng này (Docker / Kubernetes thường cho 30 giây trước khi SIGKILL) */
export const SHUTDOWN_GRACE_MS = 25_000;
const MAX_ATTEMPTS_LIMIT = 20;

export interface WorkerSettings {
  enabled: boolean;
  queues: QueueName[];
  concurrency: Record<QueueName, number>;
  staleAfterMs: number;
  retentionDays: number;
}

function readBool(raw: unknown): boolean | undefined {
  if (raw === true || raw === 'true' || raw === '1' || raw === 1) return true;
  if (raw === false || raw === 'false' || raw === '0' || raw === 0) return false;
  return undefined;
}

function readInt(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/**
 * Cấu hình worker từ biến môi trường. Mặc định BẬT, trừ NODE_ENV=test (kiểm thử không chạy việc nền bất ngờ —
 * muốn chạy thì gọi `runOnce()` / `drain()` hoặc đặt JOB_WORKER_ENABLED=true).
 */
export function readWorkerSettings(get: (key: string) => unknown): WorkerSettings {
  const explicit = readBool(get('JOB_WORKER_ENABLED'));
  return {
    enabled: explicit ?? get('NODE_ENV') !== 'test',
    queues: parseQueues(get('JOB_WORKER_QUEUES') as string | undefined),
    concurrency: parseConcurrency(get('JOB_CONCURRENCY') as string | undefined),
    staleAfterMs: readInt(get('JOB_STALE_AFTER_MS'), 10 * 60_000, 60_000, 24 * 60 * 60_000),
    retentionDays: readInt(get('JOB_RETENTION_DAYS'), 14, 1, 3650),
  };
}

interface ClaimedRow {
  id: bigint;
  queue: string;
  type: string;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
  createdBy: bigint | null;
}

interface UserEmitter {
  emitToUser(userId: bigint | string, event: string, payload: unknown): void;
}

export interface RunOptions {
  queues?: QueueName[];
  /** Chỉ lấy các loại việc này (kiểm thử dùng để không đụng việc của nơi khác trong DB dùng chung) */
  types?: string[];
}

const JOB_VIEW_SELECT = {
  id: true,
  queue: true,
  type: true,
  status: true,
  progress: true,
  result: true,
  lastError: true,
  attempts: true,
  createdAt: true,
  finishedAt: true,
  createdBy: true,
} as const;

/**
 * Hàng đợi việc nền trên PostgreSQL (NC-A3) — bảng `background_jobs`.
 * - Không cần hạ tầng mới: dùng chung DB; `enqueue(..., tx)` trong giao dịch nghiệp vụ là outbox (việc chỉ tồn tại
 *   khi giao dịch commit, không bao giờ "đã lưu mà mất thông báo").
 * - Nhiều tiến trình cùng lấy việc an toàn nhờ `FOR UPDATE SKIP LOCKED` (không lấy trùng, không chờ nhau).
 * - Giới hạn đồng thời theo từng hàng đợi trong một tiến trình; thử lại lùi theo hàm mũ có jitter.
 * - Tiến trình chết giữa chừng: việc RUNNING không được "nhịp tim" quá JOB_STALE_AFTER_MS được trả về hàng đợi.
 */
@Injectable()
export class PgJobQueueService extends JobQueue implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('JobQueue');
  private readonly handlers = new Map<string, JobHandler<JobPayload>>();
  private readonly running = new Map<bigint, { queue: QueueName; promise: Promise<void> }>();
  readonly settings: WorkerSettings;
  readonly workerId = `${hostname()}:${process.pid}:${randomBytes(3).toString('hex')}`.slice(0, 100);

  private stopping = false;
  private loopPromise: Promise<void> | null = null;
  private wakeSleeper: (() => void) | null = null;
  private idleDelay = POLL_BUSY_MS;
  private lastMaintenance = 0;
  private lastHeartbeat = 0;
  private lastLoopErrorAt = 0;
  private emitter: UserEmitter | null | undefined;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() config?: ConfigService,
    @Optional() private readonly locks?: RedisLockService,
    @Optional() private readonly metrics?: Metrics,
  ) {
    super();
    this.settings = readWorkerSettings((key) => config?.get<unknown>(key) ?? process.env[key]);
  }

  // ---------------------------------------------------------------------------
  // Hợp đồng JobQueue
  // ---------------------------------------------------------------------------

  registerHandler<P extends JobPayload = JobPayload>(type: string, handler: JobHandler<P>): void {
    if (this.handlers.has(type)) throw new Error(`Loại việc "${type}" đã có handler`);
    this.handlers.set(type, handler as unknown as JobHandler<JobPayload>);
  }

  async enqueue(input: EnqueueInput, tx?: Prisma.TransactionClient): Promise<EnqueuedJob> {
    const queue = input.queue;
    if (!(QUEUE_NAMES as readonly string[]).includes(queue)) throw new Error(`Hàng đợi không hợp lệ: ${queue}`);
    if (!input.type || input.type.length > 80) throw new Error('Tên loại việc phải từ 1 đến 80 ký tự');
    if (input.dedupeKey !== undefined && (!input.dedupeKey || input.dedupeKey.length > 200)) {
      throw new Error('dedupeKey phải từ 1 đến 200 ký tự');
    }
    const maxAttempts = Math.min(Math.max(Math.trunc(input.maxAttempts ?? 3), 1), MAX_ATTEMPTS_LIMIT);
    const priority = Math.trunc(input.priority ?? 0);
    const payload = toJsonValue<Prisma.InputJsonValue>(input.payload ?? {}) ?? {};
    const createdBy = input.createdBy ?? null;
    const db = tx ?? this.prisma;
    const now = new Date();

    let result: EnqueuedJob;
    if (input.dedupeKey) {
      // ON CONFLICT thay vì bắt P2002: trong giao dịch, lỗi trùng khóa làm hỏng cả giao dịch nghiệp vụ (outbox).
      // Hai yêu cầu đua nhau: yêu cầu sau chờ yêu cầu trước commit rồi bỏ qua, sau đó đọc ra việc đã có.
      const rows = await db.$queryRaw<{ id: bigint }[]>`
        INSERT INTO background_jobs (queue, type, payload, priority, max_attempts, run_at, dedupe_key, created_by, updated_at)
        VALUES (${queue}, ${input.type}, ${JSON.stringify(payload)}::jsonb, ${priority}::int, ${maxAttempts}::int,
                ${input.runAt ?? now}::timestamptz, ${input.dedupeKey}, ${createdBy}::bigint, ${now}::timestamptz)
        ON CONFLICT (dedupe_key) DO NOTHING
        RETURNING id`;
      if (rows.length) {
        result = { id: BigInt(rows[0].id), created: true };
      } else {
        const existing = await db.backgroundJob.findUnique({ where: { dedupeKey: input.dedupeKey }, select: { id: true } });
        if (!existing) throw new Error(`Không tạo được việc nền với dedupeKey "${input.dedupeKey}"`);
        return { id: existing.id, created: false };
      }
    } else {
      const job = await db.backgroundJob.create({
        data: {
          queue,
          type: input.type,
          payload,
          priority,
          maxAttempts,
          ...(input.runAt ? { runAt: input.runAt } : {}),
          createdBy,
        },
        select: { id: true },
      });
      result = { id: job.id, created: true };
    }
    // Trong giao dịch: việc chỉ thấy được sau commit → đánh thức trễ một nhịp ngắn (không có thì vẫn tới lượt hỏi sau ≤5s)
    if (tx) setTimeout(() => this.wake(), 300).unref();
    else this.wake();
    return result;
  }

  async getJob(id: bigint, viewerId: bigint, viewerIsAdmin: boolean): Promise<JobView | null> {
    const row = await this.prisma.backgroundJob.findUnique({ where: { id }, select: JOB_VIEW_SELECT });
    if (!row) return null;
    if (!viewerIsAdmin && row.createdBy !== viewerId) return null;
    return toJobView(row);
  }

  async cancel(id: bigint, viewerId: bigint, viewerIsAdmin: boolean): Promise<boolean> {
    const { count } = await this.prisma.backgroundJob.updateMany({
      where: {
        id,
        status: { in: [JobStatus.PENDING, JobStatus.RUNNING] },
        ...(viewerIsAdmin ? {} : { createdBy: viewerId }),
      },
      // Giữ locked_by: handler đang chạy sẽ không ghi đè được kết quả (điều kiện status = RUNNING không còn đúng)
      data: { status: JobStatus.CANCELLED, finishedAt: new Date() },
    });
    if (count) await this.publish(id);
    return count > 0;
  }

  // ---------------------------------------------------------------------------
  // Vòng đời worker
  // ---------------------------------------------------------------------------

  onApplicationBootstrap(): void {
    if (!this.settings.enabled) {
      this.logger.log('Hàng đợi việc nền: chỉ nhận việc, không xử lý (JOB_WORKER_ENABLED=false hoặc đang chạy kiểm thử)');
      return;
    }
    if (this.loopPromise) return;
    const limits = this.settings.queues.map((q) => `${q} ${this.settings.concurrency[q]}`).join(' · ');
    this.logger.log(`Hàng đợi việc nền đang chạy (${limits})`);
    this.loopPromise = this.loop();
  }

  /**
   * Tắt máy êm: ngừng lấy việc mới, chờ việc đang chạy tối đa SHUTDOWN_GRACE_MS. Việc chưa xong kịp được trả
   * lại hàng đợi để tiến trình khác chạy tiếp. Dùng onModuleDestroy (không phải onApplicationShutdown) vì Nest
   * gọi onApplicationShutdown SAU khi PrismaService đã ngắt kết nối — lúc đó không còn ghi được trạng thái việc.
   * JobsModule được nạp sau DatabaseModule nên được hủy trước.
   */
  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    this.wake();
    await this.loopPromise?.catch(() => undefined);
    if (!this.running.size) return;
    this.logger.log(`Đang chờ ${this.running.size} việc nền chạy dở hoàn tất trước khi tắt…`);
    let timer: NodeJS.Timeout | undefined;
    const finished = await Promise.race([
      Promise.allSettled([...this.running.values()].map((r) => r.promise)).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), SHUTDOWN_GRACE_MS);
        timer.unref();
      }),
    ]);
    if (timer) clearTimeout(timer);
    if (finished) return;
    const ids = [...this.running.keys()];
    try {
      const { count } = await this.prisma.backgroundJob.updateMany({
        where: { id: { in: ids }, lockedBy: this.workerId, status: JobStatus.RUNNING },
        data: { status: JobStatus.PENDING, lockedAt: null, lockedBy: null, runAt: new Date() },
      });
      this.logger.warn(`Tắt máy khi còn ${ids.length} việc chưa xong — đã trả ${count} việc về hàng đợi`);
    } catch (err) {
      this.logger.warn(`Không trả được việc dở về hàng đợi (sẽ tự phục hồi khi quá hạn): ${(err as Error).message}`);
    }
  }

  /** Lấy và chạy một lượt việc đang chờ, đợi chạy xong — dùng cho kiểm thử / công cụ dòng lệnh */
  async runOnce(options: RunOptions = {}): Promise<number> {
    const started = await this.claimAvailable(options);
    await Promise.allSettled(started);
    return started.length;
  }

  /** Chạy tới khi không còn việc tới hạn (tối đa `maxRounds` lượt) */
  async drain(options: RunOptions = {}, maxRounds = 100): Promise<number> {
    let total = 0;
    for (let i = 0; i < maxRounds; i++) {
      const n = await this.runOnce(options);
      if (!n) break;
      total += n;
    }
    return total;
  }

  private async loop(): Promise<void> {
    while (!this.stopping) {
      let claimed = 0;
      try {
        await this.maintain();
        claimed = (await this.claimAvailable()).length;
      } catch (err) {
        // DB tạm mất kết nối: không làm chết vòng lặp, ghi log tối đa mỗi phút một lần
        if (Date.now() - this.lastLoopErrorAt > 60_000) {
          this.lastLoopErrorAt = Date.now();
          this.logger.warn(`Vòng lấy việc nền lỗi, sẽ thử lại: ${(err as Error).message}`);
        }
      }
      if (this.stopping) break;
      this.idleDelay = claimed > 0 ? POLL_BUSY_MS : Math.min(Math.round(this.idleDelay * 1.5), POLL_IDLE_MAX_MS);
      await this.sleep(this.idleDelay);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      timer.unref();
      function done() {
        clearTimeout(timer);
        resolve();
      }
      this.wakeSleeper = () => {
        this.wakeSleeper = null;
        done();
      };
    });
  }

  /** Có việc mới / vừa trống chỗ → hỏi DB ngay thay vì đợi hết nhịp */
  private wake(): void {
    this.idleDelay = POLL_BUSY_MS;
    this.wakeSleeper?.();
  }

  private runningIn(queue: QueueName): number {
    let n = 0;
    for (const r of this.running.values()) if (r.queue === queue) n++;
    return n;
  }

  /** Lấy việc cho mọi hàng đợi còn chỗ trống; trả về promise thực thi của từng việc vừa lấy */
  private async claimAvailable(options: RunOptions = {}): Promise<Promise<void>[]> {
    const started: Promise<void>[] = [];
    for (const queue of options.queues ?? this.settings.queues) {
      if (this.stopping && !options.queues && !options.types) break;
      const free = this.settings.concurrency[queue] - this.runningIn(queue);
      if (free <= 0) continue;
      const rows = await this.claim(queue, free, options.types);
      for (const row of rows) started.push(this.start(row));
    }
    return started;
  }

  private claim(queue: QueueName, limit: number, types?: string[]): Promise<ClaimedRow[]> {
    const typeFilter = types?.length ? types : null;
    const now = new Date();
    return this.prisma.$queryRaw<ClaimedRow[]>`
      UPDATE background_jobs
      SET status = 'RUNNING', locked_at = ${now}::timestamptz, locked_by = ${this.workerId}, attempts = attempts + 1,
          updated_at = ${now}::timestamptz
      WHERE id IN (
        SELECT id FROM background_jobs
        WHERE status = 'PENDING' AND run_at <= ${now}::timestamptz AND queue = ANY(${[queue]}::text[])
          AND (${typeFilter}::text[] IS NULL OR type = ANY(${typeFilter}::text[]))
        ORDER BY priority DESC, run_at
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}::int
      )
      RETURNING id, queue, type, payload, attempts, max_attempts AS "maxAttempts", created_by AS "createdBy"`;
  }

  private start(row: ClaimedRow): Promise<void> {
    const id = BigInt(row.id);
    const promise = this.execute({ ...row, id, createdBy: row.createdBy === null ? null : BigInt(row.createdBy) })
      .catch((err: unknown) => this.logger.error(`Lỗi ngoài dự kiến khi chạy việc #${id}: ${(err as Error).message}`))
      .finally(() => {
        this.running.delete(id);
        this.wake();
      });
    this.running.set(id, { queue: row.queue as QueueName, promise });
    return promise;
  }

  private async execute(row: ClaimedRow): Promise<void> {
    const startedAt = Date.now();
    await this.publish(row.id);
    const handler = this.handlers.get(row.type);
    let outcome: JobOutcome;
    try {
      if (!handler) throw new PermanentJobError(MISSING_HANDLER_ERROR);
      const value = await handler(this.context(row));
      const result = toJsonValue<Prisma.InputJsonValue | null>(value);
      const { count } = await this.prisma.backgroundJob.updateMany({
        where: { id: row.id, status: JobStatus.RUNNING, lockedBy: this.workerId },
        data: {
          status: JobStatus.SUCCEEDED,
          result: result === null ? Prisma.DbNull : result,
          progress: 100,
          finishedAt: new Date(),
          lockedAt: null,
          lockedBy: null,
        },
      });
      outcome = count ? 'succeeded' : 'cancelled';
    } catch (error) {
      outcome = await this.recordFailure(row, error);
    }
    this.metrics?.observeJob(row.queue, row.type, outcome, Date.now() - startedAt);
    await this.publish(row.id);
  }

  private async recordFailure(row: ClaimedRow, error: unknown): Promise<JobOutcome> {
    const decision = decideFailure(error, row.attempts, row.maxAttempts);
    const lastError = formatLastError(error);
    const where = { id: row.id, status: JobStatus.RUNNING, lockedBy: this.workerId };
    const { count } = await this.prisma.backgroundJob.updateMany({
      where,
      data:
        decision.status === 'FAILED'
          ? { status: JobStatus.FAILED, lastError, finishedAt: new Date(), lockedAt: null, lockedBy: null }
          : {
              status: JobStatus.PENDING,
              lastError,
              runAt: new Date(Date.now() + decision.delayMs),
              lockedAt: null,
              lockedBy: null,
            },
    });
    // Không còn RUNNING của tiến trình này: đã bị hủy (hoặc bị coi là treo và trả về hàng đợi) → không ghi đè
    if (!count) return 'cancelled';
    const message = error instanceof Error ? error.message : String(error);
    const label = `việc #${row.id} (${row.type}) lần ${row.attempts}/${row.maxAttempts}`;
    if (decision.status === 'FAILED') {
      this.logger.warn(`Thất bại ${label}: ${message}`);
      return 'failed';
    }
    this.logger.warn(`Lỗi ${label}, thử lại sau ${Math.round(decision.delayMs / 1000)}s: ${message}`);
    return 'retried';
  }

  private context(row: ClaimedRow): JobContext<JobPayload> {
    return {
      id: row.id,
      type: row.type,
      payload: (row.payload ?? {}) as JobPayload,
      attempt: row.attempts,
      maxAttempts: row.maxAttempts,
      createdBy: row.createdBy,
      reportProgress: async (percent: number) => {
        const progress = Math.min(100, Math.max(0, Math.round(Number(percent) || 0)));
        const { count } = await this.prisma.backgroundJob.updateMany({
          where: { id: row.id, status: JobStatus.RUNNING, lockedBy: this.workerId },
          data: { progress },
        });
        if (count) await this.publish(row.id);
      },
      isCancelled: async () => {
        const job = await this.prisma.backgroundJob.findUnique({ where: { id: row.id }, select: { status: true } });
        return !job || job.status === JobStatus.CANCELLED;
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Bảo trì: việc treo, nhịp tim, chỉ số, dọn việc cũ
  // ---------------------------------------------------------------------------

  private async maintain(now = Date.now()): Promise<void> {
    if (this.running.size && now - this.lastHeartbeat >= this.settings.staleAfterMs / 3) {
      this.lastHeartbeat = now;
      await this.prisma.backgroundJob.updateMany({
        where: { id: { in: [...this.running.keys()] }, lockedBy: this.workerId, status: JobStatus.RUNNING },
        data: { lockedAt: new Date() },
      });
    }
    if (now - this.lastMaintenance < MAINTENANCE_EVERY_MS) return;
    this.lastMaintenance = now;
    await this.recoverStale();
    await this.reportDepth();
  }

  /**
   * Việc RUNNING mà tiến trình giữ nó không còn "nhịp tim" (chết / bị kill) quá JOB_STALE_AFTER_MS:
   * còn lượt → về PENDING chạy lại ngay; hết lượt → FAILED.
   */
  async recoverStale(): Promise<number> {
    const now = new Date();
    const lastError = `${STALE_JOB_ERROR}\nlocked_at quá ${this.settings.staleAfterMs}ms không có nhịp tim`;
    const rows = await this.prisma.$queryRaw<{ id: bigint }[]>`
      UPDATE background_jobs
      SET status = CASE WHEN attempts >= max_attempts THEN 'FAILED'::"JobStatus" ELSE 'PENDING'::"JobStatus" END,
          finished_at = CASE WHEN attempts >= max_attempts THEN ${now}::timestamptz ELSE NULL END,
          last_error = ${lastError},
          locked_at = NULL, locked_by = NULL, run_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
      WHERE status = 'RUNNING' AND locked_at < ${new Date(now.getTime() - this.settings.staleAfterMs)}::timestamptz
      RETURNING id`;
    if (rows.length) {
      this.logger.warn(`Đã phục hồi ${rows.length} việc nền bị treo (tiến trình xử lý đã dừng)`);
      for (const r of rows) await this.publish(BigInt(r.id));
    }
    return rows.length;
  }

  private async reportDepth(): Promise<void> {
    if (!this.metrics) return;
    const groups = await this.prisma.backgroundJob.groupBy({
      by: ['queue', 'status'],
      where: { status: { in: [JobStatus.PENDING, JobStatus.RUNNING] } },
      _count: { _all: true },
    });
    for (const queue of QUEUE_NAMES) {
      const count = (status: JobStatus) =>
        groups.find((g) => g.queue === queue && g.status === status)?._count._all ?? 0;
      this.metrics.setQueueDepth(queue, count(JobStatus.PENDING), count(JobStatus.RUNNING));
    }
  }

  /** Dọn việc đã kết thúc quá JOB_RETENTION_DAYS — mỗi ngày, chỉ một instance chạy mỗi lượt */
  @Cron('41 4 * * *', { waitForCompletion: true, timeZone: APP_TIME_ZONE }) // giờ Việt Nam, không theo giờ máy chủ
  async purgeFinishedJobs(): Promise<number> {
    const run = () => this.deleteFinished();
    try {
      return (this.locks ? await this.locks.runExclusive('jobs-retention', 30 * 60_000, run) : await run()) ?? 0;
    } catch (err) {
      this.logger.warn(`Không dọn được việc nền cũ: ${(err as Error).message}`);
      return 0;
    }
  }

  async deleteFinished(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - this.settings.retentionDays * 24 * 60 * 60_000);
    const { count } = await this.prisma.backgroundJob.deleteMany({
      where: {
        status: { in: [JobStatus.SUCCEEDED, JobStatus.FAILED, JobStatus.CANCELLED] },
        finishedAt: { lt: cutoff },
      },
    });
    if (count) this.logger.log(`Đã dọn ${count} việc nền kết thúc trước ${cutoff.toISOString()}`);
    return count;
  }

  // ---------------------------------------------------------------------------
  // Đẩy tiến độ qua kênh thời gian thực
  // ---------------------------------------------------------------------------

  /**
   * Lấy gateway Socket.IO TRỄ qua ModuleRef (không import NotificationModule): NotificationModule tiêm JobQueue
   * nên import thẳng sẽ tạo vòng phụ thuộc module. Không có gateway (kiểm thử, script) → bỏ qua.
   */
  private gateway(): UserEmitter | null {
    if (this.emitter === undefined) {
      try {
        this.emitter = this.moduleRef?.get(NotificationGateway, { strict: false }) ?? null;
      } catch {
        this.emitter = null;
      }
    }
    return this.emitter;
  }

  /** Gửi `job:update` (hình dạng JobView) cho người tạo việc; lỗi chỉ ghi log */
  private async publish(id: bigint): Promise<void> {
    const gateway = this.gateway();
    if (!gateway) return;
    try {
      const row = await this.prisma.backgroundJob.findUnique({ where: { id }, select: JOB_VIEW_SELECT });
      if (!row?.createdBy) return;
      gateway.emitToUser(row.createdBy, 'job:update', toJobView(row));
    } catch (err) {
      this.logger.debug(`Không gửi được job:update cho việc #${id}: ${(err as Error).message}`);
    }
  }
}

