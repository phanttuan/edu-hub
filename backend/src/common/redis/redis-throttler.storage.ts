import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface.js';
import type { Redis } from 'ioredis';

/**
 * Tăng bộ đếm + đặt hạn + xử lý khóa tạm trong MỘT lệnh nguyên tử (Lua), để hai request tới cùng lúc
 * ở hai instance không đếm sót. Trả về { số lần gọi, ms còn lại của cửa sổ, ms còn lại của khóa tạm }.
 */
const INCREMENT_SCRIPT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
local blockTtl = redis.call('PTTL', KEYS[2])
if hits > tonumber(ARGV[2]) and blockTtl <= 0 and tonumber(ARGV[3]) > 0 then
  redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
  blockTtl = tonumber(ARGV[3])
end
return { hits, ttl, blockTtl }
`;

/**
 * Lưu bộ đếm rate-limit của @nestjs/throttler trên Redis thay vì bộ nhớ tiến trình:
 * giới hạn áp dụng chung cho mọi instance và không bị reset khi restart.
 * Redis lỗi → cho request đi qua (fail-open) và ghi cảnh báo: rate-limit là lớp bảo vệ phụ,
 * không được làm sập toàn bộ API khi Upstash gián đoạn.
 */
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private warned = false;

  constructor(
    private readonly redis: Redis,
    private readonly keyPrefix: string,
  ) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const base = `${this.keyPrefix}throttle:${throttlerName}:${key}`;
    try {
      const [hits, ttlLeft, blockLeft] = (await this.redis.eval(
        INCREMENT_SCRIPT,
        2,
        base,
        `${base}:block`,
        String(ttl),
        String(limit),
        String(blockDuration),
      )) as [number, number, number];
      return {
        totalHits: hits,
        timeToExpire: Math.max(0, Math.ceil(ttlLeft / 1000)),
        isBlocked: blockLeft > 0,
        timeToBlockExpire: Math.max(0, Math.ceil(blockLeft / 1000)),
      };
    } catch (err) {
      if (!this.warned) {
        this.warned = true;
        this.logger.warn(`Redis lỗi, tạm bỏ qua rate-limit: ${(err as Error).message}`);
        setTimeout(() => (this.warned = false), 60_000).unref();
      }
      return { totalHits: 1, timeToExpire: Math.ceil(ttl / 1000), isBlocked: false, timeToBlockExpire: 0 };
    }
  }
}
