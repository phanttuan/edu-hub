import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  ConsoleLogger,
  Logger,
  ValidationPipe,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { CorsIoAdapter } from './common/adapters/cors-io.adapter.js';
import { createOriginCheckMiddleware } from './common/middleware/origin-check.middleware.js';
import { REDIS_CLIENT } from './common/redis/redis.constants.js';
import type { Redis } from 'ioredis';

/** Giới hạn kích thước body JSON / form (không ảnh hưởng upload multipart do Multer xử lý riêng) */
const BODY_SIZE_LIMIT = '1mb';

/**
 * Logger tùy chỉnh: loại bỏ các log khởi tạo rườm rà của NestJS (InstanceLoader, RoutesResolver, RouterExplorer)
 */
class AppLogger extends ConsoleLogger {
  override log(message: any, context?: string) {
    if (
      context === 'InstanceLoader' ||
      context === 'RoutesResolver' ||
      context === 'RouterExplorer'
    ) {
      return;
    }
    super.log(message, context);
  }
}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new AppLogger(),
  });
  const logger = new Logger('App');
  const configService = app.get(ConfigService);

  const port = configService.get<number>('app.port', 5000);
  const apiPrefix = configService.get<string>('app.apiPrefix', 'api/v1');
  const corsOrigins = configService.get<string[]>('app.corsOrigins', [
    'http://localhost:3000',
  ]);
  const nodeEnv = configService.get<string>('app.nodeEnv', 'development');
  const isProduction = nodeEnv === 'production';

  // 1. Kích hoạt Graceful Shutdown
  app.enableShutdownHooks();

  // 2. Tin tưởng reverse proxy (1 hop) để req.ip / rate-limit nhận đúng IP client thay vì IP của proxy.
  //    Tự bật ở production, hoặc bật thủ công qua TRUST_PROXY=true.
  const trustProxy = configService.get<boolean>('TRUST_PROXY') ?? isProduction;
  if (trustProxy) {
    app.set('trust proxy', 1);
  }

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
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
    // Cho frontend đọc tên tệp / số tệp khi tải gói .zip bài nộp
    exposedHeaders: ['Content-Disposition', 'X-Submission-Files'],
  });

  // 6a. Chống CSRF: request thay đổi dữ liệu từ trình duyệt phải đến từ origin trong CORS_ORIGINS
  //     (CORS không chặn được form POST / simple request, còn cookie SameSite=None vẫn được gửi kèm)
  app.use(createOriginCheckMiddleware(corsOrigins));

  // 6b. WebSocket (Socket.IO) cho thông báo realtime: cùng origin CORS, cho gửi cookie để xác thực;
  //     có REDIS_URL thì dùng Redis adapter để nhiều instance cùng phát được thông báo
  const redis = app.get<Redis | null>(REDIS_CLIENT, { strict: false });
  app.useWebSocketAdapter(new CorsIoAdapter(app, corsOrigins, redis));

  // 7. Thiết lập tiền tố API toàn cục
  app.setGlobalPrefix(apiPrefix, {
    exclude: ['/'],
  });

  // 8. Global Validation Pipe với format lỗi chuẩn theo từng trường input
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
      exceptionFactory: (validationErrors = []) => {
        const errors: Record<string, string> = {};
        for (const err of validationErrors) {
          if (err.constraints) {
            errors[err.property] = Object.values(err.constraints)[0];
          }
        }
        return new BadRequestException({
          message: 'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.',
          errors,
        });
      },
    }),
  );

  // 9. Khởi động ứng dụng
  await app.listen(port);

  logger.log(
    `🚀 Ứng dụng sẵn sàng: http://localhost:${port}/${apiPrefix} [${nodeEnv}]${trustProxy ? ' (trust proxy)' : ''}`,
  );
}

await bootstrap();
