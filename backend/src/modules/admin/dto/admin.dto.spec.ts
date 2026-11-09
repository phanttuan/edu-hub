import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  AdminUsersQueryDto,
  AdminCoursesQueryDto,
  AdminUserStatusDto,
  AdminCourseStatusDto,
} from './admin.dto.js';

describe('Admin DTO validation', () => {
  it('defaults, trims and preserves enums', () => {
    const dto = plainToInstance(AdminUsersQueryDto, {
      search: '  Test  ',
      role: 'ADMIN',
    });
    expect(dto).toMatchObject({ search: 'Test', page: 1, limit: 20 });
    expect(validateSync(dto)).toEqual([]);
  });
  it.each([
    { page: 'NaN' },
    { page: '0' },
    { page: '1.5' },
    { page: '' },
    { limit: '51' },
    { limit: '-1' },
    { limit: '1.5' },
    { status: 'active' },
    { role: 'ROOT' },
    { search: 'a'.repeat(256) },
  ])('rejects invalid user query %j', (input) => {
    expect(
      validateSync(plainToInstance(AdminUsersQueryDto, input)).length,
    ).toBeGreaterThan(0);
  });
  it('validates course status independently', () => {
    expect(
      validateSync(plainToInstance(AdminCoursesQueryDto, { status: 'LOCKED' }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      validateSync(
        plainToInstance(AdminCoursesQueryDto, { status: 'ARCHIVED' }),
      ),
    ).toEqual([]);
  });
  for (const Dto of [AdminUserStatusDto, AdminCourseStatusDto]) {
    it.each([undefined, '', '  ', 123, {}, 'a'.repeat(1001)])(
      `${Dto.name} requires a bounded reason: %j`,
      (reason) => {
        expect(
          validateSync(
            plainToInstance(
              Dto,
              { status: 'ACTIVE', reason },
              { enableImplicitConversion: true },
            ),
          ).some((e) => e.property === 'reason'),
        ).toBe(true);
      },
    );
  }
});
