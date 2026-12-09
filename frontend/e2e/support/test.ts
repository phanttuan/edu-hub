import fs from "node:fs";
import { test as base, expect, type BrowserContext } from "@playwright/test";
import { API_URL } from "./accounts";

/**
 * Chạy cục bộ trên một backend cô lập mà không phải dựng thêm frontend: frontend gọi API theo
 * NEXT_PUBLIC_API_URL đã nhúng lúc build (vd. http://localhost:5000). Đặt `E2E_BROWSER_API_ORIGIN`
 * bằng origin đó → mọi request HTTP của trình duyệt tới origin này được chuyển sang origin của E2E_API_URL.
 * CI không đặt biến này (frontend và E2E_API_URL cùng trỏ một backend).
 */
async function rewriteBrowserApi(context: BrowserContext) {
  const from = process.env.E2E_BROWSER_API_ORIGIN?.replace(/\/+$/, "");
  const to = new URL(API_URL).origin;
  if (!from || from === to) return;
  await context.route(`${from}/**`, (route) => route.continue({ url: route.request().url().replace(from, to) }));
}

export const test = base.extend({
  // Tham số thứ hai đặt tên `provide` (không phải `use`) để quy tắc react-hooks không nhầm là hook React
  context: async ({ context, storageState }, provide) => {
    await rewriteBrowserApi(context);
    await provide(context);
    // Refresh token xoay vòng mỗi lần làm mới phiên: ghi lại cookie mới vào storageState để test sau
    // không dùng lại token đã bị thu hồi (backend coi là bị đánh cắp và thu hồi cả họ phiên).
    if (typeof storageState === "string" && fs.existsSync(storageState)) {
      await context.storageState({ path: storageState }).catch(() => undefined);
    }
  },
});

export { expect };
