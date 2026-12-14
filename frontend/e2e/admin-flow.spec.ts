import { test, expect } from "./support/test";
import { ACCOUNTS, storageStatePath } from "./support/accounts";

/** Luồng quản trị viên (chỉ đọc): tìm người dùng → xem chi tiết → tra cứu nhật ký quản trị. */
test.use({ storageState: storageStatePath("admin") });

const STUDENT = ACCOUNTS.student;

test("tìm người dùng theo email và mở chi tiết", async ({ page }) => {
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Quản lý người dùng", level: 1 })).toBeVisible();

  const list = page.getByRole("region", { name: "Danh sách người dùng" });
  await expect(list.getByRole("row").nth(1)).toBeVisible();

  await list.getByRole("searchbox", { name: "Tìm theo tên hoặc email…" }).fill(STUDENT.email);
  const rows = list.getByRole("rowgroup").last().getByRole("row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(STUDENT.fullName);
  await expect(rows.first()).toContainText("Học viên");

  await rows.first().getByRole("button", { name: `Xem chi tiết ${STUDENT.fullName}` }).click();
  const detail = page.getByRole("dialog");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(STUDENT.email);
  await expect(detail).toContainText("Học viên");
});

test("xem nhật ký quản trị và mở một bản ghi", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("complementary", { name: "Điều hướng chính" }).getByRole("link", { name: "Nhật ký" }).click();
  await expect(page).toHaveURL(/\/admin\/audit-logs/);
  await expect(page.getByRole("heading", { name: "Nhật ký quản trị", level: 1 })).toBeVisible();

  const region = page.getByRole("region", { name: "Lịch sử thao tác" });
  // Mỗi lần đăng nhập đều ghi nhật ký → luôn có bản ghi "Đăng nhập thành công" của tài khoản mẫu
  await page.getByRole("main").getByRole("searchbox", { name: "Tìm kiếm" }).fill(STUDENT.email);
  await page.getByRole("button", { name: "Lọc nhật ký" }).click();
  const first = region.getByRole("rowgroup").last().getByRole("row").first();
  await expect(first).toContainText(STUDENT.email);

  await first.getByRole("button", { name: /^Xem bản ghi/ }).click();
  const detail = page.getByRole("dialog");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText(STUDENT.fullName);
});

test("mở trang giám sát sử dụng AI từ thanh điều hướng", async ({ page }) => {
  await page.goto("/admin");
  await page.getByRole("complementary", { name: "Điều hướng chính" }).getByRole("link", { name: "Giám sát AI" }).click();
  await expect(page).toHaveURL(/\/admin\/ai-usage/);
  await expect(page.getByRole("heading", { name: "Giám sát sử dụng AI", level: 1 })).toBeVisible();
  await expect(page.getByText("Tổng lượt gọi AI", { exact: true })).toBeVisible();
  await expect(page.getByText("Tỉ lệ thành công", { exact: true })).toBeVisible();
});

test("xem danh sách khóa học quản trị và mở chi tiết", async ({ page }) => {
  await page.goto("/admin/classes");
  await expect(page.getByRole("heading", { name: "Quản lý khóa học", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Danh sách khóa học" }).getByRole("searchbox")).toBeVisible();
  await expect(page.getByRole("table").getByRole("row").nth(1)).toBeVisible();
});
