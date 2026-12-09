import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { QuizController } from './quiz.controller.js';
import { QuizService } from './quiz.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { QuizAttemptModule } from '../quiz-attempt/quiz-attempt.module.js';
import { AiModule } from '../ai/ai.module.js';
import { ItemAnalysisController } from './item-analysis/item-analysis.controller.js';
import { ItemAnalysisService } from './item-analysis/item-analysis.service.js';

@Module({
  // QuizAttemptModule cung cấp QuizGradeSyncService để tính lại điểm sổ khi đổi cách tính điểm nhiều lượt
  imports: [DatabaseModule, JwtModule.register({}), QuizAttemptModule, AiModule],
  controllers: [QuizController, ItemAnalysisController],
  providers: [QuizService, ItemAnalysisService],
  exports: [QuizService],
})
export class QuizModule {}
