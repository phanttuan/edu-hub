import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { lastValueFrom, of } from 'rxjs';
import { HttpCode, HttpStatus } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { serializeBigInt, TransformInterceptor } from './transform.interceptor.js';

class Handlers {
  plain() {}
  @HttpCode(HttpStatus.OK)
  explicitOk() {}
}

const run = async (method: string, handler: () => void, body: unknown) => {
  const ctx = {
    switchToHttp: () => ({ getRequest: () => ({ method }), getResponse: () => ({ statusCode: 200 }) }),
    getHandler: () => handler,
  } as any;
  return lastValueFrom(new TransformInterceptor().intercept(ctx, { handle: () => of(body) }));
};

describe('TransformInterceptor', () => {
  it('POST mặc định báo statusCode 201 (khớp mã HTTP thật Nest trả về)', async () => {
    const res = await run('POST', Handlers.prototype.plain, { message: 'ok', data: 1 });
    expect(res.statusCode).toBe(201);
  });

  it('tôn trọng @HttpCode và GET là 200', async () => {
    expect((await run('POST', Handlers.prototype.explicitOk, {})).statusCode).toBe(200);
    expect((await run('GET', Handlers.prototype.plain, {})).statusCode).toBe(200);
  });

  it('BigInt → chuỗi, Prisma Decimal → chuỗi số (không lộ trường nội bộ)', () => {
    expect(serializeBigInt({ id: 5n, score: new Prisma.Decimal('10.50'), at: new Date(0) })).toEqual({
      id: '5',
      score: '10.5',
      at: new Date(0),
    });
  });
});
