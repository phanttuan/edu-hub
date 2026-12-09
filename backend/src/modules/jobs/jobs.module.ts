import { Global, Module } from '@nestjs/common';
import { JobQueue } from '../../common/jobs/job-queue.js';
import { JobsController } from './jobs.controller.js';
import { PgJobQueueService } from './pg-job-queue.service.js';

/**
 * Hàng đợi việc nền (NC-A3). Global: module nghiệp vụ tiêm `JobQueue` (lớp trừu tượng) mà không phải import.
 * Chỉ đăng ký MỘT provider (useClass, không thêm bí danh useExisting): bí danh khiến Nest gọi hook vòng đời và
 * đăng ký @Cron hai lần trên cùng một thể hiện.
 */
@Global()
@Module({
  controllers: [JobsController],
  providers: [{ provide: JobQueue, useClass: PgJobQueueService }],
  exports: [JobQueue],
})
export class JobsModule {}
