import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MulterModule } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { resolveMaxFileBytes } from '../resource/resource-upload.service.js';
import { CourseController } from './course.controller.js';
import { CourseService } from './course.service.js';
import { CourseTrashController } from './course-trash.controller.js';
import { CourseTrashService } from './course-trash.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { QuizAttemptModule } from '../quiz-attempt/quiz-attempt.module.js';
import { AiModule } from '../ai/ai.module.js';
import { LearningContentModule } from '../learning-content/learning-content.module.js';
import { AssignmentModule } from '../assignment/assignment.module.js';
import { QuizModule } from '../quiz/quiz.module.js';
import { ResourceModule } from '../resource/resource.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { TeachingPlanController } from './teaching-plan/teaching-plan.controller.js';
import { TeachingPlanService } from './teaching-plan/teaching-plan.service.js';
import { LearningAnalysisController } from './learning-analysis/learning-analysis.controller.js';
import { LearningAnalysisService } from './learning-analysis/learning-analysis.service.js';
import { LearningFollowUpService } from './learning-analysis/learning-follow-up.service.js';

@Module({
  // QuizAttemptModule: chốt lượt làm bài dở khi gỡ học viên khỏi khóa học
  imports: [
    DatabaseModule,
    JwtModule.register({}),
    QuizAttemptModule,
    AiModule,
    LearningContentModule,
    AssignmentModule,
    QuizModule,
    ResourceModule,
    NotificationModule,
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        limits: {
          fileSize: resolveMaxFileBytes(
            config.get<string>('UPLOAD_MAX_FILE_MB'),
          ),
        },
      }),
    }),
  ],
  controllers: [CourseController, CourseTrashController, TeachingPlanController, LearningAnalysisController],
  providers: [CourseService, CourseTrashService, TeachingPlanService, LearningAnalysisService, LearningFollowUpService],
  exports: [CourseService],
})
export class CourseModule {}
