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
    // NC-A9: `npm run test:cov` — độ phủ của mã nguồn src/ (không tính mã sinh tự động, spec, script).
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/generated/**',
        'src/**/*.spec.ts',
        'src/**/*.e2e-spec.ts',
        'src/main.ts',
        'src/**/*.module.ts',
        'src/**/*.d.ts',
      ],
      reporter: ['text-summary', 'html', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      // Chống tụt: thấp hơn mức đo thực tế ~4 điểm (đo 30/11/2026: câu lệnh 62,3% · nhánh 56,0% · hàm 61,8% · dòng 64,5%).
      // Nâng dần khi viết thêm kiểm thử; không hạ để "cho qua".
      thresholds: {
        statements: 58,
        branches: 52,
        functions: 57,
        lines: 60,
      },
    },
  },
});
