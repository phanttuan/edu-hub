import 'reflect-metadata';
import { readAiConfig } from './ai.config.js';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  validateSync, IsNumberString } from 'class-validator';

export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export class EnvironmentVariables {
  @IsEnum(Environment)
  @IsOptional()
  NODE_ENV: Environment = Environment.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  @Transform(({ value }) => parseInt(value, 10))
  @IsOptional()
  PORT: number = 5000;

  @IsString()
  @IsOptional()
  API_PREFIX: string = 'api/v1';

  @IsString()
  @IsOptional()
  CORS_ORIGINS: string = 'http://localhost:3000';

  @IsString()
  @IsNotEmpty({ message: 'JWT_SECRET là bắt buộc để xác thực người dùng' })
  @MinLength(32, { message: 'JWT_SECRET phải có tối thiểu 32 ký tự' })
  JWT_SECRET: string;

  // Bật khi chạy sau reverse proxy (Nginx, Render, Railway...) để rate-limit nhận đúng IP client.
  // Mặc định tự bật ở NODE_ENV=production.
  @IsBoolean()
  @Transform(({ value }) => {
    if (value === 'true' || value === true || value === '1' || value === 1)
      return true;
    if (value === 'false' || value === false || value === '0' || value === 0)
      return false;
    return value;
  })
  @IsOptional()
  TRUST_PROXY?: boolean;

  // Domain đặt cho cookie phiên đăng nhập (vd. ".eduhub.vn") khi frontend và backend ở subdomain khác nhau.
  // Bỏ trống = cookie host-only (phù hợp localhost / cùng host).
  @IsString()
  @IsOptional()
  COOKIE_DOMAIN?: string;

  // --- Cấu hình Database PostgreSQL ---

  // Chuỗi kết nối PostgreSQL — PrismaService chỉ đọc biến này (các biến DB_HOST / DB_PORT / DB_USERNAME /
  // DB_PASSWORD / DB_DATABASE / DB_SYNCHRONIZE thời TypeORM không còn tác dụng nên đã bỏ — CS-49)
  @IsString()
  @IsOptional()
  DATABASE_URL?: string;

  @IsBoolean()
  @Transform(({ value }) => {
    if (value === 'true' || value === true || value === '1' || value === 1)
      return true;
    if (value === 'false' || value === false || value === '0' || value === 0)
      return false;
    return value;
  })
  @IsOptional()
  DB_SSL: boolean = false;

  @IsBoolean()
  @Transform(({ value }) => {
    if (value === 'true' || value === true || value === '1' || value === 1)
      return true;
    if (value === 'false' || value === false || value === '0' || value === 0)
      return false;
    return value;
  })
  @IsOptional()
  DB_LOGGING: boolean = false;

  @IsInt()
  @Min(1)
  @Max(100)
  @Transform(({ value }) => parseInt(value, 10))
  @IsOptional()
  DB_POOL_MAX: number = 20;

  @IsInt()
  @Min(0)
  @Max(50)
  @Transform(({ value }) => parseInt(value, 10))
  @IsOptional()
  DB_POOL_MIN: number = 2;

  // Thời gian tối đa một câu lệnh SQL (ms, 0 = tắt) — dùng ở PrismaService (CS-61)
  @IsInt({ message: 'DB_STATEMENT_TIMEOUT_MS phải là số nguyên (mili-giây)' })
  @Min(0)
  @Max(600000)
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsOptional()
  DB_STATEMENT_TIMEOUT_MS: number = 30000;

  // Thời gian chờ lấy / mở kết nối cơ sở dữ liệu (ms) — dùng ở PrismaService (CS-61)
  @IsInt({ message: 'DB_CONNECTION_TIMEOUT_MS phải là số nguyên (mili-giây)' })
  @Min(1)
  @Max(120000)
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsOptional()
  DB_CONNECTION_TIMEOUT_MS: number = 10000;

  // --- Cấu hình JWT Auth (Đồng bộ chuẩn 4 biến duy nhất) ---
  @IsString()
  @IsOptional()
  JWT_EXPIRES_IN: string = '15m';

  // Bắt buộc, không có giá trị mặc định: quên set ở production là có thể giả mạo refresh token
  @IsString()
  @IsNotEmpty({ message: 'JWT_REFRESH_SECRET là bắt buộc để ký Refresh Token' })
  @MinLength(32, { message: 'JWT_REFRESH_SECRET phải có tối thiểu 32 ký tự' })
  JWT_REFRESH_SECRET: string;

  @IsString()
  @IsOptional()
  JWT_REFRESH_EXPIRES_IN: string = '7d';

  // Tùy chọn tương thích ngược nếu còn sót lại ở môi trường cũ
  @IsString()
  @IsOptional()
  JWT_ACCESS_SECRET?: string;

  @IsString()
  @IsOptional()
  JWT_ACCESS_EXPIRES_IN?: string;

  // --- Cấu hình Resend Email ---
  @IsString()
  @IsOptional()
  RESEND_API_KEY?: string;

  @IsString()
  @IsOptional()
  EMAIL_FROM: string = 'EduHub <onboarding@resend.dev>';

  @IsString()
  @IsOptional()
  APP_LOGO_URL: string = 'https://files.catbox.moe/27b245.png';

  // --- Cấu hình Google OAuth 2.0 ---
  @IsString()
  @IsOptional()
  GOOGLE_CLIENT_ID?: string;

  @IsString()
  @IsOptional()
  GOOGLE_CLIENT_SECRET?: string;

  // --- Chính sách tự đăng ký (CS-43) ---
  // Tên miền email được tự đăng ký vai trò Giáo viên, phân tách dấu phẩy (vd. "hcmute.edu.vn,truong.edu.vn").
  // Bỏ trống = ai cũng tự đăng ký Giáo viên được (giữ luồng demo); mặc định của form đăng ký luôn là Học viên.
  @IsString()
  @IsOptional()
  TEACHER_SIGNUP_DOMAINS?: string;

  // --- Cấu hình Cloudinary (Quản lý lưu trữ tài liệu và media) ---
  @IsString()
  @IsOptional()
  CLOUDINARY_CLOUD_NAME?: string;

  @IsString()
  @IsOptional()
  CLOUDINARY_API_KEY?: string;

  @IsString()
  @IsOptional()
  CLOUDINARY_API_SECRET?: string;

  // Dung lượng tối đa mỗi tệp tải lên (MB), mặc định 20
  @IsNumberString({}, { message: 'UPLOAD_MAX_FILE_MB phải là số' })
  @IsOptional()
  UPLOAD_MAX_FILE_MB?: string;

  // --- Redis (Upstash) — tùy chọn: cache dùng chung, rate-limit, thu hồi token, Socket.IO nhiều instance ---
  // Bỏ trống → mọi thứ chạy trong bộ nhớ tiến trình (phù hợp dev / một instance).
  @IsString()
  @IsOptional()
  REDIS_URL?: string;

  @IsString()
  @IsOptional()
  REDIS_KEY_PREFIX?: string;
}

