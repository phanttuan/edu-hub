import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { pino } from 'pino';
import { PassThrough } from 'node:stream';
import { createRootLogger, PinoLoggerService, prettyStreamOptions, REDACT_PATHS, resolveLoggerOptions } from './logger.js';

function capture(level = 'debug') {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(JSON.parse(String(chunk)));
      cb();
    },
  });
  const root = pino({ level, redact: { paths: REDACT_PATHS, censor: '[ẩn]' } }, stream);
  return { lines, service: new PinoLoggerService(root) };
}

describe('PinoLoggerService (NC-A6)', () => {
  it('maps the Nest context (last param) to a field and keeps the message', () => {
    const { lines, service } = capture();
    service.log('Kết nối thành công', 'PrismaService');
    expect(lines[0]).toMatchObject({ level: 30, msg: 'Kết nối thành công', context: 'PrismaService' });
  });

  it('separates the stack from the context on error()', () => {
    const { lines, service } = capture();
    service.error('Hỏng', 'Error: Hỏng\n    at x (file.ts:1:1)', 'JobQueue');
    expect(lines[0]).toMatchObject({ level: 50, msg: 'Hỏng', context: 'JobQueue' });
    expect(String(lines[0].stack)).toContain('at x');
    // Logger có context nhưng không truyền stack → Nest gửi [undefined, context]
    service.error('Không có stack', undefined, 'Ctx');
    expect(lines[1]).toMatchObject({ msg: 'Không có stack', context: 'Ctx' });
    expect(lines[1]).not.toHaveProperty('stack');
  });

  it('demotes noisy bootstrap contexts to debug', () => {
    const { lines, service } = capture('info');
    service.log('AppModule dependencies initialized', 'InstanceLoader');
    service.log('Mapped {/api, GET} route', 'RouterExplorer');
    expect(lines).toHaveLength(0);
  });

  it('serialises Error objects and redacts passwords / tokens in structured data', () => {
    const { lines, service } = capture();
    service.warn(new Error('boom'), 'Ctx');
    expect(lines[0]).toMatchObject({ msg: 'boom', context: 'Ctx' });
    expect((lines[0].err as { message: string }).message).toBe('boom');
    service.log({ email: 'a@b.c', password: 'Secret123' }, 'Ctx');
    expect(JSON.stringify(lines[1])).not.toContain('Secret123');
  });
});

describe('resolveLoggerOptions', () => {
  it('uses JSON with textual level labels in production and validates LOG_LEVEL', () => {
    const options = resolveLoggerOptions({ nodeEnv: 'production', level: 'nonsense' });
    expect(options.level).toBe('info');
    expect(options.transport).toBeUndefined();
    expect(options.formatters?.level?.('warn', 40)).toEqual({ level: 'warn' });
  });

  it('honours LOG_FORMAT=json even in development', () => {
    expect(resolveLoggerOptions({ nodeEnv: 'development', format: 'json', level: 'debug' })).toMatchObject({
      level: 'debug',
    });
    expect(resolveLoggerOptions({ nodeEnv: 'development', format: 'json' }).transport).toBeUndefined();
  });

  it('writes pretty logs through process.stdout in the main thread (no worker transport)', () => {
    expect(resolveLoggerOptions({ nodeEnv: 'development' }).transport).toBeUndefined();
    const fakeTty = Object.assign(new PassThrough(), { isTTY: true });
    expect(prettyStreamOptions(fakeTty)).toMatchObject({ destination: fakeTty, colorize: true, sync: true });
    expect(prettyStreamOptions(new PassThrough())).toMatchObject({ colorize: false });
  });

  it('keeps Vietnamese text intact in pretty output', () => {
    let text = '';
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => {
      text += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    }) as typeof process.stdout.write);
    try {
      createRootLogger({ nodeEnv: 'development' }).info('Đã kết nối cơ sở dữ liệu');
    } finally {
      spy.mockRestore();
    }
    expect(text).toContain('Đã kết nối cơ sở dữ liệu');
  });
});
