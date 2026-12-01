import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Redis } from 'ioredis';
import { AI_CONFIG, type AiConfig } from '../../config/ai.config.js';
import { PrismaService } from '../../database/prisma.service.js';
import { DEFAULT_REDIS_KEY_PREFIX, REDIS_CLIENT } from '../../common/redis/redis.constants.js';

/** Giờ Việt Nam cố định UTC+7 (không có giờ mùa hè) — hạn mức làm mới lúc 00:00 giờ Việt Nam */
const VN_OFFSET_MS = 7 * 60 * 60_000;
/** Vai trò người dùng ít thay đổi: nhớ tạm để mỗi lượt gọi AI không phải đọc lại bảng users */
const ROLE_CACHE_MS = 60_000;

/** Tăng bộ đếm ngày, đặt hạn ở nửa đêm giờ Việt Nam; vượt hạn mức thì trả lại lượt vừa tăng (nguyên tử) */
const CONSUME_SCRIPT = `
local limit = tonumber(ARGV[2])
local used = redis.call('INCR', KEYS[1])
if used == 1 then redis.call('PEXPIREAT', KEYS[1], ARGV[1]) end
if limit > 0 and used > limit then
  redis.call('DECR', KEYS[1])
  return { 0, used - 1 }
end
return { 1, used }
`;
const REFUND_SCRIPT = `
local used = tonumber(redis.call('GET', KEYS[1]) or '0')
if used > 0 then return redis.call('DECR', KEYS[1]) end
return 0
`;

export interface AiQuotaStatus {
  /** null = không giới hạn */
  limit: number | null;
  used: number;
  /** null = không giới hạn */
  remaining: number | null;
  /** Thời điểm làm mới (00:00 giờ Việt Nam hôm sau), ISO 8601 */
  resetsAt: string;
}

export interface AiQuotaConsumeResult {
  allowed: boolean;
  /** 0 = không giới hạn */
  limit: number;
  used: number;
  resetsAt: Date;
}

/** Ngày hiện tại theo giờ Việt Nam (YYYY-MM-DD) và thời điểm làm mới hạn mức */
export function vietnamDay(now = new Date()): { day: string; resetsAt: Date } {
  const local = new Date(now.getTime() + VN_OFFSET_MS);
  const day = local.toISOString().slice(0, 10);
  const resetsAt = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1) - VN_OFFSET_MS);
  return { day, resetsAt };
}

/** "00:00 ngày 01/12/2026 (giờ Việt Nam)" — nêu trong thông báo hết lượt */
export function formatReset(resetsAt: Date): string {
  const local = new Date(resetsAt.getTime() + VN_OFFSET_MS);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `00:00 ngày ${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)}/${local.getUTCFullYear()} (giờ Việt Nam)`;
}

/**
 * NC-D4: hạn mức lượt gọi AI mỗi ngày theo vai trò, bên cạnh giới hạn ngắn hạn theo phút.
 * - Đếm trên Redis (INCR + hết hạn lúc nửa đêm giờ Việt Nam) để mọi instance dùng chung một bộ đếm;
 *   không cấu hình Redis / Redis đang lỗi → đếm trong bộ nhớ tiến trình (giới hạn vẫn còn hiệu lực trên instance này).
 * - Chỉ trừ lượt khi thực sự gọi nhà cung cấp (AiService gọi `consume` sau khi đầu vào hợp lệ); lỗi trước khi gọi → `refund`.
 * - Học viên hiện không dùng tính năng AI nào; vai trò khác giáo viên / quản trị viên áp hạn mức của giáo viên.
 */
@Injectable()
export class AiQuotaService {
  private readonly logger = new Logger(AiQuotaService.name);
  private readonly local = new Map<string, { used: number; expiresAt: number }>();
  private readonly roles = new Map<string, { role: string | null; expiresAt: number }>();
  private readonly prefix: string;

  constructor(
    @Inject(AI_CONFIG) private readonly config: AiConfig,
    @Optional() @Inject(PrismaService) private readonly prisma?: PrismaService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis: Redis | null = null,
    @Optional() @Inject(ConfigService) env?: ConfigService,
  ) {
    this.prefix = `${env?.get<string>('REDIS_KEY_PREFIX') || DEFAULT_REDIS_KEY_PREFIX}ai:daily:`;
  }

