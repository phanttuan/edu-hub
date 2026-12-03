import { describe, expect, it } from 'vitest';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { buildStoragePublicId, resolveUploadMaxBytes, resolveUploadRule, uploadFolder } from './upload-rules.js';

const MB = 1024 * 1024;

describe('resolveUploadRule (NC-A8)', () => {
  it('stores lesson / submission / teaching-plan files privately with a MIME derived from the extension', () => {
    expect(resolveUploadRule('lesson-file', { fileName: 'Bài 1.pdf', mimeType: 'text/html', fileSize: 1000 }, 20 * MB)).toEqual({
      mimeType: 'application/pdf',
      resourceType: 'raw',
      deliveryType: 'authenticated',
      maxBytes: 20 * MB,
    });
    expect(resolveUploadRule('submission-file', { fileName: 'video.mp4', mimeType: 'video/mp4', fileSize: 1 }, 20 * MB)).toMatchObject({
      resourceType: 'video',
    });
    expect(
      resolveUploadRule('teaching-plan-source', { fileName: 'ghi-chu.abc', mimeType: 'text/html', fileSize: 1 }, 20 * MB),
    ).toMatchObject({ mimeType: 'application/octet-stream', resourceType: 'raw' });
  });

  it('blocks executable / script extensions and oversized files like the server-side upload', () => {
    expect(() => resolveUploadRule('submission-file', { fileName: 'bai-lam.exe', mimeType: '', fileSize: 1 }, MB)).toThrow(
      BadRequestException,
    );
    expect(() => resolveUploadRule('lesson-file', { fileName: 'a.svg', mimeType: 'image/svg+xml', fileSize: 1 }, MB)).toThrow(
      BadRequestException,
    );
    expect(() => resolveUploadRule('lesson-file', { fileName: 'a.pdf', mimeType: '', fileSize: MB + 1 }, MB)).toThrow(
      PayloadTooLargeException,
    );
    expect(() => resolveUploadRule('lesson-file', { fileName: 'a.pdf', mimeType: '', fileSize: 0 }, MB)).toThrow(BadRequestException);
    expect(() => resolveUploadRule('lesson-file', { fileName: '../x.pdf', mimeType: '', fileSize: 1 }, MB)).toThrow(
      BadRequestException,
    );
  });

  it('allows only PNG / JPEG / GIF / WEBP up to 5MB for content images, stored publicly', () => {
    expect(resolveUploadRule('content-image', { fileName: 'anh.png', mimeType: 'image/png', fileSize: 1 }, MB)).toEqual({
      mimeType: 'image/png',
      resourceType: 'image',
      deliveryType: 'upload',
      maxBytes: 5 * MB,
    });
    expect(() => resolveUploadRule('content-image', { fileName: 'a.pdf', mimeType: 'application/pdf', fileSize: 1 }, MB)).toThrow(
      BadRequestException,
    );
    expect(() => resolveUploadRule('content-image', { fileName: 'a.jpg', mimeType: 'image/jpeg', fileSize: 5 * MB + 1 }, 50 * MB)).toThrow(
      PayloadTooLargeException,
    );
  });

  it('reads UPLOAD_MAX_FILE_MB with a 20MB default and a 100MB ceiling', () => {
    expect(resolveUploadMaxBytes(undefined)).toBe(20 * MB);
    expect(resolveUploadMaxBytes('10')).toBe(10 * MB);
    expect(resolveUploadMaxBytes('500')).toBe(100 * MB);
  });
});

describe('storage keys', () => {
  it('server-chosen public_id: folder by purpose, random part, slug, extension only for raw', () => {
    const id = buildStoragePublicId(uploadFolder('lesson-file', 7n), 'Bài giảng Chương 1.PDF', true, 'abcd1234');
    expect(id).toMatch(/^classroom-hub\/lessons\/direct\/7\/\d+-abcd1234-bai-giang-chuong-1\.pdf$/);
    expect(buildStoragePublicId(uploadFolder('content-image', 7n), 'Ảnh.png', false, 'r')).toMatch(
      /^classroom-hub\/content-images\/u7\/\d+-r-anh$/,
    );
  });
});
