import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { LoggerService } from '@nestjs/common';
import { pino, type Level, type Logger as PinoLogger, type LoggerOptions } from 'pino';
import { pinoHttp, type HttpLogger } from 'pino-http';
import { currentRequestContext } from '../audit/request-context.js';
import { OPS_PATHS, requestPath, routeTemplate } from './http-observability.js';

/**
 * Nhật ký có cấu trúc (NC-A6): JSON một dòng ở production (đưa thẳng vào Loki / CloudWatch / ELK),
 * dạng dễ đọc (pino-pretty) khi phát triển. Mọi `new Logger(...)` của Nest tự đi qua đây sau `app.useLogger`.
 */

/** Trường không bao giờ được ghi ra nhật ký (header đăng nhập, mật khẩu, token) */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.confirmPassword',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.otp',
];

const LEVELS: ReadonlySet<string> = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);

/** Log khởi tạo rườm rà của Nest (mỗi module / route một dòng) → hạ xuống debug */
const NOISY_CONTEXTS = new Set(['InstanceLoader', 'RoutesResolver', 'RouterExplorer', 'WebSocketsController']);

export interface LoggerSettings {
  nodeEnv?: string;
  /** LOG_LEVEL: fatal | error | warn | info | debug | trace | silent (mặc định info) */
  level?: string;
  /** LOG_FORMAT: json | pretty (mặc định pretty khi phát triển nếu có pino-pretty, json ở production) */
  format?: string;
}

function hasPinoPretty(): boolean {
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export function resolveLoggerOptions(settings: LoggerSettings): LoggerOptions {
  const level = settings.level && LEVELS.has(settings.level) ? settings.level : 'info';
  const wantsPretty = settings.format ? settings.format === 'pretty' : settings.nodeEnv !== 'production';
  const pretty = wantsPretty && hasPinoPretty();
  const base: LoggerOptions = {
    level,
    redact: { paths: REDACT_PATHS, censor: '[ẩn]' },
    base: { service: 'eduhub-backend' },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  if (pretty) {
    return {
      ...base,
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname,service', singleLine: true },
      },
    };
  }
  // JSON: ghi nhãn mức dạng chữ ("level":"error") thay cho số — dễ lọc ở hệ thống thu log
  return { ...base, formatters: { level: (label) => ({ level: label }) } };
}

export function createRootLogger(settings: LoggerSettings): PinoLogger {
  return pino(resolveLoggerOptions(settings));
}

/** Nest truyền ngữ cảnh (tên lớp) ở tham số cuối; `error` có thể kèm stack ở tham số đầu */
function splitParams(params: unknown[], isError: boolean): { context?: string; stack?: string; extra: unknown[] } {
  const rest = [...params];
  let context: string | undefined;
  if (rest.length && typeof rest[rest.length - 1] === 'string' && !(isError && rest.length === 1 && looksLikeStack(rest[0]))) {
    context = rest.pop() as string;
  }
  let stack: string | undefined;
  if (isError && rest.length && (rest[0] === undefined || typeof rest[0] === 'string')) {
    stack = (rest.shift() as string | undefined) || undefined;
  }
  return { context, stack, extra: rest.filter((v) => v !== undefined) };
}

function looksLikeStack(value: unknown): boolean {
  return typeof value === 'string' && /\n\s+at\s/.test(value);
}

/** LoggerService của Nest chuyển sang pino; tự gắn mã yêu cầu đang xử lý (nếu có) vào mỗi dòng */
export class PinoLoggerService implements LoggerService {
  constructor(readonly pino: PinoLogger) {}

  log(message: unknown, ...params: unknown[]) {
    this.write('info', message, params);
  }
  error(message: unknown, ...params: unknown[]) {
    this.write('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]) {
    this.write('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]) {
    this.write('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]) {
    this.write('trace', message, params);
  }
  fatal(message: unknown, ...params: unknown[]) {
    this.write('fatal', message, params);
  }

  private write(level: Level, message: unknown, params: unknown[]) {
    const { context, stack, extra } = splitParams(params, level === 'error' || level === 'fatal');
    const effective: Level = level === 'info' && context && NOISY_CONTEXTS.has(context) ? 'debug' : level;
    if (!this.pino.isLevelEnabled(effective)) return;

    const fields: Record<string, unknown> = {};
    if (context) fields.context = context;
    const requestId = currentRequestContext()?.requestId;
    if (requestId) fields.requestId = requestId;
    if (extra.length) fields.extra = extra;

    if (message instanceof Error) {
      this.pino[effective]({ ...fields, err: message }, message.message);
      return;
    }
    if (stack) fields.stack = stack;
    if (message !== null && typeof message === 'object') {
      this.pino[effective]({ ...fields, data: message });
      return;
    }
    this.pino[effective](fields, String(message));
  }
}

type LoggedRequest = IncomingMessage & {
  id?: unknown;
  method?: string;
  originalUrl?: string;
  url?: string;
  baseUrl?: string;
  route?: unknown;
  user?: { id?: unknown };
};

/**
 * Middleware ghi một dòng cho mỗi yêu cầu khi phản hồi xong: mã yêu cầu, người dùng, phương thức, đường dẫn
 * (không kèm query — có thể chứa token), route mẫu, mã trạng thái, thời gian xử lý. Không ghi header / body.
 * Đặt SAU `requestContextMiddleware` để dùng chung mã yêu cầu.
 */
export function createHttpLogger(root: PinoLogger): HttpLogger {
  return pinoHttp({
    logger: root,
    genReqId: (req, res) =>
      currentRequestContext()?.requestId ?? (res.getHeader('x-request-id') as string | undefined) ?? randomUUID(),
    autoLogging: { ignore: (req) => OPS_PATHS.has(requestPath(req as LoggedRequest)) },
    quietReqLogger: true,
    customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
    customSuccessMessage: (req, res) => `${req.method} ${requestPath(req as LoggedRequest)} ${res.statusCode}`,
    customErrorMessage: (req, res) => `${req.method} ${requestPath(req as LoggedRequest)} ${res.statusCode}`,
    customProps: (req) => {
      const r = req as LoggedRequest;
      const userId = r.user?.id;
      return {
        route: routeTemplate(r as never),
        ...(userId !== undefined && userId !== null ? { userId: String(userId) } : {}),
      };
    },
    serializers: {
      req: (req: { id?: unknown; method?: string; url?: string }) => ({
        id: req.id,
        method: req.method,
        path: String(req.url ?? '').split('?')[0],
      }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
    },
  }) as HttpLogger;
}

