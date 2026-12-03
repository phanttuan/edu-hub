import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  ConflictException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { JobQueue, PermanentJobError, type JobContext } from '../../common/jobs/job-queue.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';
import { SubmissionService } from './submission.service.js';

export const SUBMISSIONS_ZIP_JOB = 'export.submissions-zip';
export const SUBMISSIONS_ZIP_CLEANUP_JOB = 'maintenance.submissions-zip-cleanup';
/** Tệp ZIP tải được trong 24 giờ, sau đó bị xóa khỏi kho lưu trữ */
export const SUBMISSIONS_ZIP_TTL_MS = 24 * 60 * 60 * 1000;
/** Thư mục tạm khi không cấu hình Cloudinary (môi trường phát triển / một máy chủ) */
export const LOCAL_EXPORT_DIR = join(tmpdir(), 'eduhub-exports');

interface ZipJobPayload extends Record<string, unknown> {
  courseId: string;
  assignmentId: string;
}

export interface SubmissionsZipResult {
  fileName: string;
  /** Đường dẫn API tải tệp (cần đăng nhập, chỉ người tạo việc / quản trị viên) */
  downloadUrl: string;
  expiresAt: string;
  /** Số bài nộp đã đóng gói */
  fileCount: number;
  assignmentId: string;
  /** Nơi lưu: `cloudinary` (dùng chung mọi máy chủ) hoặc `local` (thư mục tạm của máy chạy việc) */
  storage: 'cloudinary' | 'local';
}

const zipPath = (jobId: bigint | string) => join(LOCAL_EXPORT_DIR, `submissions-${jobId.toString()}.zip`);
/** public_id cố định theo mã việc → tải về không cần lưu khóa riêng; delivery `authenticated` nên chỉ tải được qua URL ký */
const zipStorageKey = (jobId: bigint | string) => `raw:classroom-hub/exports/submissions/job-${jobId.toString()}.zip`;

/**
 * Nén tệp bài nộp chạy nền (NC-A3, hàng đợi `export`): API trả 202 + mã việc ngay, việc tạo ZIP (tải từng tệp
 * từ Cloudinary) không còn giữ một yêu cầu HTTP hàng phút và không mất khi máy chủ triển khai lại.
 * Kết quả lưu ở Cloudinary (raw, `authenticated`, xóa sau 24 giờ) — không có Cloudinary thì ở thư mục tạm.
 */
@Injectable()
export class SubmissionExportService implements OnModuleInit {
  private readonly logger = new Logger(SubmissionExportService.name);

  constructor(
    private readonly submissions: SubmissionService,
    private readonly cloudinary: CloudinaryService,
    // Tùy chọn để ứng dụng vẫn khởi động khi chưa nạp module hàng đợi; khi đó tạo gói trả 503
    @Optional() private readonly jobs?: JobQueue,
  ) {}

  onModuleInit() {
    this.jobs?.registerHandler<ZipJobPayload>(SUBMISSIONS_ZIP_JOB, (ctx) => this.runExport(ctx));
    this.jobs?.registerHandler<{ jobId: string }>(SUBMISSIONS_ZIP_CLEANUP_JOB, (ctx) => this.cleanup(ctx.payload.jobId));
  }

  private get queue(): JobQueue {
    if (!this.jobs) throw new ServiceUnavailableException('Hàng đợi công việc chưa sẵn sàng, vui lòng thử lại sau');
    return this.jobs;
  }

  /** Xếp việc tạo gói ZIP — kiểm tra bài tập trước để lỗi quyền / không tồn tại trả về ngay */
  async requestExport(courseId: bigint, assignmentId: bigint, userId: bigint) {
    // Ném 404 nếu bài tập không thuộc khóa học / đã vào thùng rác
    await this.submissions.assertAssignmentExists(courseId, assignmentId);
    const job = await this.queue.enqueue({
      queue: 'export',
      type: SUBMISSIONS_ZIP_JOB,
      payload: { courseId: courseId.toString(), assignmentId: assignmentId.toString() },
      createdBy: userId,
      // Bấm hai lần trong cùng một phút → dùng lại việc đang có
      dedupeKey: `submissions-zip:${assignmentId}:${userId}:${Math.floor(Date.now() / 60_000)}`,
    });
    return { jobId: job.id.toString() };
  }

