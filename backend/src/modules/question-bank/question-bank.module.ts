import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { QuestionBankController } from './question-bank.controller.js';
import { QuestionBankService } from './question-bank.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { AiModule } from '../ai/ai.module.js';
import { ResourceModule } from '../resource/resource.module.js';
import { AiQuestionController } from './ai/ai-question.controller.js';
import { AiQuestionService } from './ai/ai-question.service.js';

@Module({
  imports: [DatabaseModule, AiModule, ResourceModule, JwtModule.register({})],
  controllers: [QuestionBankController, AiQuestionController],
  providers: [QuestionBankService, AiQuestionService],
  exports: [QuestionBankService],
})
export class QuestionBankModule {}
