import { describe, it, expect } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { UpdateNotificationDto } from './update-notification.dto.js';
import { QueryNotificationsDto } from './query-notifications.dto.js';

// Cấu hình giống main.ts
const pipe = new ValidationPipe({
  whitelist: true,
  transform: true,
  forbidNonWhitelisted: true,
  transformOptions: { enableImplicitConversion: true },
});
const validate = (metatype: new () => object, value: unknown, type: 'body' | 'query' = 'body') =>
  pipe.transform(value, { type, metatype });

describe('Notification DTOs', () => {
  it('UpdateNotificationDto chỉ nhận boolean thật (chuỗi "yes" / "false" bị từ chối)', async () => {
    await expect(validate(UpdateNotificationDto, { read: true })).resolves.toEqual({ read: true });
    await expect(validate(UpdateNotificationDto, { read: false })).resolves.toEqual({ read: false });
    await expect(validate(UpdateNotificationDto, { read: 'yes' })).rejects.toThrow();
    await expect(validate(UpdateNotificationDto, { read: 'false' })).rejects.toThrow();
    await expect(validate(UpdateNotificationDto, {})).rejects.toThrow();
  });

  it('QueryNotificationsDto: kiểm tra trạng thái, loại, id và giới hạn trang', async () => {
    await expect(
      validate(QueryNotificationsDto, { status: 'unread', type: 'GRADE_POSTED', courseId: '12', before: '99', limit: '20' }, 'query'),
    ).resolves.toMatchObject({ status: 'unread', type: 'GRADE_POSTED', limit: 20 });
    await expect(validate(QueryNotificationsDto, { status: 'read' }, 'query')).rejects.toThrow();
    await expect(validate(QueryNotificationsDto, { type: 'NOPE' }, 'query')).rejects.toThrow();
    await expect(validate(QueryNotificationsDto, { courseId: 'abc' }, 'query')).rejects.toThrow();
    await expect(validate(QueryNotificationsDto, { limit: '500' }, 'query')).rejects.toThrow();
  });
});
