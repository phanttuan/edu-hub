import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { GradebookController } from './gradebook.controller.js';
import { GradebookService } from './gradebook.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

@Module({
  imports: [DatabaseModule, JwtModule.register({})],
  controllers: [GradebookController],
  providers: [GradebookService, JwtAuthGuard],
  exports: [GradebookService],
})
export class GradebookModule {}