  private get live(): Redis | null {
    return this.redis && this.redis.status === 'ready' ? this.redis : null;
  }

  /** Hạn mức theo vai trò; 0 = không giới hạn */
  limitFor(role: string | null | undefined): number {
    return role === 'ADMIN' ? this.config.dailyQuota.ADMIN : this.config.dailyQuota.TEACHER;
  }

  /** Vai trò hiện tại; đọc lỗi thì coi như giáo viên (hạn mức chặt hơn quản trị viên) */
  private async roleOf(userId: bigint): Promise<string | null> {
    const key = userId.toString();
    const cached = this.roles.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.role;
    let role: string | null = null;
    try {
      const user = await this.prisma?.user.findUnique({ where: { id: userId }, select: { role: true } });
      role = user?.role ?? null;
    } catch {
      return null;
    }
    if (this.roles.size > 10_000) this.roles.clear();
    this.roles.set(key, { role, expiresAt: Date.now() + ROLE_CACHE_MS });
    return role;
  }

  private key(userId: bigint, day: string) {
    return `${this.prefix}${day}:${userId}`;
  }

  private async read(key: string, nowMs = Date.now()): Promise<number> {
    const redis = this.live;
    if (redis) {
      try {
        return Number(await redis.get(key)) || 0;
      } catch (err) {
        this.logger.warn(`Không đọc được hạn mức AI trên Redis, dùng bộ nhớ: ${(err as Error).message}`);
      }
    }
    const entry = this.local.get(key);
    return entry && entry.expiresAt > nowMs ? entry.used : 0;
  }

  /** Số lượt đã dùng / còn lại hôm nay — dùng cho `GET /ai/quota` và kiểm tra trước khi xếp hàng */
  async status(userId: bigint, role?: string, now = new Date()): Promise<AiQuotaStatus> {
    const limit = this.limitFor(role ?? (await this.roleOf(userId)));
    const { day, resetsAt } = vietnamDay(now);
    const used = await this.read(this.key(userId, day), now.getTime());
    return {
      limit: limit || null,
      used,
      remaining: limit ? Math.max(0, limit - used) : null,
      resetsAt: resetsAt.toISOString(),
    };
  }

  /** Trừ một lượt; `allowed=false` khi đã hết hạn mức (không trừ) */
  async consume(userId: bigint, now = new Date()): Promise<AiQuotaConsumeResult> {
    const limit = this.limitFor(await this.roleOf(userId));
    const { day, resetsAt } = vietnamDay(now);
    const key = this.key(userId, day);
    const redis = this.live;
    if (redis) {
      try {
        const [ok, used] = (await redis.eval(CONSUME_SCRIPT, 1, key, String(resetsAt.getTime()), String(limit))) as [number, number];
        return { allowed: ok === 1, limit, used, resetsAt };
      } catch (err) {
        this.logger.warn(`Không đếm được hạn mức AI trên Redis, dùng bộ nhớ: ${(err as Error).message}`);
      }
    }
    const nowMs = now.getTime();
    if (this.local.size > 20_000) {
      for (const [k, v] of this.local) if (v.expiresAt <= nowMs) this.local.delete(k);
    }
    const entry = this.local.get(key);
    const used = entry && entry.expiresAt > nowMs ? entry.used : 0;
    if (limit > 0 && used >= limit) return { allowed: false, limit, used, resetsAt };
    this.local.set(key, { used: used + 1, expiresAt: resetsAt.getTime() });
    return { allowed: true, limit, used: used + 1, resetsAt };
  }

  /** Trả lại lượt vừa trừ khi yêu cầu bị từ chối trước khi tới nhà cung cấp; không bao giờ ném lỗi */
  async refund(userId: bigint, now = new Date()): Promise<void> {
    const key = this.key(userId, vietnamDay(now).day);
    const redis = this.live;
    if (redis) {
      try {
        await redis.eval(REFUND_SCRIPT, 1, key);
        return;
      } catch {
        // rơi xuống bộ nhớ
      }
    }
    const entry = this.local.get(key);
    if (entry && entry.used > 0) entry.used--;
  }
}
