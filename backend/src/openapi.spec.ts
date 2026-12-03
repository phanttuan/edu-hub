import { describe, expect, it } from 'vitest';
import { Controller, Delete, Get, Post } from '@nestjs/common';
import { Public } from './common/decorators/public.decorator.js';
import { Roles } from './common/decorators/roles.decorator.js';
import { AdminWritable } from './common/decorators/admin-writable.decorator.js';
import { UserRole } from './generated/prisma/enums.js';
import { isOpenApiUiEnabled, routesOfController } from './openapi.js';

@Roles(UserRole.TEACHER)
@Controller('courses/:courseId/things')
class ThingsController {
  @Get()
  list() {}

  @Public()
  @Get('public')
  open() {}

  @Roles(UserRole.STUDENT, UserRole.TEACHER)
  @Post(':id')
  create() {}

  @AdminWritable()
  @Delete(['/:id', 'alias/:id'])
  remove() {}

  helper() {}
}

describe('routesOfController', () => {
  const routes = routesOfController(ThingsController);
  const find = (handler: string) => routes.filter((r) => r.handler === handler);

  it('liệt kê đúng route, bỏ qua phương thức không phải handler', () => {
    expect(routes.map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /courses/:courseId/things',
      'GET /courses/:courseId/things/public',
      'POST /courses/:courseId/things/:id',
      'DELETE /courses/:courseId/things/:id',
      'DELETE /courses/:courseId/things/alias/:id',
    ]);
    expect(find('helper')).toEqual([]);
  });

  it('metadata ở route ghi đè metadata ở controller', () => {
    expect(find('list')[0]).toMatchObject({ roles: [UserRole.TEACHER], isPublic: false, adminWritable: false });
    expect(find('open')[0].isPublic).toBe(true);
    expect(find('create')[0].roles).toEqual([UserRole.STUDENT, UserRole.TEACHER]);
    expect(find('remove').every((r) => r.adminWritable)).toBe(true);
  });
});

describe('isOpenApiUiEnabled', () => {
  it('bật ngoài production, tắt ở production', () => {
    expect(isOpenApiUiEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(isOpenApiUiEnabled({})).toBe(true);
    expect(isOpenApiUiEnabled({ NODE_ENV: 'production' })).toBe(false);
  });

  it('SWAGGER_ENABLED ghi đè mặc định', () => {
    expect(isOpenApiUiEnabled({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' })).toBe(true);
    expect(isOpenApiUiEnabled({ NODE_ENV: 'development', SWAGGER_ENABLED: 'false' })).toBe(false);
    expect(isOpenApiUiEnabled({ NODE_ENV: 'production', SWAGGER_ENABLED: ' 1 ' })).toBe(true);
  });
});
