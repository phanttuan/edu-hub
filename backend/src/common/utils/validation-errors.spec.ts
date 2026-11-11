import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { flattenValidationErrors } from './validation-errors.js';
import { ReorderItemsDto } from '../../modules/learning-content/dto/reorder-items.dto.js';
import { ReorderDto } from '../../modules/learning-content/dto/reorder.dto.js';

describe('flattenValidationErrors', () => {
  it('trả lỗi của DTO lồng nhau theo đường dẫn', async () => {
    const dto = plainToInstance(ReorderItemsDto, { items: [{ type: 'LESSON', id: '1' }, { type: 'X', id: 'abc' }] });
    const errors = flattenValidationErrors(await validate(dto));
    expect(errors['items.1.type']).toBeDefined();
    expect(errors['items.1.id']).toBe('Mã mục không hợp lệ');
    expect(errors['items.0.id']).toBeUndefined();
  });

  it('ReorderDto chặn id không phải số nguyên dương, chấp nhận số lẫn chuỗi', async () => {
    const bad = flattenValidationErrors(await validate(plainToInstance(ReorderDto, { itemIds: ['1', 'abc'] })));
    expect(bad.itemIds).toBe('Mã trong danh sách không hợp lệ');

    const ok = plainToInstance(ReorderDto, { itemIds: [3, '2'] });
    expect(await validate(ok)).toHaveLength(0);
    expect(ok.itemIds).toEqual(['3', '2']);
  });
});
