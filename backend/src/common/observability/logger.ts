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
const NOISY_CONTEXTS = new Set([
  'InstanceLoader',
  'RoutesResolver',
  'RouterExplorer',
  'WebSocketsController',
  // "Starting Nest application…" / "Nest application successfully started": đã có dòng "Sẵn sàng" của ứng dụng
  'NestFactory',
  'NestApplication',
]);

export interface LoggerSettings {
  nodeEnv?: string;
  /** LOG_LEVEL: fatal | error | warn | info | debug | trace | silent (mặc định info) */
  level?: string;
  /** LOG_FORMAT: json | pretty (mặc định pretty khi phát triển nếu có pino-pretty, json ở production) */
  format?: string;
}

type PrettyFactory = (options: Record<string, unknown>) => NodeJS.WritableStream;

/** pino-pretty là devDependency: không có (image production) thì dùng JSON */
function loadPinoPretty(): PrettyFactory | null {
  try {
    const mod = createRequire(import.meta.url)('pino-pretty') as PrettyFactory & { default?: PrettyFactory };
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

/** Định dạng dễ đọc khi phát triển (mặc định ngoài production), hoặc theo LOG_FORMAT */
export function usesPrettyLogs(settings: LoggerSettings): boolean {
  const wantsPretty = settings.format ? settings.format === 'pretty' : settings.nodeEnv !== 'production';
  return wantsPretty && loadPinoPretty() !== null;
}

/**
 * Tùy chọn pino-pretty. Ghi qua `process.stdout` NGAY TRONG tiến trình chính, không dùng `transport` (luồng phụ):
 * transport ghi thẳng byte UTF-8 vào fd 1 nên console Windows (code page 437/1252) hiển thị sai tiếng Việt;
 * `process.stdout` của Node dùng API Unicode của console nên chữ có dấu luôn đúng.
 */
export function prettyStreamOptions(stdout: NodeJS.WritableStream & { isTTY?: boolean } = process.stdout) {
  return {
    colorize: Boolean(stdout.isTTY),
    translateTime: 'SYS:HH:MM:ss.l',
    // Gọn khi phát triển: tên module đưa lên đầu dòng; chi tiết yêu cầu HTTP (đã nằm trong câu "GET /x 200") được ẩn.
    // Production vẫn ghi JSON đầy đủ các trường này.
    ignore: 'pid,hostname,service,context,req,res,reqId,route,userId,responseTime',
    messageFormat: (log: Record<string, unknown>, messageKey: string) => {
      const context = typeof log.context === 'string' ? `[${log.context}] ` : '';
      const ms = typeof log.responseTime === 'number' ? ` · ${Math.round(log.responseTime)}ms` : '';
      return `${context}${String(log[messageKey] ?? '')}${ms}`;
    },
    singleLine: true,
    destination: stdout,
    sync: true,
  };
}

export function resolveLoggerOptions(settings: LoggerSettings): LoggerOptions {
  const level = settings.level && LEVELS.has(settings.level) ? settings.level : 'info';
  const pretty = usesPrettyLogs(settings);
  const base: LoggerOptions = {
    level,
    redact: { paths: REDACT_PATHS, censor: '[ẩn]' },
    base: { service: 'eduhub-backend' },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
  if (pretty) return base;
  // JSON: ghi nhãn mức dạng chữ ("level":"error") thay cho số — dễ lọc ở hệ thống thu log
  return { ...base, formatters: { level: (label) => ({ level: label }) } };
}

export function createRootLogger(settings: LoggerSettings): PinoLogger {
  const options = resolveLoggerOptions(settings);
  const pretty = usesPrettyLogs(settings) ? loadPinoPretty() : null;
  return pretty ? pino(options, pretty(prettyStreamOptions())) : pino(options);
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

