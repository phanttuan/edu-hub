import { BadRequestException } from '@nestjs/common';

/**
 * Chuyển tham số đường dẫn (`:courseId`, `:lessonId`...) sang bigint.
 * Giá trị không phải số nguyên dương → 400 thay vì để `BigInt('abc')` ném 500.
 */
export function parseBigIntParam(value: string, name: string): bigint {
  if (!value || !/^[1-9]\d*$/.test(value.trim())) {
    throw new BadRequestException(`${name} không hợp lệ`);
  }
  return BigInt(value.trim());
}
