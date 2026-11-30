import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Hàng đợi công việc nền (NC-A3) — HỢP ĐỒNG dùng chung.
 * Cài đặt: `PgJobQueueService` (bảng `background_jobs`, lấy việc bằng `FOR UPDATE SKIP LOCKED`),
 * cung cấp qua `JobsModule` toàn cục với token là chính lớp trừu tượng `JobQueue`.
 *
 * Cách dùng trong module nghiệp vụ:
 *   constructor(private readonly jobs: JobQueue) {}
 *   onModuleInit() { this.jobs.registerHandler('notify.announcement', (ctx) => this.deliver(ctx.payload)); }
 *   // trong giao dịch nghiệp vụ → đóng vai trò outbox: việc chỉ tồn tại khi giao dịch commit
 *   await this.jobs.enqueue({ queue: 'notify', type: 'notify.announcement', payload: { announcementId } }, tx);
 */
export type QueueName = 'ai' | 'notify' | 'mail' | 'export' | 'finalize' | 'maintenance';

/** Payload và kết quả phải tuần tự hóa được sang JSON — BigInt truyền dưới dạng chuỗi */
export type JobPayload = Record<string, unknown>;

export interface EnqueueInput {
  queue: QueueName;
  /** Tên loại việc, dạng `<queue>.<việc>`, vd. `ai.generate-questions`, `mail.send`, `export.submissions-zip` */
  type: string;
  payload: JobPayload;
  /** Người tạo — nhận sự kiện tiến độ `job:update` qua kênh thời gian thực và được xem `GET /jobs/:id` */
  createdBy?: bigint | null;
  /** Trùng khóa với việc đã có (mọi trạng thái) → không tạo mới, trả về việc cũ */
  dedupeKey?: string;
  /** Mặc định 3; việc gọi AI tốn phí nên đặt 1 */
  maxAttempts?: number;
  /** Chạy sau thời điểm này (hẹn giờ); mặc định ngay */
  runAt?: Date;
  /** Số lớn chạy trước; mặc định 0 */
  priority?: number;
}

export interface EnqueuedJob {
  id: bigint;
  /** false khi `dedupeKey` trùng và trả về việc đã có */
  created: boolean;
}

export interface JobContext<P extends JobPayload = JobPayload> {
  id: bigint;
  type: string;
  payload: P;
  /** Lần chạy hiện tại, bắt đầu từ 1 */
  attempt: number;
  maxAttempts: number;
  createdBy: bigint | null;
  /** Báo tiến độ 0..100 (ghi DB + đẩy `job:update` cho người tạo) */
  reportProgress(percent: number): Promise<void>;
  /** true khi việc đã bị hủy — việc chạy lâu nên kiểm tra định kỳ và dừng sớm */
  isCancelled(): Promise<boolean>;
}

/** Giá trị trả về được lưu vào cột `result` và gửi kèm sự kiện hoàn tất */
export type JobHandler<P extends JobPayload = JobPayload> = (ctx: JobContext<P>) => Promise<unknown>;

/** Ném lỗi này để đánh dấu thất bại ngay, không thử lại (vd. dữ liệu không còn tồn tại, lỗi nghiệp vụ) */
export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentJobError';
  }
}

export type JobStatusValue = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

/** Hình dạng trả về của `GET /api/jobs/:id` và payload sự kiện Socket.IO `job:update` */
export interface JobView {
  id: string;
  queue: QueueName;
  type: string;
  status: JobStatusValue;
  progress: number | null;
  result: unknown;
  /** Thông báo lỗi tiếng Việt, an toàn để hiển thị cho người dùng */
  error: string | null;
  attempts: number;
  createdAt: string;
  finishedAt: string | null;
}

export abstract class JobQueue {
  abstract enqueue(input: EnqueueInput, tx?: Prisma.TransactionClient): Promise<EnqueuedJob>;
  abstract registerHandler<P extends JobPayload = JobPayload>(type: string, handler: JobHandler<P>): void;
  /** Trạng thái việc; `viewerId` khác người tạo và không phải quản trị → null (không lộ việc của người khác) */
  abstract getJob(id: bigint, viewerId: bigint, viewerIsAdmin: boolean): Promise<JobView | null>;
  abstract cancel(id: bigint, viewerId: bigint, viewerIsAdmin: boolean): Promise<boolean>;
}
