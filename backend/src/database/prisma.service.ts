import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { PoolConfig } from 'pg';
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
  };
}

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
    // DB_LOGGING=true: in câu truy vấn (chỉ nên bật khi gỡ lỗi); luôn in cảnh báo / lỗi của Prisma
    const log: Prisma.LogLevel[] = boolSetting(configService, 'DB_LOGGING') ? ['query', 'warn', 'error'] : ['warn', 'error'];
    super({ adapter, log });
    this.logger.log(
      `Pool PostgreSQL: max=${pool.max} min=${pool.min} connectTimeout=${pool.connectionTimeoutMillis}ms ` +
        `statementTimeout=${pool.statement_timeout ?? 'tắt'}${pool.statement_timeout ? 'ms' : ''} ssl=${pool.ssl ? 'bật' : 'theo DATABASE_URL'}`,
    );
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('✅ Kết nối cơ sở dữ liệu PostgreSQL thành công qua Prisma 7 Driver Adapter.');
    } catch (err: any) {
      this.logger.error(`❌ Lỗi kết nối PostgreSQL: ${err.message}`, err.stack);
      throw err;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Đã ngắt kết nối cơ sở dữ liệu.');
  }
}
