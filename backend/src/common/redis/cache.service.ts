import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { DEFAULT_REDIS_KEY_PREFIX, REDIS_CLIENT } from './redis.constants.js';
import { deserialize, serialize } from './cache-serializer.js';

interface LocalEntry {
  text: string;
  expiresAt: number;
}

export interface CacheGetOptions {
  /**
   * Giữ bản sao trong bộ nhớ tiến trình bấy nhiêu ms sau khi đọc từ Redis (mặc định 5s, không quá TTL còn lại).
   * Redis ở xa (Upstash) tốn một vòng mạng mỗi lần đọc; lớp L1 này giúp các request dồn dập của cùng một
   * người dùng không phải chờ mạng, mà vẫn cập nhật trong vài giây khi dữ liệu đổi ở instance khác.
   */
  localTtlMs?: number;
}

/** Số khóa tối đa giữ ở bộ nhớ tiến trình — vượt quá thì bỏ khóa cũ nhất */
const LOCAL_MAX_ENTRIES = 5000;
const DEFAULT_LOCAL_TTL_MS = 5_000;
/** Phiên bản đọc từ Redis được giữ ở bộ nhớ tiến trình tối đa 1 giây */
const VERSION_L1_TTL_MS = 1_000;
/** Khóa phiên bản tự hết hạn sau 30 ngày không ghi — khi đó bắt đầu lại từ 0, các khóa đệm cũ cũng đã hết TTL */
const VERSION_KEY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Bộ đệm hai lớp: L1 bộ nhớ tiến trình (ngắn) + L2 Redis (dùng chung mọi instance).
 * Chưa cấu hình REDIS_URL → chỉ còn L1 với đúng TTL yêu cầu, hành vi giống hệt nhưng không chia sẻ giữa instance.
 * Mọi lỗi Redis đều được nuốt và ghi log: cache hỏng chỉ làm chậm hơn, không bao giờ làm hỏng request.
 */
@Injectable()
export class CacheService {
  /** Instance đang hoạt động — cho các hàm tiện ích ngoài DI (vd. invalidateUserStateCache) */
  static current: CacheService | null = null;

  private readonly logger = new Logger(CacheService.name);
  private readonly local = new Map<string, LocalEntry>();
  private readonly prefix: string;
  private warnedError = false;

  constructor(
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null = null,
    @Optional() config?: ConfigService,
  ) {
    this.prefix = config?.get<string>('REDIS_KEY_PREFIX') || DEFAULT_REDIS_KEY_PREFIX;
    CacheService.current = this;
  }

  /** true khi có Redis dùng chung giữa các instance */
  get distributed(): boolean {
    return this.redis !== null;
  }

  /**
   * Client Redis khi đang nối sẵn sàng; null khi không cấu hình hoặc đang nối / nối lại.
   * Lúc chưa sẵn sàng thì dùng bộ nhớ tiến trình luôn, không gửi lệnh (gửi sẽ lỗi "Stream isn't writeable")
   * — đây là trạng thái bình thường khi khởi động hoặc mạng chập chờn, không phải sự cố cần cảnh báo.
   */
  private get live(): Redis | null {
    return this.redis && this.redis.status === 'ready' ? this.redis : null;
  }

  /** Khóa đầy đủ trong Redis (có tiền tố) — dùng cho các storage khác muốn cùng không gian khóa */
  fullKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  async get<T>(key: string, options?: CacheGetOptions): Promise<T | undefined> {
    const hit = this.readLocal(key);
    if (hit !== undefined) return deserialize<T>(hit);
    const redis = this.live;
    if (!redis) return undefined;

    try {
      const [text, pttl] = await Promise.all([
        redis.get(this.fullKey(key)),
        redis.pttl(this.fullKey(key)),
      ]);
      if (text === null) return undefined;
      this.writeLocal(key, text, Math.min(options?.localTtlMs ?? DEFAULT_LOCAL_TTL_MS, pttl > 0 ? pttl : DEFAULT_LOCAL_TTL_MS));
      return deserialize<T>(text);
    } catch (err) {
      this.warnOnce(err);
      return undefined;
    }
  }

