import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  AdminAuditLogsQueryDto,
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
            plainToInstance<AdminUserStatusDto | AdminCourseStatusDto, unknown>(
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

describe('Admin audit query validation', () => {
  it('accepts future action types, numeric actor ID and ISO date filters', () => {
    const dto = plainToInstance(AdminAuditLogsQueryDto, {
      action: ' NEW_ACTION ',
      entityType: 'Course',
      actorId: '9007199254740993',
      from: '2026-11-01T00:00:00Z',
      to: '2026-11-09T23:59:59Z',
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto).toMatchObject({ action: 'NEW_ACTION', page: 1, limit: 20 });
  });
  it.each([
    { actorId: 'abc' },
    { actorId: '-1' },
    { actorId: '1.5' },
    { actorId: '1e3' },
    { actorId: '1'.repeat(20) },
    { actorId: 123 },
    { from: 'bad-date' },
    { to: '2026-02-30' },
    { limit: 51 },
    { page: 0 },
    { action: 'a'.repeat(101) },
    { entityType: 'a'.repeat(101) },
  ])('rejects invalid audit query %j', (input) => {
    expect(
      validateSync(
        plainToInstance(AdminAuditLogsQueryDto, input, {
          enableImplicitConversion: true,
        }),
      ).length,
    ).toBeGreaterThan(0);
  });
});
