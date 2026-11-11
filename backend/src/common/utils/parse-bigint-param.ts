import { BadRequestException } from '@nestjs/common';

/**
 * Chuyển tham số đường dẫn (`:courseId`, `:lessonId`...) sang bigint.
 * Giá trị không phải số nguyên dương → 400 thay vì để `BigInt('abc')` ném 500.
 * Tối đa 18 chữ số: dài hơn có thể vượt int8 của Postgres (9223372036854775807) → truy vấn lỗi 500.
 */
export const BIGINT_ID_PATTERN = /^[1-9]\d{0,17}$/;

export function parseBigIntParam(value: string, name: string): bigint {
  if (!value || !BIGINT_ID_PATTERN.test(value.trim())) {
    throw new BadRequestException(`${name} không hợp lệ`);
  }
  return BigInt(value.trim());
}
