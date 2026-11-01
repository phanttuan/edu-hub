import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { QuizAttemptController } from './quiz-attempt.controller.js';
import { QuizAttemptService } from './quiz-attempt.service.js';
import { QuizGradeSyncService } from './quiz-grade-sync.service.js';
import { QuizAttemptScheduler } from './quiz-attempt.scheduler.js';

@Module({
  imports: [DatabaseModule, JwtModule.register({})],
  controllers: [QuizAttemptController],
  // QuizAttemptScheduler: job mỗi phút tự chốt lượt quá hạn (cần ScheduleModule.forRoot() ở AppModule)
  providers: [QuizAttemptService, QuizGradeSyncService, QuizAttemptScheduler],
  exports: [QuizAttemptService, QuizGradeSyncService],
})
export class QuizAttemptModule {}
