import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger, ValidationPipe, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { CorsIoAdapter } from './common/adapters/cors-io.adapter.js';
import { createOriginCheckMiddleware } from './common/middleware/origin-check.middleware.js';
import { flattenValidationErrors } from './common/utils/validation-errors.js';
import { REDIS_CLIENT } from './common/redis/redis.constants.js';
import { requestContextMiddleware } from './common/audit/request-context.js';
import { createHttpLogger, createRootLogger, PinoLoggerService } from './common/observability/logger.js';
import { createHttpMetricsMiddleware } from './common/observability/http-observability.js';
import { PromMetricsService } from './common/observability/prom-metrics.service.js';
import { initSentry } from './common/observability/sentry.js';
import { setupOpenApi } from './openapi.js';
import type { Redis } from 'ioredis';

/** Giới hạn kích thước body JSON / form (không ảnh hưởng upload multipart do Multer xử lý riêng) */
const BODY_SIZE_LIMIT = '1mb';

/** Đường dẫn vận hành nằm ngoài tiền tố API (bộ cân bằng tải / Prometheus gọi cố định, không phụ thuộc API_PREFIX) */
const OPS_ROUTES = ['/', 'health', 'ready', 'metrics'];

async function bootstrap() {
  // Giữ log khởi động trong bộ đệm tới khi logger pino sẵn sàng (cần ConfigService đọc LOG_LEVEL / LOG_FORMAT)
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('app.nodeEnv', 'development');
  const isProduction = nodeEnv === 'production';

  // 0. Nhật ký có cấu trúc (NC-A6): mọi `new Logger(...)` của Nest đi qua pino từ đây
  const rootLogger = createRootLogger({
    nodeEnv,
    level: configService.get<string>('LOG_LEVEL'),
    format: configService.get<string>('LOG_FORMAT'),
  });
  app.useLogger(new PinoLoggerService(rootLogger));
  const logger = new Logger('App');

  // 0a. Theo dõi lỗi 5xx bằng Sentry — chỉ bật khi có SENTRY_DSN
  if (
    initSentry({
      dsn: configService.get<string>('SENTRY_DSN'),
      environment: configService.get<string>('SENTRY_ENVIRONMENT') || nodeEnv,
      tracesSampleRate: Number(configService.get<string | number>('SENTRY_TRACES_SAMPLE_RATE') ?? 0) || 0,
    })
  ) {
    logger.log('Đã bật theo dõi lỗi Sentry');
  }

  const port = configService.get<number>('app.port', 5000);
  const apiPrefix = configService.get<string>('app.apiPrefix', 'api/v1');
  const corsOrigins = configService.get<string[]>('app.corsOrigins', [
    'http://localhost:3000',
  ]);

  // 1. Kích hoạt Graceful Shutdown (việc nền đang chạy được chờ xong — NC-A3)
  app.enableShutdownHooks();

  // 2. Tin tưởng reverse proxy (1 hop) để req.ip / rate-limit nhận đúng IP client thay vì IP của proxy.
  //    Tự bật ở production, hoặc bật thủ công qua TRUST_PROXY=true.
  const trustProxy = configService.get<boolean>('TRUST_PROXY') ?? isProduction;
  if (trustProxy) {
    app.set('trust proxy', 1);
  }

  // 2a. Mã yêu cầu + nhật ký mỗi yêu cầu + chỉ số HTTP — gắn đầu tiên để đo trọn thời gian xử lý (NC-A6)
  app.use(requestContextMiddleware);
  app.use(createHttpLogger(rootLogger));
  app.use(createHttpMetricsMiddleware(app.get(PromMetricsService)));

  // 3. Header bảo mật cơ bản (helmet). API chỉ trả JSON nên tắt CSP;
  //    CORP đặt cross-origin để frontend ở origin khác vẫn tải được tệp / ảnh từ API.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  // 4. Giới hạn kích thước body JSON / urlencoded (đăng ký trước để Nest không gắn parser mặc định không giới hạn)
  app.useBodyParser('json', { limit: BODY_SIZE_LIMIT });
  app.useBodyParser('urlencoded', { extended: true, limit: BODY_SIZE_LIMIT });

  // 5. Middleware phân tích Cookie (đọc HttpOnly token)
  app.use(cookieParser());

  // 6. Cấu hình CORS (cho phép gửi kèm credentials/cookie)
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'X-Request-Id'],
    // Cho frontend đọc tên tệp / số tệp khi tải gói .zip bài nộp, và mã yêu cầu để báo lỗi kèm mã đối chiếu
    exposedHeaders: ['Content-Disposition', 'X-Submission-Files', 'X-Request-Id'],
  });

  // 6a. Chống CSRF: request thay đổi dữ liệu từ trình duyệt phải đến từ origin trong CORS_ORIGINS
  //     (CORS không chặn được form POST / simple request, còn cookie SameSite=None vẫn được gửi kèm)
  app.use(createOriginCheckMiddleware(corsOrigins));

  // 6b. WebSocket (Socket.IO) cho thông báo realtime: cùng origin CORS, cho gửi cookie để xác thực;
  //     có REDIS_URL thì dùng Redis adapter để nhiều instance cùng phát được thông báo
  const redis = app.get<Redis | null>(REDIS_CLIENT, { strict: false });
  app.useWebSocketAdapter(new CorsIoAdapter(app, corsOrigins, redis));

  // 7. Thiết lập tiền tố API toàn cục (trừ đường dẫn vận hành /health, /ready, /metrics)
  app.setGlobalPrefix(apiPrefix, {
    exclude: OPS_ROUTES,
  });

  // 7a. Tài liệu OpenAPI (NC-A7) — tắt ở production trừ khi SWAGGER_ENABLED=true
  setupOpenApi(app);

  // 8. Global Validation Pipe với format lỗi chuẩn theo từng trường input
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      exceptionFactory: (validationErrors = []) =>
        new BadRequestException({
          message: 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.',
          errors: flattenValidationErrors(validationErrors),
        }),
    }),
  );

  // 9. Khởi động ứng dụng
  await app.listen(port);

  logger.log(
    `🚀 Ứng dụng sẵn sàng: http://localhost:${port}/${apiPrefix} [${nodeEnv}]${trustProxy ? ' (trust proxy)' : ''}`,
  );
}

await bootstrap();
