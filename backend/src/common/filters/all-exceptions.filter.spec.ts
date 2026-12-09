import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function run(exception: unknown) {
  const res = { status: vi.fn(), json: vi.fn(), setHeader: vi.fn() };
  res.status.mockReturnValue(res);
  const host = {
    switchToHttp: () => ({ getResponse: () => res, getRequest: () => ({ method: 'POST', url: '/api/x?token=1' }) }),
  } as unknown as ArgumentsHost;
  new AllExceptionsFilter().catch(exception, host);
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0], setHeader: res.setHeader };
}

const prismaError = (code: string) => new Prisma.PrismaClientKnownRequestError('internal details', { code, clientVersion: 'test' });

describe('AllExceptionsFilter – Prisma errors (CS-66)', () => {
  it('maps a write conflict / serialization failure (P2034) to 409 retry message', () => {
    const r = run(prismaError('P2034'));
    expect(r.status).toBe(409);
    expect(r.body.message).toBe('Dữ liệu vừa thay đổi, vui lòng thử lại.');
  });

  it('maps a transaction timeout (P2028) to 503 with Retry-After', () => {
    const r = run(prismaError('P2028'));
    expect(r.status).toBe(503);
    expect(r.body.message).toContain('thử lại');
    expect(r.setHeader).toHaveBeenCalledWith('Retry-After', '5');
  });

  it('maps a restricted foreign key (P2003) to 409 without leaking details', () => {
    const r = run(prismaError('P2003'));
    expect(r.status).toBe(409);
    expect(r.body.message).toContain('còn dữ liệu liên quan');
    expect(JSON.stringify(r.body)).not.toContain('internal details');
    expect(r.body.path).toBe('/api/x');
  });
});
