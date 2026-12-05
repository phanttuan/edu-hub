import { describe, expect, it } from 'vitest';
import { APP_TIME_ZONE, APP_UTC_OFFSET_MS, appDateKey, startOfAppDay } from './time-zone.js';

describe('time-zone', () => {
  it('độ lệch cố định khớp dữ liệu múi giờ của Intl (Việt Nam không có giờ mùa hè)', () => {
    for (const iso of ['2026-01-15T12:00:00Z', '2026-07-15T12:00:00Z']) {
      const hour = new Intl.DateTimeFormat('en-GB', { timeZone: APP_TIME_ZONE, hour: '2-digit', hourCycle: 'h23' })
        .format(new Date(iso));
      expect(Number(hour)).toBe(12 + APP_UTC_OFFSET_MS / 3_600_000);
    }
  });

  it('startOfAppDay: 00:00 giờ Việt Nam = 17:00 UTC hôm trước', () => {
    expect(startOfAppDay('2026-12-05')?.toISOString()).toBe('2026-12-04T17:00:00.000Z');
    expect(startOfAppDay('2026-01-01')?.toISOString()).toBe('2025-12-31T17:00:00.000Z');
  });

  it('startOfAppDay: chuỗi không phải YYYY-MM-DD → null', () => {
    expect(startOfAppDay('2026-12-05T10:00:00Z')).toBeNull();
    expect(startOfAppDay('05/12/2026')).toBeNull();
    expect(startOfAppDay('')).toBeNull();
  });

  it('appDateKey: ngày theo giờ Việt Nam, không theo UTC', () => {
    expect(appDateKey(new Date('2026-12-04T16:59:59Z'))).toBe('2026-12-04');
    expect(appDateKey(new Date('2026-12-04T17:00:00Z'))).toBe('2026-12-05');
  });
});
