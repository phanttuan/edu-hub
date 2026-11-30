import { test as setup, expect } from "./support/test";
import { ACCOUNTS, storageStatePath, type Role } from "./support/accounts";
import { loginAs } from "./support/login";

/**
 * Đăng nhập một lần cho mỗi vai trò qua giao diện và lưu storageState (cookie HttpOnly của backend
 * + localStorage "user"). Các spec khác dùng lại để không vượt giới hạn 5 lần đăng nhập / phút.
 */
for (const role of Object.keys(ACCOUNTS) as Role[]) {
  setup(`đăng nhập ${role}`, async ({ page }) => {
    await loginAs(page, role);
    await expect(page).toHaveURL(ACCOUNTS[role].home);
    await page.context().storageState({ path: storageStatePath(role) });
  });
}
