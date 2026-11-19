import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { LearningContentController } from './learning-content.controller.js';
import { LearningContentService } from './learning-content.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { ResourceModule } from '../resource/resource.module.js';
import { AiModule } from '../ai/ai.module.js';
import { LearningObjectiveController } from './objectives/learning-objective.controller.js';
import { LearningObjectiveService } from './objectives/learning-objective.service.js';

@Module({
  imports: [DatabaseModule, ResourceModule, AiModule, JwtModule.register({})],
  controllers: [LearningContentController, LearningObjectiveController],
  providers: [LearningContentService, LearningObjectiveService],
  exports: [LearningContentService],
})
export class LearningContentModule {}

