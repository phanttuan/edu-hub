import { describe, expect, it } from 'vitest';
import { isIssuedBefore } from './token-revocation.service.js';

describe('isIssuedBefore (thu hồi "đăng xuất mọi thiết bị")', () => {
  const cutoffMs = 1_800_000_000_500; // giữa giây 1_800_000_000

  it('token đăng nhập lại ngay sau mốc, cùng giây, KHÔNG bị thu hồi nhờ iatMs', () => {
    expect(isIssuedBefore({ iat: 1_800_000_000, iatMs: 1_800_000_000_700 }, cutoffMs)).toBe(false);
  });

  it('token phát hành trước mốc bị thu hồi', () => {
    expect(isIssuedBefore({ iat: 1_800_000_000, iatMs: 1_800_000_000_100 }, cutoffMs)).toBe(true);
    expect(isIssuedBefore({ iat: 1_799_999_000 }, cutoffMs)).toBe(true);
  });

  it('mốc cũ lưu bằng giây vẫn hiểu đúng', () => {
    expect(isIssuedBefore({ iatMs: 1_799_999_999_000 }, 1_800_000_000)).toBe(true);
    expect(isIssuedBefore({ iatMs: 1_800_000_001_000 }, 1_800_000_000)).toBe(false);
  });

  it('payload không có thời điểm phát hành → không coi là bị thu hồi theo mốc', () => {
    expect(isIssuedBefore({}, cutoffMs)).toBe(false);
  });
});
