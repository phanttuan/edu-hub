import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
import { PG_SESSION_OPTIONS } from '../common/constants/time-zone.js';
import { PrismaClient, type Prisma } from '../generated/prisma/client.js';

/** Đọc biến cấu hình: ưu tiên ConfigService (đã kiểm tra / chuyển kiểu), không có thì process.env (script, kiểm thử) */
function readSetting(config: ConfigService | undefined, key: string): unknown {
  const value = config?.get<unknown>(key);
  return value === undefined || value === null || value === '' ? process.env[key] : value;
}

function intSetting(config: ConfigService | undefined, key: string, fallback: number, min: number, max: number): number {
  const raw = readSetting(config, key);
  if (raw === undefined || raw === '') return fallback;
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function boolSetting(config: ConfigService | undefined, key: string): boolean {
  const raw = readSetting(config, key);
  return raw === true || raw === 1 || raw === 'true' || raw === '1';
}

/**
 * Cấu hình pool kết nối PostgreSQL (CS-61). Trước đây PrismaPg chỉ nhận chuỗi kết nối → luôn 10 kết nối mặc định,
 * không giới hạn thời gian câu lệnh; các biến DB_* khai báo trong env không có tác dụng.
 * - DB_POOL_MAX (mặc định 20) / DB_POOL_MIN (mặc định 2): số kết nối tối đa / giữ lại khi rảnh.
 * - DB_CONNECTION_TIMEOUT_MS (mặc định 10s): chờ lấy kết nối từ pool / mở kết nối mới — hết pool thì báo lỗi thay vì treo.
 * - DB_STATEMENT_TIMEOUT_MS (mặc định 30s, 0 = tắt): PostgreSQL tự hủy câu lệnh chạy quá lâu.
 * - DB_SSL=true: bật TLS (nhà cung cấp cloud). Có thể dùng `sslmode=` trong DATABASE_URL thay thế.
 */
export function buildPoolConfig(connectionString: string, config?: ConfigService): PoolConfig {
  const max = intSetting(config, 'DB_POOL_MAX', 20, 1, 100);
  const statementTimeout = intSetting(config, 'DB_STATEMENT_TIMEOUT_MS', 30_000, 0, 600_000);
  return {
    connectionString,
    max,
    min: Math.min(intSetting(config, 'DB_POOL_MIN', 2, 0, 50), max),
    connectionTimeoutMillis: intSetting(config, 'DB_CONNECTION_TIMEOUT_MS', 10_000, 1, 120_000),
    idleTimeoutMillis: 30_000,
    ...(statementTimeout > 0 ? { statement_timeout: statementTimeout } : {}),
    ...(boolSetting(config, 'DB_SSL') ? { ssl: true } : {}),
    application_name: 'eduhub-backend',
    // Ép phiên về UTC, không phụ thuộc cấu hình máy chủ DB: adapter-pg gửi thời điểm dạng UTC không kèm múi giờ,
    // nên phiên đặt múi giờ khác (vd. Asia/Bangkok) sẽ lưu lệch đúng bằng độ lệch đó và now() lệch so với ứng dụng.
    options: PG_SESSION_OPTIONS,
  };
}

export interface QueryLogSettings {
  /** DB_LOGGING=true: ghi mọi câu truy vấn */
  logAll: boolean;
  /** DB_SLOW_QUERY_MS (mặc định 500, 0 = tắt): truy vấn chạy lâu hơn mức này bị ghi cảnh báo */
  slowMs: number;
}

/** Câu SQL ghi vào nhật ký tối đa chừng này ký tự (câu `IN (...)` dài có thể tới hàng chục KB) */
export const SLOW_QUERY_MAX_CHARS = 500;

export function resolveQueryLogSettings(config?: ConfigService): QueryLogSettings {
  return {
    logAll: boolSetting(config, 'DB_LOGGING'),
    slowMs: intSetting(config, 'DB_SLOW_QUERY_MS', 500, 0, 600_000),
  };
}

/** Sự kiện `query` chỉ phát khi khai báo emit=event; cảnh báo / lỗi vẫn in thẳng ra stdout như trước */
export function buildLogDefinitions(settings: QueryLogSettings): Prisma.LogDefinition[] {
  const defs: Prisma.LogDefinition[] = [
    { level: 'warn', emit: 'stdout' },
    { level: 'error', emit: 'stdout' },
  ];
  if (settings.logAll || settings.slowMs > 0) defs.unshift({ level: 'query', emit: 'event' });
  return defs;
}

function truncateSql(sql: string): string {
  const compact = sql.replace(/\s+/g, ' ').trim();
  return compact.length > SLOW_QUERY_MAX_CHARS ? `${compact.slice(0, SLOW_QUERY_MAX_CHARS)}…` : compact;
}

/**
 * Ghi nhận truy vấn chậm (NC-A1). KHÔNG ghi tham số (`event.params`) — có thể chứa email, mật khẩu băm, nội dung bài làm.
 */
export function createQueryLogHandler(
  logger: Pick<Logger, 'warn' | 'log'>,
  settings: QueryLogSettings,
): (event: Prisma.QueryEvent) => void {
  return (event) => {
    const duration = Number(event.duration) || 0;
    if (settings.slowMs > 0 && duration >= settings.slowMs) {
      logger.warn(`Truy vấn chậm ${duration}ms: ${truncateSql(event.query)}`);
    } else if (settings.logAll) {
      // Chế độ gỡ lỗi: giữ nguyên câu đầy đủ như log `prisma:query` trước đây
      logger.log(`${duration}ms: ${event.query}`);
    }
  };
}

type QueryEventSource = { $on(event: 'query', callback: (event: Prisma.QueryEvent) => void): void };

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  constructor(configService?: ConfigService) {
    const connectionString =
      configService?.get<string>('DATABASE_URL') ||
      process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error(
        'DATABASE_URL is not configured. Please define DATABASE_URL in your environment or .env file.',
      );
    }

    const pool = buildPoolConfig(connectionString, configService);
    const adapter = new PrismaPg(pool, {
      // Kết nối rảnh trong pool bị máy chủ cắt (khởi động lại DB, mạng chập chờn): chỉ ghi log, không làm sập tiến trình
      onPoolError: (err) => new Logger(PrismaService.name).warn(`Kết nối PostgreSQL trong pool bị lỗi: ${err.message}`),
    });
    // DB_LOGGING=true: in mọi câu truy vấn (chỉ nên bật khi gỡ lỗi); DB_SLOW_QUERY_MS: cảnh báo truy vấn chậm (NC-A1).
    // Luôn in cảnh báo / lỗi của Prisma.
    const queryLog = resolveQueryLogSettings(configService);
    super({ adapter, log: buildLogDefinitions(queryLog) });
    if (queryLog.logAll || queryLog.slowMs > 0) {
      (this as unknown as QueryEventSource).$on('query', createQueryLogHandler(new Logger('PrismaQuery'), queryLog));
    }
    this.logger.log(
      `Cơ sở dữ liệu: ${pool.min}–${pool.max} kết nối, giới hạn mỗi câu lệnh ` +
        `${pool.statement_timeout ? `${Math.round(Number(pool.statement_timeout) / 1000)} giây` : 'không giới hạn'}${pool.ssl ? ', SSL bật' : ''}`,
    );
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('Đã kết nối cơ sở dữ liệu PostgreSQL');
    } catch (err: any) {
      this.logger.error(`Không kết nối được PostgreSQL: ${err.message}`, err.stack);
      throw err;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Đã ngắt kết nối cơ sở dữ liệu.');
  }
}
