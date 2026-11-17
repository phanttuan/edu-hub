import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CourseController } from './course.controller.js';
import { CourseService } from './course.service.js';
import { DatabaseModule } from '../../database/database.module.js';
import { QuizAttemptModule } from '../quiz-attempt/quiz-attempt.module.js';
import { AiModule } from '../ai/ai.module.js';
import { LearningContentModule } from '../learning-content/learning-content.module.js';
import { AssignmentModule } from '../assignment/assignment.module.js';
import { QuizModule } from '../quiz/quiz.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { NotificationModule } from '../notification/notification.module.js';
import { TeachingPlanController } from './teaching-plan/teaching-plan.controller.js';
import { TeachingPlanService } from './teaching-plan/teaching-plan.service.js';

@Module({
  // QuizAttemptModule: chốt lượt làm bài dở khi gỡ sinh viên khỏi khóa học
  imports: [DatabaseModule, JwtModule.register({}), QuizAttemptModule, AiModule, LearningContentModule, AssignmentModule, QuizModule, CalendarModule, NotificationModule],
  controllers: [CourseController, TeachingPlanController],
  providers: [CourseService, TeachingPlanService],
  exports: [CourseService],
})
export class CourseModule {}

