import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { resolveTestDatabaseUrl } from './vitest.test-db.js';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    fileParallelism: false,
    include: ['**/*.e2e-spec.ts'],
    env: {
      JWT_SECRET: 'classroom_hub_test_jwt_secret_key_minimum_32_chars',
      // Luôn là cơ sở dữ liệu kết thúc bằng _test (CS-64)
      DATABASE_URL: resolveTestDatabaseUrl(),
    },
  },
});
