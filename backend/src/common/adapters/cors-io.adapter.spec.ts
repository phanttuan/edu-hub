import { describe, it, expect } from 'vitest';
import { isAllowedSocketOrigin } from './cors-io.adapter.js';

describe('isAllowedSocketOrigin (chống Cross-Site WebSocket Hijacking)', () => {
  const allowed = ['http://localhost:3000', 'https://classroomhub.edu.vn'];

  it('chỉ nhận origin trong CORS_ORIGINS', () => {
    expect(isAllowedSocketOrigin('http://localhost:3000', allowed)).toBe(true);
    expect(isAllowedSocketOrigin('https://classroomhub.edu.vn', allowed)).toBe(true);
    expect(isAllowedSocketOrigin('https://evil.example', allowed)).toBe(false);
    expect(isAllowedSocketOrigin('http://localhost:3000.evil.example', allowed)).toBe(false);
  });

  it('không có Origin (client không phải trình duyệt, không mượn được cookie) → cho qua', () => {
    expect(isAllowedSocketOrigin(undefined, allowed)).toBe(true);
  });
});
