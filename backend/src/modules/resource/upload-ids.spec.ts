import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { parseUploadIds } from './upload-ids.js';

describe('parseUploadIds (NC-A8)', () => {
  it('không gửi → mảng rỗng; bỏ khoảng trắng và phần tử trùng', () => {
    expect(parseUploadIds(undefined)).toEqual([]);
    expect(parseUploadIds(null)).toEqual([]);
    expect(parseUploadIds([' a ', 'a', 'b'])).toEqual(['a', 'b']);
  });

  it('từ chối dữ liệu sai dạng hoặc quá 20 tệp', () => {
    for (const bad of ['a', [1], [''], ['x'.repeat(101)], Array.from({ length: 21 }, (_, i) => `u${i}`)]) {
      expect(() => parseUploadIds(bad)).toThrow(BadRequestException);
    }
  });
});
