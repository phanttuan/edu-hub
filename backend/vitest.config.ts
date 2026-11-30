import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { resolveTestDatabaseUrl } from './vitest.test-db.js';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    fileParallelism: false,
    include: ['**/*.spec.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/*.e2e-spec.ts'],
    env: {
      // Luôn là cơ sở dữ liệu kết thúc bằng _test (CS-64); cho phép giá trị mặc định an toàn khi chạy unit test không có .env
      DATABASE_URL: resolveTestDatabaseUrl({ allowFallback: true }),
    },
  },
});
