import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { CalendarController } from './calendar.controller.js';
import {
  CalendarEventScope,
  UserRole,
} from '../../generated/prisma/enums.js';

describe('CalendarController', () => {
  let controller: CalendarController;
  let service: any;

  beforeEach(() => {
    service = {
      listEvents: vi.fn(),
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
    };
    controller = new CalendarController(service);
  });

  const teacherReq: any = {
    user: { id: '10', role: UserRole.TEACHER, email: 'gv@test.com' },
  };

  it('rejects invalid eventId param with BadRequestException', async () => {
    await expect(
      controller.updateEvent(teacherReq, 'invalid-id', { title: 'X' }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.deleteEvent(teacherReq, '0'),
    ).rejects.toThrow(BadRequestException);
  });

  it('delegates createEvent, listEvents, updateEvent, and deleteEvent to CalendarService', async () => {
    service.createEvent.mockResolvedValue({ id: '100', title: 'Test' });
    const created = await controller.createEvent(teacherReq, {
      title: 'Test',
      scope: CalendarEventScope.PERSONAL,
      startAt: '2026-10-28T09:00:00.000Z',
    });
    expect(created.data.id).toBe('100');

    service.listEvents.mockResolvedValue([{ id: '100' }]);
    const listed = await controller.listEvents(teacherReq, {});
    expect(listed.data).toHaveLength(1);

    service.updateEvent.mockResolvedValue({ id: '100', title: 'Updated' });
    const updated = await controller.updateEvent(teacherReq, '100', {
      title: 'Updated',
    });
    expect(updated.data.title).toBe('Updated');

    service.deleteEvent.mockResolvedValue({ id: '100', deleted: true });
    const deleted = await controller.deleteEvent(teacherReq, '100');
    expect(deleted.data.deleted).toBe(true);
  });
});
