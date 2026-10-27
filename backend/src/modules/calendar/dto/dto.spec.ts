import { describe, it, expect } from 'vitest';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateCalendarEventDto } from './create-calendar-event.dto.js';
import { UpdateCalendarEventDto } from './update-calendar-event.dto.js';
import {
  CalendarEventScope,
  CalendarItemType,
} from '../../../generated/prisma/enums.js';

describe('Calendar Event DTOs', () => {
  it('validates a valid COURSE event creation DTO', async () => {
    const dto = plainToInstance(CreateCalendarEventDto, {
      title: 'Buổi ôn tập giữa kỳ',
      scope: CalendarEventScope.COURSE,
      itemType: CalendarItemType.EVENT,
      courseId: '10',
      startAt: '2026-10-28T09:00:00.000Z',
      endAt: '2026-10-28T11:00:00.000Z',
      location: 'Phòng B203',
      description: 'Ôn tập chương 1-3',
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('validates a PERSONAL task without endAt (withoutDuration)', async () => {
    const dto = plainToInstance(CreateCalendarEventDto, {
      title: 'Tự giải đề mẫu',
      scope: CalendarEventScope.PERSONAL,
      itemType: CalendarItemType.TASK,
      tagCourseId: '10',
      startAt: '2026-10-29T20:00:00.000Z',
      withoutDuration: true,
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });

  it('rejects empty title or invalid ISO startAt', async () => {
    const dto = plainToInstance(CreateCalendarEventDto, {
      title: '   ',
      scope: CalendarEventScope.PERSONAL,
      startAt: 'not-a-date',
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThanOrEqual(2);
  });

  it('validates UpdateCalendarEventDto with isCompleted toggle', async () => {
    const dto = plainToInstance(UpdateCalendarEventDto, {
      isCompleted: true,
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});
