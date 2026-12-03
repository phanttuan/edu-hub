import { RequestMethod, type INestApplication, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { IS_PUBLIC_KEY } from './common/decorators/public.decorator.js';
import { ROLES_KEY } from './common/decorators/roles.decorator.js';
import { ADMIN_WRITABLE_KEY } from './common/decorators/admin-writable.decorator.js';

/**
 * NC-A7: đặc tả OpenAPI cho toàn bộ API.
 * Schema của DTO (body / query) do plugin CLI `@nestjs/swagger` sinh lúc `nest build` (xem nest-cli.json),
 * nên không phải gắn @ApiProperty thủ công. Response phần lớn không có lớp DTO → đặc tả chủ yếu mô tả request.
 */

/** Đường dẫn giao diện tài liệu, nằm sau API_PREFIX (vd. /api/v1/docs, JSON ở /api/v1/docs-json) */
export const OPENAPI_DOCS_PATH = 'docs';

/** Tên cookie chứa access token (đặt ở AuthService.setAuthCookies) */
const AUTH_COOKIE = 'auth_token';

const HTTP_METHODS: Partial<Record<RequestMethod, string>> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.DELETE]: 'DELETE',
  [RequestMethod.OPTIONS]: 'OPTIONS',
  [RequestMethod.HEAD]: 'HEAD',
  [RequestMethod.ALL]: 'ALL',
};

/** Một route HTTP đã đăng ký cùng metadata phân quyền (dùng cho đặc tả và kiểm thử ma trận quyền) */
export interface HttpRouteInfo {
  method: string;
  /** Đường dẫn không gồm tiền tố toàn cục, dạng Express (`/courses/:id`) */
  path: string;
  controller: string;
  handler: string;
  isPublic: boolean;
  /** Vai trò được phép theo @Roles (rỗng = mọi người dùng đã đăng nhập) */
  roles: string[];
  adminWritable: boolean;
}

const asArray = (value: unknown): string[] =>
  value === undefined ? [''] : Array.isArray(value) ? (value as string[]) : [String(value)];

function joinPath(...parts: string[]): string {
  const joined = parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
  return `/${joined}`;
}

/** Metadata đọc theo đúng thứ tự Reflector.getAllAndOverride: route trước, controller sau */
function readOverride<T>(key: string, handler: Function, controller: Function): T | undefined {
  const own = Reflect.getMetadata(key, handler) as T | undefined;
  return own !== undefined ? own : (Reflect.getMetadata(key, controller) as T | undefined);
}

/** Các route HTTP khai báo trong một controller, theo thứ tự khai báo */
export function routesOfController(controller: Type): HttpRouteInfo[] {
  const routes: HttpRouteInfo[] = [];
  const prefixes = asArray(Reflect.getMetadata(PATH_METADATA, controller));
  const proto = controller.prototype as Record<string, unknown>;
  for (const name of Object.getOwnPropertyNames(proto)) {
    if (name === 'constructor') continue;
    const handler = Object.getOwnPropertyDescriptor(proto, name)?.value as Function | undefined;
    if (typeof handler !== 'function') continue;
    const requestMethod = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
    const methodPath = Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined;
    if (requestMethod === undefined || methodPath === undefined) continue;
    const isPublic = readOverride<boolean>(IS_PUBLIC_KEY, handler, controller) === true;
    const roles = readOverride<string[]>(ROLES_KEY, handler, controller) ?? [];
    const adminWritable = readOverride<boolean>(ADMIN_WRITABLE_KEY, handler, controller) === true;
    for (const prefix of prefixes) {
      for (const sub of asArray(methodPath)) {
        routes.push({
          method: HTTP_METHODS[requestMethod] ?? 'GET',
          path: joinPath(prefix, sub),
          controller: controller.name,
          handler: name,
          isPublic,
          roles: [...roles],
          adminWritable,
        });
      }
    }
  }
  return routes;
}

