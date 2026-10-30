import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { CalendarController } from './calendar.controller.js';
import { CalendarService } from './calendar.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

@Module({
  imports: [DatabaseModule, JwtModule.register({})],
  controllers: [CalendarController],
  providers: [CalendarService, JwtAuthGuard],
  exports: [CalendarService],
})
export class CalendarModule {}
