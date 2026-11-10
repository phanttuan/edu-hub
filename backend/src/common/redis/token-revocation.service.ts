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

  /**
   * Mọi token của người dùng phát hành trước thời điểm này đều vô hiệu (đăng xuất khỏi tất cả thiết bị,
   * đặt lại / đổi mật khẩu). Mốc chỉ cần sống lâu hơn access token dài nhất còn lưu hành; mặc định 7 ngày.
   */
  async revokeAllBefore(userId: bigint | string, ttlMs: number = 7 * 24 * 60 * 60_000): Promise<void> {
    this.knownGood.clear();
    // Mốc tính bằng mili-giây: `iat` của JWT chỉ chính xác tới giây, nên đăng nhập lại ngay trong cùng
    // giây với "đăng xuất mọi thiết bị" từng bị coi là token cũ và bị từ chối.
    await this.cache.set(`revoked:user:${userId}`, Date.now(), ttlMs, { localTtlMs: ttlMs });
  }

  /**
   * Token đã bị thu hồi? (payload cần `sub` và `iat` như JWT chuẩn; `iatMs` nếu có thì chính xác hơn).
   * Dùng `iatMs` (claim mili-giây do hệ thống tự thêm) khi có; token cũ chỉ có `iat` (giây).
   */
  async isRevoked(
    token: string,
    payload: { sub?: unknown; iat?: unknown; iatMs?: unknown },
  ): Promise<boolean> {
    const h = this.hash(token);
    const okUntil = this.knownGood.get(h);
    if (okUntil && okUntil > Date.now()) return false;

    const [byToken, cutoff] = await Promise.all([
      this.cache.get<number>(`revoked:tok:${h}`),
      payload.sub !== undefined ? this.cache.get<number>(`revoked:user:${payload.sub}`) : Promise.resolve(undefined),
    ]);
    if (byToken !== undefined) return true;
    if (cutoff !== undefined && isIssuedBefore(payload, cutoff)) return true;

    this.knownGood.set(h, Date.now() + KNOWN_GOOD_TTL_MS);
    if (this.knownGood.size > 10_000) {
      const now = Date.now();
      for (const [k, v] of this.knownGood) if (v <= now) this.knownGood.delete(k);
    }
    return false;
  }
}

/** Mốc lưu trước bản sửa này tính bằng giây (~1.7e9), mốc mới bằng mili-giây (~1.7e12) */
const LEGACY_SECONDS_THRESHOLD = 1e11;

/** Token phát hành không muộn hơn mốc thu hồi `cutoff` (mili-giây, hoặc giây với mốc cũ)? */
export function isIssuedBefore(payload: { iat?: unknown; iatMs?: unknown }, cutoff: number): boolean {
  const cutoffMs = cutoff < LEGACY_SECONDS_THRESHOLD ? cutoff * 1000 : cutoff;
  if (typeof payload.iatMs === 'number') return payload.iatMs <= cutoffMs;
  // Token cũ chỉ có `iat` (giây) → tính từ đầu giây đó (giữ hành vi cũ: cùng giây là bị thu hồi)
  if (typeof payload.iat === 'number') return payload.iat * 1000 <= cutoffMs;
  return false;
}