  private async runExport(ctx: JobContext<ZipJobPayload>): Promise<SubmissionsZipResult> {
    const courseId = BigInt(ctx.payload.courseId);
    const assignmentId = BigInt(ctx.payload.assignmentId);
    await this.sweepLocalFiles();

    let built: Awaited<ReturnType<SubmissionService['buildSubmissionsArchive']>>;
    try {
      built = await this.submissions.buildSubmissionsArchive(courseId, assignmentId, {
        // 0–90%: theo số bài đã xử lý; 90–100%: tải gói lên kho lưu trữ
        onProgress: (done, total) => ctx.reportProgress(Math.floor((done / Math.max(1, total)) * 90)),
        isCancelled: () => ctx.isCancelled(),
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw new PermanentJobError(error.message);
      throw error;
    }

    const path = zipPath(ctx.id);
    await mkdir(LOCAL_EXPORT_DIR, { recursive: true });
    try {
      await pipeline(built.archive, createWriteStream(path));
    } catch (error) {
      await rm(path, { force: true });
      throw error;
    }

    let storage: SubmissionsZipResult['storage'] = 'local';
    if (this.cloudinary.isConfigured()) {
      try {
        const key = zipStorageKey(ctx.id);
        await this.cloudinary.uploadFile(path, {
          publicId: this.cloudinary.parseStorageKey(key).publicId,
          resourceType: 'raw',
          deliveryType: 'authenticated',
        });
        storage = 'cloudinary';
      } finally {
        await rm(path, { force: true });
      }
    }
    await ctx.reportProgress(100);

    const expiresAt = new Date(Date.now() + SUBMISSIONS_ZIP_TTL_MS);
    // Dọn tệp khi hết hạn bằng một việc hẹn giờ (không cần tác vụ định kỳ riêng)
    await this.jobs
      ?.enqueue({
        queue: 'maintenance',
        type: SUBMISSIONS_ZIP_CLEANUP_JOB,
        payload: { jobId: ctx.id.toString() },
        runAt: expiresAt,
        dedupeKey: `submissions-zip-cleanup:${ctx.id}`,
      })
      .catch((error: unknown) => this.logger.warn(`Không hẹn được việc dọn gói bài nộp: ${(error as Error).message}`));

    return {
      fileName: built.fileName,
      downloadUrl: `/courses/${courseId}/assignments/${assignmentId}/submissions/export/${ctx.id}`,
      expiresAt: expiresAt.toISOString(),
      fileCount: built.total,
      assignmentId: assignmentId.toString(),
      storage,
    };
  }

  /**
   * Mở tệp ZIP đã tạo để tải về. Chỉ người tạo việc (giáo viên chủ khóa — CourseMemberGuard đã kiểm tra quyền trên
   * khóa học) hoặc quản trị viên; việc phải đúng loại, đúng bài tập, đã xong và chưa hết hạn.
   */
  async openExport(courseId: bigint, assignmentId: bigint, jobId: bigint, viewer: { id: bigint; isAdmin: boolean }) {
    await this.submissions.assertAssignmentExists(courseId, assignmentId);
    const job = await this.queue.getJob(jobId, viewer.id, viewer.isAdmin);
    const result = job?.result as SubmissionsZipResult | null | undefined;
    if (!job || job.type !== SUBMISSIONS_ZIP_JOB || (result && result.assignmentId !== assignmentId.toString())) {
      throw new NotFoundException('Không tìm thấy gói bài nộp');
    }
    if (job.status !== 'SUCCEEDED' || !result) {
      throw new ConflictException(
        job.status === 'FAILED' || job.status === 'CANCELLED'
          ? 'Tạo gói bài nộp không thành công, vui lòng tạo lại'
          : 'Gói bài nộp đang được tạo, vui lòng chờ',
      );
    }
    if (new Date(result.expiresAt).getTime() < Date.now()) {
      throw new GoneException('Gói bài nộp đã hết hạn, vui lòng tạo lại');
    }

    let stream: Readable;
    if (result.storage === 'cloudinary') {
      const signed = this.cloudinary.generateSignedUrl(zipStorageKey(jobId), { isDownload: true, expiresInSeconds: 300 });
      const res = await fetch(signed.url).catch(() => null);
      if (!res?.ok || !res.body) throw new GoneException('Gói bài nộp không còn trên kho lưu trữ, vui lòng tạo lại');
      stream = Readable.fromWeb(res.body as never);
    } else {
      const path = zipPath(jobId);
      // Thư mục tạm chỉ có trên máy đã chạy việc — chạy nhiều máy chủ thì phải cấu hình Cloudinary
      const exists = await stat(path).then(() => true, () => false);
      if (!exists) throw new GoneException('Gói bài nộp không còn trên máy chủ, vui lòng tạo lại');
      stream = createReadStream(path);
    }
    return { stream, fileName: result.fileName, fileCount: result.fileCount };
  }

  private async cleanup(jobId: string) {
    await rm(zipPath(jobId), { force: true });
    if (this.cloudinary.isConfigured()) await this.cloudinary.destroy(zipStorageKey(jobId));
    return { removed: true };
  }

  /** Dọn tệp tạm quá hạn còn sót (máy chủ khởi động lại trước giờ dọn) */
  private async sweepLocalFiles() {
    const names = await readdir(LOCAL_EXPORT_DIR).catch(() => [] as string[]);
    const cutoff = Date.now() - SUBMISSIONS_ZIP_TTL_MS;
    for (const name of names) {
      if (!/^submissions-\d+\.zip$/.test(name)) continue;
      const path = join(LOCAL_EXPORT_DIR, name);
      const info = await stat(path).catch(() => null);
      if (info && info.mtimeMs < cutoff) await rm(path, { force: true });
    }
  }
}
