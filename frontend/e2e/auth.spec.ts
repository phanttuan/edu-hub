import { test, expect } from "./support/test";
import { ACCOUNTS, PASSWORD, storageStatePath, type Role } from "./support/accounts";
import { submitLogin } from "./support/login";

/**
 * Xác thực và phân vùng theo vai trò.
 * Đăng nhập thành công của từng vai trò (→ /admin, /teacher, /student) được kiểm ở project `setup`
 * (auth.setup.ts) để không vượt giới hạn 5 lần đăng nhập / phút; ở đây kiểm phần còn lại.
 */

const AREAS: Record<Role, string> = { admin: "/admin", teacher: "/teacher", student: "/student" };
// Khu vực bị proxy chặn theo vai trò. Quản trị viên được vào /teacher và /student ở chế độ chỉ đọc (proxy.ts, CS-10).
const BLOCKED: Record<Role, Role[]> = { admin: [], teacher: ["admin", "student"], student: ["admin", "teacher"] };

test.describe("phiên đã đăng nhập", () => {
  for (const role of Object.keys(ACCOUNTS) as Role[]) {
    test.describe(role, () => {
      test.use({ storageState: storageStatePath(role) });

      test(`vào được khu vực ${AREAS[role]}, bị chặn ở khu vực không được phép`, async ({ page }) => {
        await page.goto(AREAS[role]);
        await expect(page).toHaveURL(ACCOUNTS[role].home);
        await expect(page.getByRole("main")).toBeVisible();

        for (const other of BLOCKED[role]) {
          await page.goto(AREAS[other]);
          await expect(page).not.toHaveURL(ACCOUNTS[other].home);
        }
      });
    });
  }
});

test.describe("chưa đăng nhập", () => {
  test("vào khu vực cần đăng nhập thì chuyển về trang đăng nhập", async ({ page }) => {
    await page.goto("/teacher");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "Đăng nhập", level: 1 })).toBeVisible();
  });

  test("sai mật khẩu hiện thông báo lỗi và ở lại trang đăng nhập", async ({ page }) => {
    const status = await submitLogin(page, ACCOUNTS.teacher.email, "SaiMatKhau123@");
    expect(status).toBe(401);
    await expect(page.getByRole("main").getByText(/Email hoặc mật khẩu|không đúng|chưa đúng/)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("đăng nhập rồi đăng xuất từ menu tài khoản", async ({ page }) => {
    // Tài khoản riêng (student2) để đăng xuất không thu hồi phiên dùng chung của các spec khác
    const status = await submitLogin(page, "student2@classroomhub.edu.vn", PASSWORD);
    expect(status).toBe(200);
    await page.waitForURL(/\/student(\/|$|\?)/);

    // Nhãn truy cập bắt đầu bằng chữ hiển thị trên nút (WCAG 2.5.3): "<tên> <vai trò>, mở menu tài khoản"
    await page.getByRole("button", { name: /mở menu tài khoản$/ }).click();
    await page.getByRole("menuitem", { name: "Đăng xuất" }).or(page.getByRole("button", { name: "Đăng xuất" })).first().click();
    await expect(page).toHaveURL(/\/(login)?(\?|$)/);

    // Phiên đã bị thu hồi: vào lại khu vực học viên phải đăng nhập lại
    await page.goto("/student");
    await expect(page).toHaveURL(/\/login/);
  });

  test("mở trang quên mật khẩu và kiểm tra định dạng email", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: "Quên mật khẩu?" }).click();
    await expect(page).toHaveURL(/\/forgot-password/);
    await page.getByLabel(/Email/i).fill("khong-hop-le");
    await page.getByRole("button", { name: "Gửi mã", exact: true }).click();
    await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  });

  test("trang đăng ký hiển thị bước chọn vai trò và chuyển sang biểu mẫu thông tin", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.getByRole("button", { name: /Học viên/ }).click();
    await expect(page.getByLabel(/Họ và tên/i)).toBeVisible();
    await expect(page.getByLabel(/Email/i)).toBeVisible();
  });
});
