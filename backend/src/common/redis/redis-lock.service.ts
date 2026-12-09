import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { DEFAULT_REDIS_KEY_PREFIX, REDIS_CLIENT } from './redis.constants.js';

/** Xóa khóa chỉ khi còn đúng token của người giữ (không xóa nhầm khóa đã hết hạn rồi bị người khác lấy) */
const RELEASE_SCRIPT = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/**
 * Khóa ngắn hạn dùng chung giữa các tiến trình (CS-72): chống bấm trùng các thao tác chạy lâu
 * (sinh câu hỏi AI, lời khuyên đề kiểm tra, gợi ý kế hoạch giảng dạy…) và trạng thái dùng chung như "cho model nghỉ".
 * - Có Redis: SET NX PX — mọi instance thấy cùng một khóa.
 * - Không cấu hình Redis / Redis đang mất kết nối: rơi về bộ nhớ tiến trình (hành vi như trước đây).
 * Khóa luôn có TTL để tiến trình chết giữa chừng không giữ khóa mãi.
 */
@Injectable()
export class RedisLockService {
  private readonly logger = new Logger(RedisLockService.name);
  private readonly local = new Map<string, { token: string; expiresAt: number }>();
  private readonly prefix: string;

  constructor(
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null = null,
    @Optional() config?: ConfigService,
  ) {
    this.prefix = `${config?.get<string>('REDIS_KEY_PREFIX') || DEFAULT_REDIS_KEY_PREFIX}lock:`;
  }

  private get live(): Redis | null {
    return this.redis && this.redis.status === 'ready' ? this.redis : null;
  }

  /**
   * Thử lấy khóa. Trả token (dùng để nhả khóa) hoặc null khi khóa đang bị giữ.
   * @param ttlMs thời gian giữ tối đa; nên lớn hơn thời gian chạy dài nhất của thao tác
   */
  async tryAcquire(key: string, ttlMs: number): Promise<string | null> {
    const token = randomUUID();
    const redis = this.live;
    if (redis) {
      try {
        const ok = await redis.set(this.prefix + key, token, 'PX', Math.max(1, Math.round(ttlMs)), 'NX');
        return ok === 'OK' ? token : null;
      } catch (err) {
        this.logger.warn(`Không lấy được khóa Redis "${key}", dùng khóa trong bộ nhớ: ${(err as Error).message}`);
      }
    }
    const now = Date.now();
    const held = this.local.get(key);
    if (held && held.expiresAt > now) return null;
    this.local.set(key, { token, expiresAt: now + ttlMs });
    return token;
  }

  /** Nhả khóa nếu token còn khớp; không bao giờ ném lỗi */
  async release(key: string, token: string): Promise<void> {
    const held = this.local.get(key);
    if (held?.token === token) this.local.delete(key);
    const redis = this.live;
    if (!redis) return;
    try {
      await redis.eval(RELEASE_SCRIPT, 1, this.prefix + key, token);
    } catch (err) {
      this.logger.warn(`Không nhả được khóa Redis "${key}" (sẽ tự hết hạn): ${(err as Error).message}`);
    }
  }

  /** true khi khóa đang bị giữ (dùng cho trạng thái dạng "cho model nghỉ tới …") */
  async isHeld(key: string): Promise<boolean> {
    const redis = this.live;
    if (redis) {
      try {
        return (await redis.exists(this.prefix + key)) === 1;
      } catch {
        // rơi xuống bộ nhớ
      }
    }
    const held = this.local.get(key);
    return Boolean(held && held.expiresAt > Date.now());
  }

  /**
   * Dùng cho tác vụ định kỳ (`@Cron`) khi chạy nhiều máy chủ (NC-A4): chỉ một instance chạy mỗi lượt,
   * instance khác thấy khóa đang bị giữ thì bỏ qua lượt đó. Trả `undefined` khi bỏ qua.
   */
  async runExclusive<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T | undefined> {
    const token = await this.tryAcquire(`cron:${key}`, ttlMs);
    if (!token) return undefined;
    try {
      return await fn();
    } finally {
      await this.release(`cron:${key}`, token);
    }
  }

  /**
   * Chạy `fn` trong khóa. Khóa đang bị giữ thì gọi `onBusy` (thường ném 409) — không chạy `fn`.
   */
  async withLock<T>(key: string, ttlMs: number, fn: () => Promise<T>, onBusy: () => never): Promise<T> {
    const token = await this.tryAcquire(key, ttlMs);
    if (!token) onBusy();
    try {
      return await fn();
    } finally {
      await this.release(key, token as string);
    }
  }
}