  async set<T>(key: string, value: T, ttlMs: number, options?: CacheGetOptions): Promise<void> {
    const text = serialize(value);
    // Không có Redis → L1 giữ trọn TTL (đây là cache duy nhất); có Redis → L1 chỉ giữ ngắn
    const redis = this.live;
    this.writeLocal(key, text, redis ? Math.min(options?.localTtlMs ?? DEFAULT_LOCAL_TTL_MS, ttlMs) : ttlMs);
    if (!redis) return;
    try {
      await redis.set(this.fullKey(key), text, 'PX', Math.max(1, Math.floor(ttlMs)));
    } catch (err) {
      this.warnOnce(err);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    this.invalidations += 1;
    for (const key of keys) this.local.delete(key);
    const redis = this.live;
    if (!redis) return;
    try {
      await redis.del(...keys.map((k) => this.fullKey(k)));
    } catch (err) {
      this.warnOnce(err);
    }
  }

  /** Xóa mọi khóa bắt đầu bằng prefix (vd. `course:12:` sau khi giáo viên sửa nội dung khóa học) */
  async delByPrefix(prefix: string): Promise<void> {
    this.invalidations += 1;
    for (const key of this.local.keys()) if (key.startsWith(prefix)) this.local.delete(key);
    const redis = this.live;
    if (!redis) return;
    try {
      const pattern = `${this.fullKey(prefix)}*`;
      let cursor = '0';
      do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 200);
        cursor = next;
        if (keys.length) await redis.del(...keys);
      } while (cursor !== '0');
    } catch (err) {
      this.warnOnce(err);
    }
  }

  /** Số lần xóa đệm đã diễn ra ở tiến trình này — để `wrap` biết có thao tác ghi xen giữa lúc nó đang tải */
  private invalidations = 0;

  /**
   * Đọc từ cache, không có thì gọi loader rồi lưu lại.
   * Nếu trong lúc loader chạy có lệnh xóa đệm (một thao tác ghi vừa xong), kết quả có thể là dữ liệu
   * TRƯỚC thao tác ghi đó → trả về cho người gọi nhưng không lưu, tránh giữ bản cũ suốt cả TTL.
   */
  async wrap<T>(key: string, ttlMs: number, loader: () => Promise<T>, options?: CacheGetOptions): Promise<T> {
    const cached = await this.get<T>(key, options);
    if (cached !== undefined) return cached;
    const before = this.invalidations;
    const value = await loader();
    if (value !== undefined && before === this.invalidations) await this.set(key, value, ttlMs, options);
    return value;
  }

  /** Phiên bản theo không gian khóa khi không có Redis (hoặc Redis đang mất kết nối) */
  private readonly localVersions = new Map<string, number>();
  /** Bản sao ngắn hạn của phiên bản đọc từ Redis — tránh mỗi lần đọc đệm tốn thêm một vòng mạng */
  private readonly versionL1 = new Map<string, { value: number; expiresAt: number }>();

  /**
   * Phiên bản hiện tại của một không gian khóa (NC-A4), ví dụ `course:12`.
   * Khóa đệm nhúng số phiên bản → tăng phiên bản là mọi bản cũ tự hết hiệu lực trên MỌI instance,
   * không cần quét `SCAN` toàn bộ Redis như `delByPrefix`.
   */
  async getVersion(namespace: string): Promise<number> {
    const now = Date.now();
    const l1 = this.versionL1.get(namespace);
    if (l1 && l1.expiresAt > now) return l1.value;
    const redis = this.live;
    if (redis) {
      try {
        const raw = await redis.get(this.fullKey(`ver:${namespace}`));
        const value = raw ? Number(raw) || 0 : 0;
        this.versionL1.set(namespace, { value, expiresAt: now + VERSION_L1_TTL_MS });
        return value;
      } catch (err) {
        this.warnOnce(err);
      }
    }
    return this.localVersions.get(namespace) ?? 0;
  }

  /** Tăng phiên bản sau mỗi thao tác ghi làm thay đổi dữ liệu của không gian khóa */
  async bumpVersion(namespace: string): Promise<number> {
    this.invalidations += 1;
    const local = (this.localVersions.get(namespace) ?? 0) + 1;
    this.localVersions.set(namespace, local);
    this.versionL1.delete(namespace);
    const redis = this.live;
    if (!redis) return local;
    try {
      const key = this.fullKey(`ver:${namespace}`);
      const [[, value]] = (await redis.multi().incr(key).pexpire(key, VERSION_KEY_TTL_MS).exec()) as [[unknown, number]];
      const next = Number(value);
      this.versionL1.set(namespace, { value: next, expiresAt: Date.now() + VERSION_L1_TTL_MS });
      return next;
    } catch (err) {
      this.warnOnce(err);
      return local;
    }
  }

  /**
   * Giống `wrap` nhưng khóa gắn phiên bản của `namespace`: `${namespace}:v${phiên bản}:${subKey}`.
   * Phiên bản đổi trong lúc loader chạy (có thao tác ghi xen giữa) → trả kết quả nhưng không lưu.
   */
  async wrapVersioned<T>(
    namespace: string,
    subKey: string,
    ttlMs: number,
    loader: () => Promise<T>,
    options?: CacheGetOptions,
  ): Promise<T> {
    const version = await this.getVersion(namespace);
    const key = `${namespace}:v${version}:${subKey}`;
    const cached = await this.get<T>(key, options);
    if (cached !== undefined) return cached;
    const before = this.invalidations;
    const value = await loader();
    if (value === undefined || before !== this.invalidations) return value;
    this.versionL1.delete(namespace);
    if ((await this.getVersion(namespace)) === version) await this.set(key, value, ttlMs, options);
    return value;
  }

  private readLocal(key: string): string | undefined {
    const entry = this.local.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.local.delete(key);
      return undefined;
    }
    return entry.text;
  }

  private writeLocal(key: string, text: string, ttlMs: number) {
    if (ttlMs <= 0) return;
    if (this.local.size >= LOCAL_MAX_ENTRIES) {
      const now = Date.now();
      for (const [k, v] of this.local) if (v.expiresAt <= now) this.local.delete(k);
      if (this.local.size >= LOCAL_MAX_ENTRIES) {
        const oldest = this.local.keys().next().value;
        if (oldest !== undefined) this.local.delete(oldest);
      }
    }
    // Map giữ thứ tự chèn → xóa rồi đặt lại để khóa vừa dùng xuống cuối (gần LRU)
    this.local.delete(key);
    this.local.set(key, { text, expiresAt: Date.now() + ttlMs });
  }

  private warnOnce(err: unknown) {
    if (this.warnedError) return;
    this.warnedError = true;
    this.logger.warn(`Redis lỗi, tạm dùng bộ đệm trong bộ nhớ: ${(err as Error).message}`);
    // Cho phép cảnh báo lại sau 1 phút để log không bị spam nhưng vẫn thấy sự cố kéo dài
    setTimeout(() => (this.warnedError = false), 60_000).unref();
  }
}
