import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CacheService } from './cache.service.js';

/** Thời gian nhớ "token này vừa được kiểm tra, chưa bị thu hồi" trong bộ nhớ tiến trình (ms) */
const KNOWN_GOOD_TTL_MS = 5_000;

/**
 * Thu hồi access token trước hạn (JWT vốn không thu hồi được):
 * - đăng xuất một thiết bị → denylist đúng token đó (hash) tới khi nó tự hết hạn;
 * - đăng xuất mọi thiết bị → ghi mốc thời gian; mọi token phát hành trước mốc đó đều bị từ chối.
 * Dùng chung Redis nên có hiệu lực trên mọi instance; không có Redis thì vẫn đúng trong một instance.
 */
@Injectable()
export class TokenRevocationService {
  /** Token đã kiểm tra gần đây và chưa bị thu hồi → không hỏi Redis lại trong vài giây */
  private readonly knownGood = new Map<string, number>();

  constructor(private readonly cache: CacheService) {}

  private hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /** Denylist một access token tới thời điểm hết hạn `exp` (giây epoch trong JWT) */
  async revokeAccessToken(token: string, exp?: number): Promise<void> {
    const h = this.hash(token);
    this.knownGood.delete(h);
    const ttlMs = exp ? exp * 1000 - Date.now() : 15 * 60_000;
    if (ttlMs <= 0) return; // đã hết hạn, không cần nhớ
    await this.cache.set(`revoked:tok:${h}`, 1, ttlMs, { localTtlMs: ttlMs });
  }

  /** Mọi token của người dùng phát hành trước thời điểm này đều vô hiệu (đăng xuất khỏi tất cả thiết bị) */
  async revokeAllBefore(userId: bigint | string, ttlMs: number): Promise<void> {
    this.knownGood.clear();
    await this.cache.set(`revoked:user:${userId}`, Math.floor(Date.now() / 1000), ttlMs, { localTtlMs: ttlMs });
  }

  /** Token đã bị thu hồi? (payload cần `sub` và `iat` như JWT chuẩn) */
  async isRevoked(token: string, payload: { sub?: unknown; iat?: unknown }): Promise<boolean> {
    const h = this.hash(token);
    const okUntil = this.knownGood.get(h);
    if (okUntil && okUntil > Date.now()) return false;

    const [byToken, cutoff] = await Promise.all([
      this.cache.get<number>(`revoked:tok:${h}`),
      payload.sub !== undefined ? this.cache.get<number>(`revoked:user:${payload.sub}`) : Promise.resolve(undefined),
    ]);
    if (byToken !== undefined) return true;
    if (cutoff !== undefined && typeof payload.iat === 'number' && payload.iat <= cutoff) return true;

    this.knownGood.set(h, Date.now() + KNOWN_GOOD_TTL_MS);
    if (this.knownGood.size > 10_000) {
      const now = Date.now();
      for (const [k, v] of this.knownGood) if (v <= now) this.knownGood.delete(k);
    }
    return false;
  }
}
