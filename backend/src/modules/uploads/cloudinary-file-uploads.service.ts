import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { v2 as cloudinary } from 'cloudinary';
import type { Prisma } from '../../generated/prisma/client.js';
import { FileUploadStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  type ConsumedFile,
  FileUploads,
  type SignedUpload,
  type SignUploadInput,
  type UploadPurpose,
} from '../../common/files/file-uploads.js';
import {
  CONTENT_IMAGE_FORMATS,
  UPLOAD_PURPOSES,
  buildStoragePublicId,
  resolveUploadMaxBytes,
  resolveUploadRule,
  type StorageDeliveryType,
  uploadFolder,
} from '../../common/files/upload-rules.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { verifyFileSignature } from '../resource/file-signature.js';

/** Kích thước khối khi trình duyệt tải chia khối (Cloudinary yêu cầu ≥ 5MB trừ khối cuối) */
export const UPLOAD_CHUNK_BYTES = 6 * 1024 * 1024;
/** Chữ ký tải lên của Cloudinary có hiệu lực 1 giờ kể từ `timestamp` */
const SIGNATURE_TTL_SECONDS = 60 * 60;
/** Tệp đã ký mà không được dùng quá thời gian này bị coi là mồ côi */
export const ORPHAN_UPLOAD_AFTER_MS = 24 * 60 * 60_000;
/** Đọc chừng này byte đầu tệp để dò chữ ký định dạng (magic bytes) */
const SIGNATURE_PROBE_BYTES = 4_100;

const INVALID_UPLOAD = 'Tệp tải lên không hợp lệ, đã được sử dụng hoặc đã hết hạn. Vui lòng tải lại tệp.';

/**
 * Tải tệp thẳng từ trình duyệt lên Cloudinary (NC-A8). Không qua đĩa / RAM máy chủ: máy chủ chỉ cấp chữ ký
 * (public_id do máy chủ đặt) và đối chiếu tệp thật qua Admin API khi API nghiệp vụ dùng tệp.
 * Quy ước lưu đồng bộ với luồng cũ: storageKey = `<resource_type>:<public_id>`; tệp bài học / bài nộp / nguồn kế
 * hoạch là `authenticated` (chỉ xem qua URL ký có hạn); ảnh nội dung là `upload` (công khai).
 */
