import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { ResourceModule } from '../resource/resource.module.js';
import { SubmissionController } from './submission.controller.js';
import { SubmissionService } from './submission.service.js';
import { SubmissionExportService } from './submission-export.service.js';

@Module({
  imports: [DatabaseModule, JwtModule.register({}), ResourceModule],
  controllers: [SubmissionController],
  // SubmissionExportService: việc nền nén tệp bài nộp (NC-A3) — JobQueue do JobsModule toàn cục cung cấp
  providers: [SubmissionService, SubmissionExportService],
  exports: [SubmissionService],
})
export class SubmissionModule {}
