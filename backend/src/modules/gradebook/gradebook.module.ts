import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { GradebookController } from './gradebook.controller.js';
import { GradebookService } from './gradebook.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { QuizAttemptModule } from '../quiz-attempt/quiz-attempt.module.js';

@Module({
  // QuizAttemptModule: dùng QuizGradeSyncService để tính lại điểm tự động khi xóa điểm ghi đè đề kiểm tra
  imports: [DatabaseModule, JwtModule.register({}), QuizAttemptModule],
  controllers: [GradebookController],
  providers: [GradebookService, JwtAuthGuard],
  exports: [GradebookService],
})
export class GradebookModule {}