@Injectable()
export class CloudinaryFileUploadsService extends FileUploads {
  private readonly logger = new Logger('FileUploads');
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  readonly configured: boolean;
  readonly maxFileBytes: number;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    @Optional() private readonly locks?: RedisLockService,
  ) {
    super();
    this.cloudName = config.get<string>('CLOUDINARY_CLOUD_NAME') ?? '';
    this.apiKey = config.get<string>('CLOUDINARY_API_KEY') ?? '';
    this.apiSecret = config.get<string>('CLOUDINARY_API_SECRET') ?? '';
    this.configured = Boolean(this.cloudName && this.apiKey && this.apiSecret);
    this.maxFileBytes = resolveUploadMaxBytes(config.get<string>('UPLOAD_MAX_FILE_MB'));
  }

  private get credentials() {
    return { cloud_name: this.cloudName, api_key: this.apiKey, api_secret: this.apiSecret };
  }

  async sign(ownerId: bigint, input: SignUploadInput): Promise<SignedUpload> {
    if (!(UPLOAD_PURPOSES as readonly string[]).includes(input.purpose)) {
      throw new BadRequestException('Mục đích tải tệp không hợp lệ');
    }
    // Kiểm tra trước cả khi chưa cấu hình kho: giao diện báo lỗi sớm, không phải tải xong mới bị từ chối
    const rule = resolveUploadRule(input.purpose, input, this.maxFileBytes);
    if (!this.configured) return { mode: 'multipart' };

    const fileName = input.fileName.trim();
    const publicId = buildStoragePublicId(
      uploadFolder(input.purpose, ownerId),
      fileName,
      rule.resourceType === 'raw',
      randomBytes(4).toString('hex'),
    );
    const row = await this.prisma.fileUpload.create({
      data: {
        ownerId,
        purpose: input.purpose,
        storageKey: `${rule.resourceType}:${publicId}`,
        resourceType: rule.resourceType,
        fileName,
        mimeType: rule.mimeType,
        fileSizeBytes: BigInt(Math.trunc(input.fileSize)),
      },
      select: { id: true },
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const params: Record<string, string> = { public_id: publicId, timestamp: String(timestamp) };
    if (rule.deliveryType === 'authenticated') params.type = 'authenticated';
    const signature = cloudinary.utils.api_sign_request(params, this.apiSecret);
    return {
      mode: 'direct',
      uploadId: row.id.toString(),
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(this.cloudName)}/${rule.resourceType}/upload`,
      fields: { ...params, api_key: this.apiKey, signature },
      chunkSize: UPLOAD_CHUNK_BYTES,
      expiresAt: new Date((timestamp + SIGNATURE_TTL_SECONDS) * 1000).toISOString(),
    };
  }

  async consume(
    uploadId: string,
    ownerId: bigint,
    purpose: UploadPurpose,
    tx?: Prisma.TransactionClient,
  ): Promise<ConsumedFile> {
    if (typeof uploadId !== 'string' || !/^[1-9]\d{0,17}$/.test(uploadId)) throw new BadRequestException(INVALID_UPLOAD);
    const id = BigInt(uploadId);
    const db = tx ?? this.prisma;
    const row = await db.fileUpload.findUnique({ where: { id } });
    if (!row || row.ownerId !== ownerId || row.purpose !== purpose || row.status !== FileUploadStatus.PENDING) {
      throw new BadRequestException(INVALID_UPLOAD);
    }
    if (!this.configured) throw new BadRequestException(INVALID_UPLOAD);

    const rule = resolveUploadRule(purpose, { fileName: row.fileName, mimeType: row.mimeType, fileSize: 1 }, this.maxFileBytes);
    const publicId = row.storageKey.slice(row.storageKey.indexOf(':') + 1);
    const info = await this.fetchResource(publicId, row.resourceType, rule.deliveryType);
    const bytes = Number(info.bytes) || 0;

    // Đối chiếu tệp THẬT trên kho, không tin số liệu trình duyệt khai lúc xin chữ ký
    if (!bytes) {
      await this.discard(id, row.storageKey, rule.deliveryType);
      throw new BadRequestException(`Tệp "${row.fileName}" rỗng`);
    }
    if (bytes > rule.maxBytes) {
      await this.discard(id, row.storageKey, rule.deliveryType);
      throw new PayloadTooLargeException(
        purpose === 'content-image'
          ? 'Ảnh tối đa 5MB'
          : `Tệp "${row.fileName}" vượt quá dung lượng cho phép (${Math.round(rule.maxBytes / 1024 / 1024)}MB)`,
      );
    }
    if (purpose === 'content-image' && !CONTENT_IMAGE_FORMATS.has(String(info.format ?? '').toLowerCase())) {
      await this.discard(id, row.storageKey, rule.deliveryType);
      throw new BadRequestException('Nội dung tệp không phải ảnh PNG, JPEG, GIF hoặc WEBP');
    }
    // Tệp thô (PDF, Office, ZIP…) Cloudinary không đọc nội dung → tự dò magic bytes như luồng cũ (CS-29):
    // chặn tệp thực thi đổi tên thành .pdf / .docx
    if (row.resourceType === 'raw') {
      try {
        const head = await this.readHead(publicId);
        await verifyFileSignature({ buffer: head }, row.fileName);
      } catch (error) {
        if (error instanceof BadRequestException) {
          await this.discard(id, row.storageKey, rule.deliveryType);
          throw error;
        }
        throw new ServiceUnavailableException('Chưa kiểm tra được tệp trên kho lưu trữ. Vui lòng thử lại sau ít phút.');
      }
    }

    const { count } = await db.fileUpload.updateMany({
      where: { id, ownerId, status: FileUploadStatus.PENDING },
      data: { status: FileUploadStatus.ATTACHED, attachedAt: new Date(), fileSizeBytes: BigInt(bytes) },
    });
    if (!count) throw new BadRequestException(INVALID_UPLOAD);

    return {
      storageKey: row.storageKey,
      fileName: row.fileName,
      mimeType: row.mimeType ?? rule.mimeType,
      fileSizeBytes: BigInt(bytes),
      url:
        rule.deliveryType === 'upload'
          ? String(info.secure_url ?? '')
          : this.signedDownloadUrl(publicId, row.resourceType, String(info.format ?? '')),
    };
  }

  /** Admin API: thông tin tệp thật (kích thước, định dạng). 404 → trình duyệt chưa tải xong / tải sai chỗ */
  protected async fetchResource(
    publicId: string,
    resourceType: string,
    deliveryType: StorageDeliveryType,
  ): Promise<{ bytes?: number; format?: string; secure_url?: string }> {
    try {
      return (await cloudinary.api.resource(publicId, {
        resource_type: resourceType,
        type: deliveryType,
        ...this.credentials,
      })) as { bytes?: number; format?: string; secure_url?: string };
    } catch (error) {
      const code = (error as { error?: { http_code?: number }; http_code?: number })?.error?.http_code ??
        (error as { http_code?: number })?.http_code;
      if (code === 404) throw new BadRequestException('Tệp chưa được tải lên xong. Vui lòng tải lại tệp.');
      this.logger.warn(`Không đọc được thông tin tệp ${publicId} từ Cloudinary: ${describeError(error)}`);
      throw new ServiceUnavailableException('Chưa kiểm tra được tệp trên kho lưu trữ. Vui lòng thử lại sau ít phút.');
    }
  }

  /** Đọc vài KB đầu tệp riêng tư qua URL ký ngắn hạn, dừng tải ngay khi đủ */
  protected async readHead(publicId: string): Promise<Buffer> {
    const url = this.signedDownloadUrl(publicId, 'raw', '', 60);
    const res = await fetch(url, { headers: { Range: `bytes=0-${SIGNATURE_PROBE_BYTES - 1}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (total < SIGNATURE_PROBE_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        total += value.length;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    return Buffer.concat(chunks).subarray(0, SIGNATURE_PROBE_BYTES);
  }

  private signedDownloadUrl(publicId: string, resourceType: string, format: string, ttlSeconds = 600): string {
    return cloudinary.utils.private_download_url(publicId, resourceType === 'raw' ? '' : format, {
      resource_type: resourceType,
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
      ...this.credentials,
    });
  }

  /** Bỏ tệp sai quy định: đánh dấu DISCARDED (ngoài giao dịch nghiệp vụ — giao dịch đó sẽ rollback) rồi xóa trên kho */
  private async discard(id: bigint, storageKey: string, deliveryType: StorageDeliveryType): Promise<void> {
    await this.prisma.fileUpload
      .updateMany({ where: { id, status: FileUploadStatus.PENDING }, data: { status: FileUploadStatus.DISCARDED } })
      .catch(() => undefined);
    await this.destroy(storageKey, deliveryType);
  }

  private async destroy(storageKey: string, deliveryType: StorageDeliveryType): Promise<void> {
    if (!this.configured) return;
    const colon = storageKey.indexOf(':');
    try {
      await cloudinary.uploader.destroy(storageKey.slice(colon + 1), {
        resource_type: storageKey.slice(0, colon) || 'raw',
        type: deliveryType,
        invalidate: true,
        ...this.credentials,
      });
    } catch (error) {
      this.logger.warn(`Không xóa được tệp ${storageKey} trên Cloudinary: ${describeError(error)}`);
    }
  }

  /**
   * Dọn tệp mồ côi: đã xin chữ ký quá 24 giờ mà không API nghiệp vụ nào dùng (người dùng đóng trang giữa chừng,
   * lưu bài lỗi…) → xóa trên kho, đánh dấu DISCARDED. Mỗi giờ, chỉ một instance chạy mỗi lượt.
   */
  @Cron('17 * * * *', { waitForCompletion: true })
  async cleanupOrphans(): Promise<number> {
    const run = () => this.discardOrphans();
    try {
      return (this.locks ? await this.locks.runExclusive('file-uploads-orphans', 30 * 60_000, run) : await run()) ?? 0;
    } catch (err) {
      this.logger.warn(`Dọn tệp tải lên mồ côi thất bại: ${(err as Error).message}`);
      return 0;
    }
  }

  async discardOrphans(now = new Date(), batchSize = 200): Promise<number> {
    const rows = await this.prisma.fileUpload.findMany({
      where: { status: FileUploadStatus.PENDING, createdAt: { lt: new Date(now.getTime() - ORPHAN_UPLOAD_AFTER_MS) } },
      select: { id: true, storageKey: true, purpose: true },
      orderBy: { createdAt: 'asc' },
      take: batchSize,
    });
    let discarded = 0;
    for (const row of rows) {
      // Đổi trạng thái TRƯỚC khi xóa tệp: nếu đúng lúc đó có yêu cầu dùng tệp thì một bên thắng rõ ràng
      const { count } = await this.prisma.fileUpload.updateMany({
        where: { id: row.id, status: FileUploadStatus.PENDING },
        data: { status: FileUploadStatus.DISCARDED },
      });
      if (!count) continue;
      discarded++;
      await this.destroy(row.storageKey, row.purpose === 'content-image' ? 'upload' : 'authenticated');
    }
    if (discarded) this.logger.log(`Đã dọn ${discarded} tệp tải lên không được sử dụng`);
    return discarded;
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  const e = error as { error?: { message?: string }; message?: string } | null;
  return e?.error?.message ?? e?.message ?? String(error);
}
