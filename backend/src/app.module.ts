import { AdminModule } from './modules/admin/admin.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppThrottlerGuard } from './common/guards/app-throttler.guard.js';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard.js';
import { RolesGuard } from './common/guards/roles.guard.js';
import { ScheduleModule } from '@nestjs/schedule';
import type { Redis } from 'ioredis';
import { RedisModule } from './common/redis/redis.module.js';
import { AuditModule } from './common/audit/audit.module.js';
import { DEFAULT_REDIS_KEY_PREFIX, REDIS_CLIENT } from './common/redis/redis.constants.js';
import { RedisThrottlerStorage } from './common/redis/redis-throttler.storage.js';
import { appConfig } from './config/app.config.js';
import { validateEnvironment } from './config/env.validation.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseModule } from './database/database.module.js';
import { UserModule } from './user/user.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CourseModule } from './modules/course/course.module.js';
import { ResourceModule } from './modules/resource/resource.module.js';
import { LearningContentModule } from './modules/learning-content/learning-content.module.js';
import { AssignmentModule } from './modules/assignment/assignment.module.js';
import { SubmissionModule } from './modules/submission/submission.module.js';
import { QuizModule } from './modules/quiz/quiz.module.js';
import { QuestionBankModule } from './modules/question-bank/question-bank.module.js';
import { QuizAttemptModule } from './modules/quiz-attempt/quiz-attempt.module.js';
import { CalendarModule } from './modules/calendar/calendar.module.js';
import { GradebookModule } from './modules/gradebook/gradebook.module.js';
import { AnnouncementModule } from './modules/announcement/announcement.module.js';
import { NotificationModule } from './modules/notification/notification.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { ObservabilityModule } from './modules/observability/observability.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { UploadsModule } from './modules/uploads/uploads.module.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      load: [appConfig],
      validate: validateEnvironment,
    }),
    RedisModule,
    AuditModule,
    // AppThrottlerGuard kiểm chữ ký access token để đếm rate-limit theo người dùng
    JwtModule.register({}),
    // Bộ đếm rate-limit đặt trên Redis khi có REDIS_URL (dùng chung mọi instance, không mất khi restart);
    // chưa có thì dùng bộ nhớ tiến trình như mặc định của @nestjs/throttler
    ThrottlerModule.forRootAsync({
      imports: [RedisModule],
      inject: [REDIS_CLIENT, ConfigService],
      useFactory: (redis: Redis | null, config: ConfigService) => ({
        throttlers: [{ ttl: 60000, limit: 60 }],
        storage: redis
          ? new RedisThrottlerStorage(redis, config.get<string>('REDIS_KEY_PREFIX') || DEFAULT_REDIS_KEY_PREFIX)
          : undefined,
      }),
    }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    // NC-A6: chỉ số Prometheus, /health, /ready, /metrics
    ObservabilityModule,
    // NC-A3: hàng đợi việc nền — đặt SAU DatabaseModule để khi tắt máy được hủy trước (còn ghi được trạng thái việc)
    JobsModule,
    // NC-A8: tải tệp thẳng lên kho
    UploadsModule,
    AiModule,
    NotificationModule,
    UserModule,
    MailModule,
    AuthModule,
    CourseModule,
    AdminModule,
    ResourceModule,
    LearningContentModule,
    AssignmentModule,
    SubmissionModule,
    QuizModule,
    QuestionBankModule,
    QuizAttemptModule,
    CalendarModule,
    GradebookModule,
    AnnouncementModule,
    DashboardModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    // CS-49: xác thực là mặc định toàn cục — route công khai phải gắn @Public(). Quên gắn guard ở controller
    // mới không còn làm lộ API. RolesGuard chạy sau (chỉ có tác dụng ở route gắn @Roles).
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
