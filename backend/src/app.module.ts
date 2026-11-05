import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, APP_INTERCEPTOR, APP_FILTER } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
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
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 60,
      },
    ]),
    ScheduleModule.forRoot(),
    DatabaseModule,
    NotificationModule,
    UserModule,
    MailModule,
    AuthModule,
    CourseModule,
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
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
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
