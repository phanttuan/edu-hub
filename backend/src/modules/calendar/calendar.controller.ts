import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { AdminWritable } from '../../common/decorators/admin-writable.decorator.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { CalendarService } from './calendar.service.js';
import { CreateCalendarEventDto } from './dto/create-calendar-event.dto.js';
import { UpdateCalendarEventDto } from './dto/update-calendar-event.dto.js';
import { QueryCalendarEventsDto } from './dto/query-calendar-events.dto.js';

function parseEventId(raw: string): bigint {
  const trimmed = (raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new BadRequestException(
      'Mã sự kiện (eventId) không hợp lệ hoặc bị thiếu',
    );
  }
  return BigInt(trimmed);
}

@AdminWritable()
@UseGuards(JwtAuthGuard)
@Controller('calendar-events')
export class CalendarController {
  constructor(private readonly calendarService: CalendarService) {}

  @Get()
  async listEvents(
    @Req() req: RequestWithUser,
    @Query() query: QueryCalendarEventsDto,
  ) {
    const data = await this.calendarService.listEvents(
      {
        id: BigInt(req.user!.id),
        role: req.user!.role,
      },
      query,
    );
    return {
      message: 'Lấy danh sách sự kiện lịch thành công',
      data,
    };
  }

  /** Giáo viên chủ khóa học: hoạt động (bài học / bài tập / đề kiểm tra) có thể gắn vào sự kiện khóa học */
  @Get('linkable-activities')
  async listLinkableActivities(
    @Req() req: RequestWithUser,
    @Query('courseId') courseIdParam: string,
  ) {
    const trimmed = (courseIdParam ?? '').trim();
    if (!/^[1-9]\d*$/.test(trimmed)) {
      throw new BadRequestException('Mã khóa học (courseId) không hợp lệ hoặc bị thiếu');
    }
    const data = await this.calendarService.listLinkableActivities(
      { id: BigInt(req.user!.id), role: req.user!.role },
      BigInt(trimmed),
    );
    return { message: 'Lấy danh sách hoạt động thành công', data };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async createEvent(
    @Req() req: RequestWithUser,
    @Body() dto: CreateCalendarEventDto,
  ) {
    const data = await this.calendarService.createEvent(
      {
        id: BigInt(req.user!.id),
        role: req.user!.role,
      },
      dto,
    );
    return {
      message: 'Tạo sự kiện lịch thành công',
      data,
    };
  }

  /** Chi tiết một sự kiện — dùng khi mở từ thông báo */
  @Get(':eventId')
  async getEvent(@Req() req: RequestWithUser, @Param('eventId') eventIdParam: string) {
    const data = await this.calendarService.getEvent(
      { id: BigInt(req.user!.id), role: req.user!.role },
      parseEventId(eventIdParam),
    );
    return { message: 'Lấy sự kiện lịch thành công', data };
  }

  @Patch(':eventId')
  async updateEvent(
    @Req() req: RequestWithUser,
    @Param('eventId') eventIdParam: string,
    @Body() dto: UpdateCalendarEventDto,
  ) {
    const eventId = parseEventId(eventIdParam);
    const data = await this.calendarService.updateEvent(
      {
        id: BigInt(req.user!.id),
        role: req.user!.role,
      },
      eventId,
      dto,
    );
    return {
      message: 'Cập nhật sự kiện lịch thành công',
      data,
    };
  }

  @Delete(':eventId')
  async deleteEvent(
    @Req() req: RequestWithUser,
    @Param('eventId') eventIdParam: string,
  ) {
    const eventId = parseEventId(eventIdParam);
    const data = await this.calendarService.deleteEvent(
      {
        id: BigInt(req.user!.id),
        role: req.user!.role,
      },
      eventId,
    );
    return {
      message: 'Đã hủy sự kiện lịch thành công',
      data,
    };
  }
}
