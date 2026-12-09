import { Global, Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { CacheService } from './cache.service.js';
import { REDIS_CLIENT } from './redis.constants.js';
import { TokenRevocationService } from './token-revocation.service.js';
import { RedisLockService } from './redis-lock.service.js';

/**
 * Tạo client ioredis từ REDIS_URL (Upstash: rediss://default:<token>@<host>:6379 — TLS tự bật theo scheme).
 * Không cấu hình → trả null: cache, rate-limit, thu hồi token chạy in-memory; Socket.IO không dùng adapter.
 */
export function createRedisClient(config: ConfigService, logger = new Logger('Redis')): Redis | null {
  let url = config.get<string>('REDIS_URL')?.trim();
  if (!url) {
    logger.log('REDIS_URL chưa cấu hình → cache / rate-limit / thu hồi token chạy trong bộ nhớ tiến trình');
    return null;
  }

  // Upstash chỉ nhận kết nối TLS: dán nhầm redis:// (bản không mã hóa) thì server đóng kết nối ngay
  // ("Connection is closed") → tự nâng lên rediss:// và nhắc trong log thay vì chạy mù trong bộ nhớ
  if (url.startsWith('redis://') && /\.upstash\.io(:|\/|$)/.test(url)) {
    url = url.replace(/^redis:\/\//, 'rediss://');
    logger.warn('REDIS_URL của Upstash phải dùng rediss:// (TLS) — đã tự chuyển; hãy sửa lại trong .env');
  }

  const client = new Redis(url, {
    // Lỗi mạng → trả lỗi ngay cho lệnh thay vì xếp hàng chờ: CacheService tự chuyển sang bộ nhớ, request không bị treo
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 5_000,
    // Gửi gói giữ kết nối TCP định kỳ: thiết bị mạng / nhà cung cấp hay cắt kết nối để rảnh lâu
    keepAlive: 30_000,
    retryStrategy: (times) => Math.min(times * 500, 10_000),
  });

  let warned = false;
  client.on('error', (err: Error & { code?: string }) => {
    // Bắt buộc có listener: ioredis phát 'error' mà không ai nghe sẽ làm tiến trình văng
    if (warned) return;
    warned = true;
    // Lỗi mạng của ioredis nhiều khi không có message, chỉ có code (ECONNREFUSED, ENOTFOUND, ETIMEDOUT…)
    logger.warn(`Kết nối Redis lỗi: ${err.code || err.message || String(err)} — tạm chạy bộ đệm trong bộ nhớ`);
    setTimeout(() => (warned = false), 60_000).unref();
  });
  client.on('ready', () => {
    warned = false;
    logger.log(`Đã kết nối Redis (${safeHost(url)})`);
  });
  return client;
}

/** Chờ client sẵn sàng, tối đa `timeoutMs`; không bao giờ ném lỗi (Redis là thành phần tùy chọn) */
export function waitUntilReady(client: Redis, timeoutMs: number): Promise<void> {
  if (client.status === 'ready') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      client.off('ready', done);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    timer.unref();
    client.once('ready', done);
  });
}

/** Chỉ in host để không lộ token trong log */
function safeHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '(url không hợp lệ)';
  }
}

/**
 * Global: mọi module dùng được CacheService / TokenRevocationService / REDIS_CLIENT mà không cần import.
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => {
        const client = createRedisClient(config);
        // Chờ kết nối xong rồi mới cho ứng dụng nhận request: các lệnh gọi ngay lúc khởi động không còn rơi vào
        // khoảng "chưa nối xong". Redis không nối được thì vẫn khởi động (chạy bộ nhớ) sau thời gian chờ.
        if (client) await waitUntilReady(client, 5_000);
        return client;
      },
    },
    CacheService,
    TokenRevocationService,
    RedisLockService,
  ],
  exports: [REDIS_CLIENT, CacheService, TokenRevocationService, RedisLockService],
})
export class RedisModule implements OnModuleDestroy {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis | null) {}

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }
}
