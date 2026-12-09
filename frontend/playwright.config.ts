import { defineConfig, devices } from "@playwright/test";

/**
 * NC-A9 / NC-C8: kiểm thử đầu-cuối theo vai trò + kiểm tra trợ năng bằng axe.
 *
 * - CI (job `e2e-playwright`): backend và frontend đã được dựng sẵn ở cổng 5000 / 3000 trên DB vừa seed,
 *   nên không khởi động webServer ở đây.
 * - Máy cá nhân: trỏ `PLAYWRIGHT_BASE_URL` / `E2E_API_URL` tới máy chủ đang chạy. Các spec GHI dữ liệu
 *   (student-flow, teacher-flow) chỉ nên chạy trên DB kiểm thử, không chạy vào DB dev.
 * - Chạy tuần tự (1 worker): đăng nhập bị giới hạn 5 lần / phút / IP, và các luồng ghi dùng chung khóa học mẫu.
 */
const isCI = !!process.env.CI;
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: isCI ? [["list"], ["html", { open: "never" }], ["github"]] : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "off",
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    // Đăng nhập một lần cho mỗi vai trò, lưu storageState để các spec sau dùng lại (đồng thời kiểm chứng điều hướng theo vai trò)
    { name: "setup", testMatch: /auth\.setup\.ts$/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
      testIgnore: /auth\.setup\.ts$/,
    },
  ],
});
