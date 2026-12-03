import { expect, test, type Page } from "@playwright/test";
import { ACCOUNTS, PASSWORD, type Role } from "./accounts";

/**
 * Điền form đăng nhập và bấm "Đăng nhập", trả về mã HTTP của POST /auth/login.
 * Backend giới hạn 5 lần / phút / IP cho /auth/login: gặp 429 thì chờ hết cửa sổ rồi thử lại một lần,
 * để bộ kiểm thử không phụ thuộc thứ tự chạy hay số lần thử lại của CI.
 */
export async function submitLogin(page: Page, email: string, password: string): Promise<number> {
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.goto("/login");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/auth/login") && r.request().method() === "POST"),
      page.getByRole("button", { name: "Đăng nhập", exact: true }).click(),
    ]);
    if (response.status() !== 429 || attempt === 1) return response.status();
    const retryAfter = Number(response.headers()["retry-after"]);
    const waitMs = (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60) * 1000 + 1_000;
    // Nới thời gian của test cho khoảng chờ này, tránh bị cắt bởi timeout mặc định
    test.info().setTimeout(test.info().timeout + waitMs);
    await page.waitForTimeout(waitMs);
  }
  return 429;
}

/** Đăng nhập bằng tài khoản mẫu của vai trò và chờ tới khu vực của vai trò đó */
export async function loginAs(page: Page, role: Role): Promise<void> {
  const account = ACCOUNTS[role];
  const status = await submitLogin(page, account.email, PASSWORD);
  expect(status, `Đăng nhập ${account.email}`).toBe(200);
  await page.waitForURL(account.home);
}