export function validateEnvironment(
  config: Record<string, unknown>,
): EnvironmentVariables {
  readAiConfig(config);
  const validatedConfig = plainToInstance(EnvironmentVariables, config);

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  // Hai khóa ký phải khác nhau để access token không thể dùng thay refresh token và ngược lại
  if (
    errors.length === 0 &&
    validatedConfig.JWT_SECRET === validatedConfig.JWT_REFRESH_SECRET
  ) {
    throw new Error(
      `\n============================================================\n` +
        `🚨 LỖI CẤU HÌNH BIẾN MÔI TRƯỜNG (.env):\n` +
        `  ❌ [JWT_REFRESH_SECRET]: phải khác JWT_SECRET\n` +
        `============================================================\n`,
    );
  }

  if (errors.length > 0) {
    const formattedErrors = errors
      .map((error) => {
        const constraints = error.constraints
          ? Object.values(error.constraints).join(', ')
          : 'Giá trị không hợp lệ';
        return `  ❌ [${error.property}]: ${constraints} (Giá trị hiện tại: ${describeEnvValue(error.property, error.value)})`;
      })
      .join('\n');

    throw new Error(
      `\n============================================================\n` +
        `🚨 LỖI CẤU HÌNH BIẾN MÔI TRƯỜNG (.env):\n` +
        `${formattedErrors}\n` +
        `💡 Vui lòng kiểm tra lại file .env của bạn.\n` +
        `============================================================\n`,
    );
  }

  return validatedConfig;
}

/** Biến chứa bí mật / thông tin đăng nhập: không bao giờ in giá trị ra log */
const SENSITIVE_ENV = /SECRET|PASSWORD|KEY|TOKEN|DATABASE_URL|REDIS_URL|CLOUDINARY_URL/i;

/** Mô tả giá trị biến môi trường trong thông báo lỗi mà không làm lộ bí mật (log CI / máy chủ) */
export function describeEnvValue(property: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '(trống)';
  if (SENSITIVE_ENV.test(property)) return `(ẩn, dài ${String(value).length} ký tự)`;
  return `"${String(value)}"`;
}
