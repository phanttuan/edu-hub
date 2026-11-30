import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryFileUploadsService } from './cloudinary-file-uploads.service.js';

const CONFIGURED = {
  CLOUDINARY_CLOUD_NAME: 'demo-cloud',
  CLOUDINARY_API_KEY: '123456',
  CLOUDINARY_API_SECRET: 'top-secret',
  UPLOAD_MAX_FILE_MB: '10',
};

function makePrisma() {
  return {
    fileUpload: {
      create: vi.fn().mockResolvedValue({ id: 15n }),
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

class TestUploads extends CloudinaryFileUploadsService {
  resource: { bytes?: number; format?: string; secure_url?: string } = {};
  head = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj\n');
  destroyed: string[] = [];
  protected override async fetchResource() {
    return this.resource;
  }
  protected override async readHead() {
    return this.head;
  }
}

function make(env: Record<string, string> = CONFIGURED, prisma = makePrisma()) {
  const service = new TestUploads(prisma as never, { get: (k: string) => env[k] } as never);
  vi.spyOn(cloudinary.uploader, 'destroy').mockImplementation((async (id: string) => {
    service.destroyed.push(id);
    return { result: 'ok' };
  }) as never);
  return { service, prisma };
}

const pendingRow = (over: Record<string, unknown> = {}) => ({
  id: 15n,
  ownerId: 3n,
  purpose: 'lesson-file',
  storageKey: 'raw:classroom-hub/lessons/direct/3/1-ab-de-cuong.pdf',
  resourceType: 'raw',
  fileName: 'Đề cương.pdf',
  mimeType: 'application/pdf',
  fileSizeBytes: 100n,
  status: 'PENDING',
  createdAt: new Date(),
  attachedAt: null,
  ...over,
});

describe('CloudinaryFileUploadsService.sign (NC-A8)', () => {
  it('falls back to multipart when Cloudinary is not configured (after validating the file)', async () => {
    const { service, prisma } = make({});
    expect(await service.sign(3n, { purpose: 'lesson-file', fileName: 'a.pdf', mimeType: 'application/pdf', fileSize: 10 })).toEqual({
      mode: 'multipart',
    });
    expect(prisma.fileUpload.create).not.toHaveBeenCalled();
    await expect(service.sign(3n, { purpose: 'lesson-file', fileName: 'a.exe', mimeType: '', fileSize: 10 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('records a PENDING upload and returns a valid Cloudinary signature for a server-chosen public_id', async () => {
    const { service, prisma } = make();
    const signed = await service.sign(3n, { purpose: 'submission-file', fileName: 'Bài làm.docx', mimeType: 'x', fileSize: 2048 });
    if (signed.mode !== 'direct') throw new Error('expected direct');
    expect(signed.uploadId).toBe('15');
    expect(signed.uploadUrl).toBe('https://api.cloudinary.com/v1_1/demo-cloud/raw/upload');
    expect(signed.fields.public_id).toMatch(/^classroom-hub\/submissions\/direct\/3\/\d+-[0-9a-f]{8}-bai-lam\.docx$/);
    expect(signed.fields.type).toBe('authenticated');
    expect(signed.fields.api_key).toBe('123456');
    const { signature, api_key: _k, ...params } = signed.fields;
    expect(signature).toBe(cloudinary.utils.api_sign_request(params, 'top-secret'));
    expect(JSON.stringify(signed)).not.toContain('top-secret');
    expect(prisma.fileUpload.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ ownerId: 3n, purpose: 'submission-file', resourceType: 'raw', fileSizeBytes: 2048n }),
      }),
    );
  });

  it('content images are public image uploads (no authenticated type)', async () => {
    const { service } = make();
    const signed = await service.sign(3n, { purpose: 'content-image', fileName: 'a.webp', mimeType: 'image/webp', fileSize: 10 });
    if (signed.mode !== 'direct') throw new Error('expected direct');
    expect(signed.uploadUrl).toMatch(/\/image\/upload$/);
    expect(signed.fields.type).toBeUndefined();
    expect(signed.fields.public_id).toMatch(/^classroom-hub\/content-images\/u3\//);
  });
});

describe('CloudinaryFileUploadsService.consume', () => {
  it('rejects uploads of another owner, another purpose, or already used', async () => {
    const { service, prisma } = make();
    prisma.fileUpload.findUnique.mockResolvedValueOnce(pendingRow({ ownerId: 4n }));
    await expect(service.consume('15', 3n, 'lesson-file')).rejects.toBeInstanceOf(BadRequestException);
    prisma.fileUpload.findUnique.mockResolvedValueOnce(pendingRow({ purpose: 'submission-file' }));
    await expect(service.consume('15', 3n, 'lesson-file')).rejects.toBeInstanceOf(BadRequestException);
    prisma.fileUpload.findUnique.mockResolvedValueOnce(pendingRow({ status: 'ATTACHED' }));
    await expect(service.consume('15', 3n, 'lesson-file')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.consume('abc', 3n, 'lesson-file')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('verifies the real size and content, then marks ATTACHED inside the caller transaction', async () => {
    const { service, prisma } = make();
    const tx = makePrisma();
    tx.fileUpload.findUnique.mockResolvedValue(pendingRow());
    service.resource = { bytes: 5000 };
    const file = await service.consume('15', 3n, 'lesson-file', tx as never);
    expect(file).toMatchObject({
      storageKey: 'raw:classroom-hub/lessons/direct/3/1-ab-de-cuong.pdf',
      fileName: 'Đề cương.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 5000n,
    });
    expect(file.url).toContain('demo-cloud');
    expect(tx.fileUpload.updateMany).toHaveBeenCalledWith({
      where: { id: 15n, ownerId: 3n, status: 'PENDING' },
      data: expect.objectContaining({ status: 'ATTACHED', fileSizeBytes: 5000n }),
    });
    expect(prisma.fileUpload.updateMany).not.toHaveBeenCalled();
  });

  it('discards and rejects a file larger than allowed or whose content does not match its extension', async () => {
    const { service, prisma } = make();
    prisma.fileUpload.findUnique.mockResolvedValue(pendingRow());
    service.resource = { bytes: 11 * 1024 * 1024 };
    await expect(service.consume('15', 3n, 'lesson-file')).rejects.toBeInstanceOf(PayloadTooLargeException);
    expect(service.destroyed).toEqual(['classroom-hub/lessons/direct/3/1-ab-de-cuong.pdf']);

    service.resource = { bytes: 100 };
    service.head = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff');
    await expect(service.consume('15', 3n, 'lesson-file')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.fileUpload.updateMany).toHaveBeenCalledWith({
      where: { id: 15n, status: 'PENDING' },
      data: { status: 'DISCARDED' },
    });
  });

  it('content images must really be PNG / JPEG / GIF / WEBP and return the public URL', async () => {
    const { service, prisma } = make();
    prisma.fileUpload.findUnique.mockResolvedValue(
      pendingRow({ purpose: 'content-image', resourceType: 'image', storageKey: 'image:classroom-hub/content-images/u3/1-a-anh', fileName: 'anh.png', mimeType: 'image/png' }),
    );
    service.resource = { bytes: 100, format: 'bmp' };
    await expect(service.consume('15', 3n, 'content-image')).rejects.toBeInstanceOf(BadRequestException);
    service.resource = { bytes: 100, format: 'png', secure_url: 'https://res.cloudinary.com/demo-cloud/image/upload/v1/x.png' };
    expect((await service.consume('15', 3n, 'content-image')).url).toBe('https://res.cloudinary.com/demo-cloud/image/upload/v1/x.png');
  });
});

describe('orphan cleanup', () => {
  it('discards PENDING uploads older than 24h (status first, then storage)', async () => {
    const { service, prisma } = make();
    prisma.fileUpload.findMany.mockResolvedValue([
      { id: 1n, storageKey: 'raw:a/b.pdf', purpose: 'lesson-file' },
      { id: 2n, storageKey: 'image:c/d', purpose: 'content-image' },
    ]);
    prisma.fileUpload.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    const now = new Date('2026-11-30T12:00:00Z');
    expect(await service.discardOrphans(now)).toBe(1);
    expect(prisma.fileUpload.findMany.mock.calls[0][0].where.createdAt.lt.toISOString()).toBe('2026-11-29T12:00:00.000Z');
    expect(service.destroyed).toEqual(['a/b.pdf']);
  });
});
