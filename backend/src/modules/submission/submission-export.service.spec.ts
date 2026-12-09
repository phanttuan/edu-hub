import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictException, GoneException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import archiver from 'archiver';
import type { JobContext, JobQueue } from '../../common/jobs/job-queue.js';
import { PermanentJobError } from '../../common/jobs/job-queue.js';
import type { CloudinaryService } from '../resource/cloudinary.service.js';
import type { SubmissionService } from './submission.service.js';
import {
  LOCAL_EXPORT_DIR,
  SUBMISSIONS_ZIP_CLEANUP_JOB,
  SUBMISSIONS_ZIP_JOB,
  SubmissionExportService,
  type SubmissionsZipResult,
} from './submission-export.service.js';

/** Gói zip thật với một mục, giống buildSubmissionsArchive */
function fakeArchive() {
  const archive = archiver('zip');
  archive.append('bài làm', { name: 'Học viên A (a@x.vn)/bai-lam.html' });
  void archive.finalize();
  return archive;
}

const streamToBuffer = async (stream: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
};

describe('SubmissionExportService (NC-A3: nén tệp bài nộp chạy nền)', () => {
  let submissions: { assertAssignmentExists: ReturnType<typeof vi.fn>; buildSubmissionsArchive: ReturnType<typeof vi.fn> };
  let cloudinary: {
    isConfigured: ReturnType<typeof vi.fn>;
    uploadFile: ReturnType<typeof vi.fn>;
    parseStorageKey: (key: string) => { resourceType: string; publicId: string };
    generateSignedUrl: ReturnType<typeof vi.fn>;
    destroy: ReturnType<typeof vi.fn>;
  };
  let jobs: {
    enqueue: ReturnType<typeof vi.fn>;
    registerHandler: ReturnType<typeof vi.fn>;
    getJob: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
  };
  let service: SubmissionExportService;
  const handlers = new Map<string, (ctx: JobContext) => Promise<unknown>>();

  const ctx = (id: bigint, progress: number[] = []): JobContext => ({
    id,
    type: SUBMISSIONS_ZIP_JOB,
    payload: { courseId: '1', assignmentId: '100' },
    attempt: 1,
    maxAttempts: 3,
    createdBy: 7n,
    reportProgress: async (p: number) => void progress.push(p),
    isCancelled: async () => false,
  });

  beforeEach(() => {
    handlers.clear();
    submissions = {
      assertAssignmentExists: vi.fn().mockResolvedValue(undefined),
      buildSubmissionsArchive: vi.fn(async (_c: bigint, _a: bigint, options: { onProgress?: (d: number, t: number) => unknown }) => {
        await options.onProgress?.(1, 2);
        await options.onProgress?.(2, 2);
        return { archive: fakeArchive(), fileName: 'Bai-tap-1-bai-nop.zip', total: 2 };
      }),
    };
    cloudinary = {
      isConfigured: vi.fn().mockReturnValue(false),
      uploadFile: vi.fn().mockResolvedValue({ storageKey: 'raw:x', secureUrl: '', bytes: 1 }),
      parseStorageKey: (key: string) => ({ resourceType: key.split(':')[0], publicId: key.split(':')[1] }),
      generateSignedUrl: vi.fn().mockReturnValue({ url: 'https://api.cloudinary.example/zip' }),
      destroy: vi.fn().mockResolvedValue(undefined),
    };
    jobs = {
      enqueue: vi.fn().mockResolvedValue({ id: 900n, created: true }),
      registerHandler: vi.fn((type: string, handler: (ctx: JobContext) => Promise<unknown>) => handlers.set(type, handler)),
      getJob: vi.fn(),
      cancel: vi.fn(),
    };
    service = new SubmissionExportService(
      submissions as unknown as SubmissionService,
      cloudinary as unknown as CloudinaryService,
      jobs as unknown as JobQueue,
    );
    service.onModuleInit();
  });

  it('POST export → xếp việc export.submissions-zip của người tạo, trả jobId', async () => {
    await expect(service.requestExport(1n, 100n, 7n)).resolves.toEqual({ jobId: '900' });
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        queue: 'export',
        type: SUBMISSIONS_ZIP_JOB,
        payload: { courseId: '1', assignmentId: '100' },
        createdBy: 7n,
        dedupeKey: expect.stringMatching(/^submissions-zip:100:7:\d+$/),
      }),
    );
  });

  it('bài tập không tồn tại / trong thùng rác → 404, không xếp việc; chưa có hàng đợi → 503', async () => {
    submissions.assertAssignmentExists.mockRejectedValueOnce(new NotFoundException('Bài tập không tồn tại'));
    await expect(service.requestExport(1n, 100n, 7n)).rejects.toBeInstanceOf(NotFoundException);
    expect(jobs.enqueue).not.toHaveBeenCalled();

    const noQueue = new SubmissionExportService(submissions as never, cloudinary as never, undefined);
    await expect(noQueue.requestExport(1n, 100n, 7n)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('không có Cloudinary: tạo ZIP vào thư mục tạm, báo tiến độ theo số bài, hẹn việc dọn, tải lại được', async () => {
    const progress: number[] = [];
    const result = (await handlers.get(SUBMISSIONS_ZIP_JOB)!(ctx(901n, progress))) as SubmissionsZipResult;

    expect(result).toMatchObject({
      fileName: 'Bai-tap-1-bai-nop.zip',
      downloadUrl: '/courses/1/assignments/100/submissions/export/901',
      fileCount: 2,
      assignmentId: '100',
      storage: 'local',
    });
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect(progress).toEqual([45, 90, 100]);
    expect(jobs.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ queue: 'maintenance', type: SUBMISSIONS_ZIP_CLEANUP_JOB, payload: { jobId: '901' } }),
    );

    jobs.getJob.mockResolvedValue({ type: SUBMISSIONS_ZIP_JOB, status: 'SUCCEEDED', result });
    const opened = await service.openExport(1n, 100n, 901n, { id: 7n, isAdmin: false });
    expect(jobs.getJob).toHaveBeenCalledWith(901n, 7n, false);
    expect((await streamToBuffer(opened.stream)).subarray(0, 2).toString()).toBe('PK');

    // Việc dọn xóa tệp
    await handlers.get(SUBMISSIONS_ZIP_CLEANUP_JOB)!({ ...ctx(902n), payload: { jobId: '901' } });
    expect(existsSync(`${LOCAL_EXPORT_DIR}/submissions-901.zip`)).toBe(false);
  });

  it('có Cloudinary: tải gói lên raw / authenticated rồi xóa tệp tạm', async () => {
    cloudinary.isConfigured.mockReturnValue(true);
    const result = (await handlers.get(SUBMISSIONS_ZIP_JOB)!(ctx(903n))) as SubmissionsZipResult;
    expect(result.storage).toBe('cloudinary');
    expect(cloudinary.uploadFile).toHaveBeenCalledWith(expect.stringContaining('submissions-903.zip'), {
      publicId: 'classroom-hub/exports/submissions/job-903.zip',
      resourceType: 'raw',
      deliveryType: 'authenticated',
    });
    expect(existsSync(`${LOCAL_EXPORT_DIR}/submissions-903.zip`)).toBe(false);
  });

  it('bài tập đã bị xóa khi việc chạy → thất bại ngay (không thử lại)', async () => {
    submissions.buildSubmissionsArchive.mockRejectedValueOnce(new NotFoundException('Bài tập không tồn tại'));
    await expect(handlers.get(SUBMISSIONS_ZIP_JOB)!(ctx(904n))).rejects.toBeInstanceOf(PermanentJobError);
  });

  it('tải gói: việc của người khác / sai loại → 404, chưa xong → 409, hết hạn → 410', async () => {
    jobs.getJob.mockResolvedValueOnce(null);
    await expect(service.openExport(1n, 100n, 905n, { id: 8n, isAdmin: false })).rejects.toBeInstanceOf(NotFoundException);

    jobs.getJob.mockResolvedValueOnce({ type: 'ai.item-advice', status: 'SUCCEEDED', result: {} });
    await expect(service.openExport(1n, 100n, 905n, { id: 7n, isAdmin: false })).rejects.toBeInstanceOf(NotFoundException);

    jobs.getJob.mockResolvedValueOnce({ type: SUBMISSIONS_ZIP_JOB, status: 'RUNNING', result: null });
    await expect(service.openExport(1n, 100n, 905n, { id: 7n, isAdmin: false })).rejects.toBeInstanceOf(ConflictException);

    const expired = { assignmentId: '100', expiresAt: new Date(Date.now() - 1000).toISOString(), storage: 'local' };
    jobs.getJob.mockResolvedValueOnce({ type: SUBMISSIONS_ZIP_JOB, status: 'SUCCEEDED', result: expired });
    await expect(service.openExport(1n, 100n, 905n, { id: 7n, isAdmin: false })).rejects.toBeInstanceOf(GoneException);

    // Gói của bài tập khác
    jobs.getJob.mockResolvedValueOnce({ type: SUBMISSIONS_ZIP_JOB, status: 'SUCCEEDED', result: { ...expired, assignmentId: '101' } });
    await expect(service.openExport(1n, 100n, 905n, { id: 7n, isAdmin: false })).rejects.toBeInstanceOf(NotFoundException);
    await rm(`${LOCAL_EXPORT_DIR}/submissions-905.zip`, { force: true });
  });
});