/**
 * Liệt kê mọi route HTTP từ metadata controller (không cần ứng dụng đã khởi tạo provider — chạy được ở chế độ preview).
 * Thứ tự ổn định: theo module rồi theo khai báo trong controller.
 */
export function collectHttpRoutes(app: INestApplication): HttpRouteInfo[] {
  const controllers = new Set<Type>();
  for (const moduleRef of app.get(ModulesContainer).values()) {
    for (const wrapper of moduleRef.controllers.values()) {
      if (wrapper.metatype) controllers.add(wrapper.metatype as Type);
    }
  }
  return [...controllers].flatMap(routesOfController);
}

/**
 * Dựng tài liệu OpenAPI. Gọi SAU `app.setGlobalPrefix(...)` để đường dẫn có đủ tiền tố.
 * Route @Public được bỏ yêu cầu xác thực; route @Roles ghi vai trò vào mô tả và phần mở rộng `x-roles`.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('EduHub API')
    .setDescription(
      [
        'API của hệ thống quản lý học tập EduHub: khóa học, chủ đề, học liệu, bài tập, đề kiểm tra, sổ điểm, lịch, thông báo và các tính năng AI hỗ trợ giáo viên.',
        '',
        '- Xác thực: header `Authorization: Bearer <access token>` hoặc cookie HttpOnly `auth_token` (trình duyệt tự gửi sau khi đăng nhập).',
        '- Mọi phản hồi thành công được bọc dạng `{ success, data, ... }`; lỗi có dạng `{ success: false, message, errors }`.',
        '- Danh sách lớn trả `{ items, meta: { total, page, limit, totalPages } }`.',
        '- Lược đồ chủ yếu mô tả dữ liệu gửi lên (DTO); phần lớn phản hồi chưa có lớp DTO nên chưa được mô tả chi tiết.',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .addCookieAuth(AUTH_COOKIE, { type: 'apiKey', in: 'cookie', name: AUTH_COOKIE }, 'cookie')
    // Mặc định mọi route yêu cầu đăng nhập (JwtAuthGuard toàn cục — CS-49); route công khai được ghi đè bên dưới
    .addSecurityRequirements('bearer')
    .addSecurityRequirements('cookie')
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controllerKey, methodKey) => `${controllerKey}_${methodKey}`,
  });

  const routesByOperation = new Map<string, HttpRouteInfo>(
    collectHttpRoutes(app).map((r) => [`${r.controller}_${r.handler}`, r] as const),
  );
  for (const pathItem of Object.values(document.paths)) {
    for (const op of Object.values(pathItem)) {
      if (!op || typeof op !== 'object' || !('operationId' in op)) continue;
      const route = routesByOperation.get(String(op.operationId));
      if (!route) continue;
      if (route.isPublic) op.security = [];
      if (route.roles.length > 0) {
        (op as Record<string, unknown>)['x-roles'] = route.roles;
        const note = `Vai trò được phép: ${route.roles.join(', ')}.`;
        op.description = op.description ? `${op.description}\n\n${note}` : note;
      }
    }
  }
  return document;
}

/** Giao diện tài liệu chỉ bật ngoài production, hoặc khi đặt SWAGGER_ENABLED=true */
export function isOpenApiUiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.SWAGGER_ENABLED?.trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;
  return env.NODE_ENV !== 'production';
}

/**
 * Gắn giao diện Swagger tại `/<API_PREFIX>/docs` (JSON: `/<API_PREFIX>/docs-json`).
 * Gọi trong main.ts SAU `app.setGlobalPrefix(...)`. Tắt ở production trừ khi SWAGGER_ENABLED=true.
 */
export function setupOpenApi(app: INestApplication): void {
  if (!isOpenApiUiEnabled()) return;
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup(OPENAPI_DOCS_PATH, app, document, {
    useGlobalPrefix: true,
    customSiteTitle: 'EduHub API',
    swaggerOptions: { persistAuthorization: true, withCredentials: true },
  });
}
