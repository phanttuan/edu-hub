import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * NC-A9: kiểm thử đơn vị cho `lib/**` (lớp gọi API, hàm tiện ích, logic công việc nền / tải tệp).
 * Môi trường node — không cần DOM; phần cần trình duyệt (fetch, XHR, socket) được giả lập trong từng spec.
 * Kiểm thử giao diện đầu-cuối nằm ở Playwright (đợt 3).
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.spec.ts", "components/**/*.spec.ts", "app/**/*.spec.ts"],
    exclude: ["**/node_modules/**", "**/.next/**"],
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "text", "html"],
      include: ["lib/**/*.ts"],
      exclude: [
        "lib/**/*.spec.ts",
        // Kiểu dữ liệu, kiểu sinh tự động, từ điển, hook React và lớp gọi API theo miền (kiểm thử qua e2e)
        "lib/types/**",
        "lib/i18n/**",
        "lib/api/*-api.ts",
        "lib/**/use-*.ts",
        "lib/query/provider.tsx",
        "lib/notifications/notification-store.ts",
        "lib/auth/**",
        "lib/auth.ts",
        "lib/smooth-scroll.ts",
        "lib/teaching-plan-back-guard.ts",
        // Cần DOMParser của trình duyệt — kiểm thử ở Playwright
        "lib/sanitize-sheet-html.ts",
        "lib/profile-defaults.ts",
        "lib/**/index.ts",
      ],
      // Ngưỡng cho phần logic thuần đã có kiểm thử (hiện ~80% dòng); nâng dần khi phủ thêm.
      // Hàm thấp hơn vì các bảng nhãn dùng getter (mỗi getter tính là một hàm).
      thresholds: {
        lines: 75,
        statements: 75,
        branches: 70,
        functions: 60,
      },
    },
  },
});
