import * as Sentry from '@sentry/node';

/**
 * Theo dõi lỗi bằng Sentry (NC-A6) — TÙY CHỌN: chỉ bật khi có SENTRY_DSN. Chỉ gửi lỗi máy chủ (5xx) kèm mã yêu cầu
 * và id người dùng; không gửi dữ liệu cá nhân (dataCollection tắt hết — tương đương sendDefaultPii=false của bản cũ — và
 * bỏ header / cookie / body / query trước khi gửi).
 */
export interface SentrySettings {
  dsn?: string;
  environment?: string;
  /** 0..1, mặc định 0 (tắt tracing — chỉ thu lỗi) */
  tracesSampleRate?: number;
  release?: string;
}

let enabled = false;

export function isSentryEnabled(): boolean {
  return enabled;
}

/** Bỏ mọi thông tin có thể nhận diện người dùng khỏi sự kiện, chỉ giữ id */
export function scrubEvent<T extends Sentry.ErrorEvent>(event: T): T {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = event.request.url.split('?')[0];
  }
  if (event.user) event.user = event.user.id !== undefined ? { id: event.user.id } : {};
  return event;
}

export function initSentry(settings: SentrySettings): boolean {
  const dsn = settings.dsn?.trim();
  if (!dsn || enabled) return enabled;
  const rate = settings.tracesSampleRate;
  Sentry.init({
    dsn,
    environment: settings.environment || process.env.NODE_ENV || 'development',
    release: settings.release,
    // Sentry v11 thay sendDefaultPii bằng dataCollection: tắt mọi nhóm dữ liệu có thể chứa thông tin cá nhân
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
      graphQL: { document: false, variables: false },
    },
    tracesSampleRate: typeof rate === 'number' && rate >= 0 && rate <= 1 ? rate : 0,
    beforeSend: (event) => scrubEvent(event),
  });
  enabled = true;
  return true;
}

export interface ServerErrorContext {
  requestId?: string | null;
  userId?: string | number | bigint | null;
  method?: string;
  route?: string;
  statusCode?: number;
}

/** Gửi một lỗi 5xx lên Sentry; không bao giờ ném lỗi (theo dõi lỗi không được làm hỏng phản hồi) */
export function captureServerError(exception: unknown, context: ServerErrorContext): void {
  if (!enabled) return;
  try {
    Sentry.withScope((scope) => {
      if (context.requestId) scope.setTag('request_id', context.requestId);
      if (context.method) scope.setTag('http.method', context.method);
      if (context.route) scope.setTag('http.route', context.route);
      if (context.statusCode) scope.setTag('http.status_code', String(context.statusCode));
      if (context.userId !== undefined && context.userId !== null) scope.setUser({ id: String(context.userId) });
      Sentry.captureException(exception instanceof Error ? exception : new Error(safeMessage(exception)));
    });
  } catch {
    // bỏ qua
  }
}

function safeMessage(value: unknown): string {
  try {
    return typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Đẩy các sự kiện còn trong bộ đệm trước khi tiến trình tắt */
export async function flushSentry(timeoutMs = 2_000): Promise<void> {
  if (!enabled) return;
  await Sentry.flush(timeoutMs).catch(() => undefined);
}
