/**
 * NC-A7: xuất đặc tả OpenAPI ra `backend/openapi.json` (nguồn sinh kiểu cho frontend: `npm run api:types`).
 *
 *   npm run openapi:export
 *
 * - Schema DTO do plugin CLI `@nestjs/swagger` chèn lúc biên dịch, mà tsx không chạy plugin → script được biên dịch
 *   bằng `nest build -p tsconfig.openapi.json` vào `node_modules/.cache/openapi-build` (KHÔNG đụng `dist/` của máy chủ dev)
 *   rồi chạy bằng node. Chạy trực tiếp bằng tsx vẫn được nhưng DTO sẽ thiếu thuộc tính.
 * - Không cần cơ sở dữ liệu / Redis: ứng dụng dựng ở chế độ `preview` (chỉ đọc metadata, không khởi tạo provider).
 * - Biến môi trường bắt buộc mà chưa có thì dùng giá trị giả chỉ để qua bước kiểm tra cấu hình; không in giá trị nào.
 */
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PLACEHOLDER_SECRET = 'openapi_export_placeholder_secret_0000000000';
const PLACEHOLDER_REFRESH_SECRET = 'openapi_export_placeholder_refresh_0000000000';

// Phải đặt TRƯỚC khi nạp AppModule: ConfigModule.forRoot kiểm tra biến môi trường ngay khi module được import
process.env.JWT_SECRET ||= PLACEHOLDER_SECRET;
process.env.JWT_REFRESH_SECRET ||= PLACEHOLDER_REFRESH_SECRET;

/** Sắp xếp khóa object đệ quy để file sinh ra ổn định giữa các máy (CI so sánh bằng git diff) */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

async function main() {
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('../src/app.module.js');
  const { buildOpenApiDocument } = await import('../src/openapi.js');

  const app = await NestFactory.create(AppModule, { preview: true, abortOnError: false, logger: ['error'] });
  // Tiền tố cố định theo mặc định của dự án để đặc tả không phụ thuộc .env của từng máy.
  // Danh sách loại trừ phải khớp OPS_ROUTES trong main.ts (đường dẫn vận hành nằm ngoài tiền tố).
  app.setGlobalPrefix(process.env.OPENAPI_API_PREFIX || 'api/v1', { exclude: ['/', 'health', 'ready', 'metrics'] });

  const document = buildOpenApiDocument(app);
  const out = resolve(process.argv[2] ?? 'openapi.json');
  writeFileSync(out, `${JSON.stringify(sortKeys(document), null, 2)}\n`, 'utf8');

  const operations = Object.values(document.paths).reduce((n, item) => n + Object.keys(item).length, 0);
  const schemas = Object.keys(document.components?.schemas ?? {}).length;
  console.log(`Đã ghi ${out}: ${operations} thao tác, ${schemas} lược đồ.`);
  await app.close();
}

main().catch((err) => {
  console.error('Xuất OpenAPI thất bại:', err);
  process.exit(1);
});
