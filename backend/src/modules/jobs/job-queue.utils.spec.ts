import { describe, expect, it } from 'vitest';
import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { PermanentJobError } from '../../common/jobs/job-queue.js';
import {
  GENERIC_JOB_ERROR,
  computeRetryDelayMs,
  decideFailure,
  formatLastError,
  parseConcurrency,
  parseQueues,
  publicPartOfLastError,
  toJobView,
  toJsonValue,
} from './job-queue.utils.js';

describe('retry backoff (NC-A3)', () => {
  it('grows exponentially from 5s with jitter between 50% and 100% of the step', () => {
    expect(computeRetryDelayMs(1, () => 0)).toBe(2_500);
    expect(computeRetryDelayMs(1, () => 1)).toBe(5_000);
    expect(computeRetryDelayMs(2, () => 1)).toBe(10_000);
    expect(computeRetryDelayMs(3, () => 0.5)).toBe(15_000);
  });

  it('is capped at 10 minutes', () => {
    expect(computeRetryDelayMs(30, () => 1)).toBe(600_000);
  });
});

describe('decideFailure', () => {
  it('retries transient errors while attempts remain, then fails', () => {
    expect(decideFailure(new Error('ECONNRESET'), 1, 3, () => 1)).toEqual({ status: 'PENDING', delayMs: 5_000 });
    expect(decideFailure(new Error('ECONNRESET'), 3, 3)).toEqual({ status: 'FAILED' });
  });

  it('fails immediately on PermanentJobError and 4xx HttpException, but retries 5xx', () => {
    expect(decideFailure(new PermanentJobError('Bài tập không còn tồn tại'), 1, 5)).toEqual({ status: 'FAILED' });
    expect(decideFailure(new BadRequestException('Sai dữ liệu'), 1, 5)).toEqual({ status: 'FAILED' });
    expect(decideFailure(new InternalServerErrorException('x'), 1, 5).status).toBe('PENDING');
  });
});

describe('error messages shown to users', () => {
  it('uses the Vietnamese message of PermanentJobError / 4xx, generic text for anything else', () => {
    expect(publicPartOfLastError(formatLastError(new PermanentJobError('Đề kiểm tra đã bị xóa')))).toBe(
      'Đề kiểm tra đã bị xóa',
    );
    expect(publicPartOfLastError(formatLastError(new BadRequestException('Khóa học đã lưu trữ')))).toBe(
      'Khóa học đã lưu trữ',
    );
    const internal = formatLastError(new Error('relation "users" does not exist'));
    expect(publicPartOfLastError(internal)).toBe(GENERIC_JOB_ERROR);
    // Chi tiết nội bộ vẫn được lưu để gỡ lỗi
    expect(internal).toContain('relation "users" does not exist');
  });

  it('JobView exposes error only for FAILED and result only for SUCCEEDED', () => {
    const base = {
      id: 7n,
      queue: 'ai',
      type: 'ai.generate',
      progress: null,
      attempts: 1,
      createdAt: new Date('2026-11-30T00:00:00Z'),
      finishedAt: null,
      result: { ok: true },
      lastError: `${GENERIC_JOB_ERROR}\nError: secret stack`,
    };
    const failed = toJobView({ ...base, status: 'FAILED' });
    expect(failed).toMatchObject({ id: '7', status: 'FAILED', error: GENERIC_JOB_ERROR, result: null });
    expect(JSON.stringify(failed)).not.toContain('secret stack');
    expect(toJobView({ ...base, status: 'SUCCEEDED' })).toMatchObject({ result: { ok: true }, error: null });
    expect(toJobView({ ...base, status: 'PENDING' })).toMatchObject({ result: null, error: null });
  });
});

describe('config parsing and JSON payloads', () => {
  it('converts BigInt to string and Date to ISO in payloads', () => {
    expect(toJsonValue({ courseId: 12n, at: new Date('2026-01-01T00:00:00Z'), skip: undefined })).toEqual({
      courseId: '12',
      at: '2026-01-01T00:00:00.000Z',
    });
    expect(toJsonValue(undefined)).toBeNull();
  });

  it('parses JOB_CONCURRENCY overrides and JOB_WORKER_QUEUES', () => {
    expect(parseConcurrency('ai=1, export=3, bogus=9, mail=x')).toMatchObject({ ai: 1, export: 3, mail: 4, notify: 4 });
    expect(parseQueues('ai, mail ,unknown')).toEqual(['ai', 'mail']);
    expect(parseQueues('')).toHaveLength(6);
  });
});
