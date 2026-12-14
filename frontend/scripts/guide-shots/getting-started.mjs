// Ảnh minh họa cụm "Bắt đầu" — xem cách khai báo ở scripts/capture-guide.mjs
const card = (page) => page.locator("main div.rounded-3xl").first();

const shots = [
  {
    id: "create-account-1",
    account: null,
    path: "/register",
    clip: ({ page }) => card(page),
    regions: {
      student: ({ page, t }) => page.getByRole("button", { name: t("Tiếp tục với vai trò Học viên", "Continue as Student") }),
      teacher: ({ page, t }) => page.getByRole("button", { name: t("Tiếp tục với vai trò Giáo viên", "Continue as Instructor") }),
      login: ({ page }) => page.locator('main a[href^="/login"]'),
    },
  },
  {
    id: "create-account-2",
    account: null,
    path: "/register?role=student",
    clip: ({ page }) => card(page),
    regions: {
      role: ({ page, t }) => page.getByRole("button", { name: t("Đổi vai trò", "Change role") }).or(page.locator("main [class*='roleBar']")),
      fullName: ({ page }) => page.locator('main input[autocomplete="name"], main input[name="fullName"]'),
      email: ({ page }) => page.locator('main input[type="email"]'),
      password: ({ page }) => page.locator('main input[type="password"]').nth(0),
      confirm: ({ page }) => page.locator('main input[type="password"]').nth(1),
      terms: ({ page }) => page.locator('main input[type="checkbox"]').locator(".."),
      submit: ({ page }) => page.locator('main button[type="submit"]'),
      google: ({ page, t }) => page.getByRole("button", { name: t("Đăng ký bằng Google", "Sign up with Google") }),
    },
  },
  {
    id: "sign-in-1",
    account: null,
    path: "/login",
    clip: ({ page }) => card(page),
    regions: {
      email: ({ page }) => page.locator('main input[type="email"]'),
      password: ({ page }) => page.locator('main input[type="password"]'),
      remember: ({ page }) => page.locator('main input[type="checkbox"]').locator(".."),
      forgot: ({ page }) => page.locator('main a[href^="/forgot-password"]'),
      submit: ({ page }) => page.locator('main button[type="submit"]'),
      google: ({ page, t }) => page.getByRole("button", { name: t("Đăng nhập bằng Google", "Continue with Google") }),
    },
  },
  {
    id: "reset-password-1",
    account: null,
    path: "/forgot-password",
    clip: ({ page }) => card(page),
    regions: {
      email: ({ page }) => page.locator('main input[type="email"]'),
      submit: ({ page }) => page.locator('main button[type="submit"]'),
      back: ({ page }) => page.locator('main a[href^="/login"]'),
    },
  },
  {
    id: "profile-settings-1",
    account: "hv001",
    path: "/student/profile",
    regions: {
      menu: ({ page }) => page.locator("aside a[href='/student/profile']"),
      avatar: ({ page, t }) => page.locator(`[aria-label="${t("Đổi ảnh đại diện", "Change avatar")}"]`).first(),
      edit: ({ page, t }) => page.getByRole("button", { name: t("Sửa thông tin", "Edit profile") }),
      tabs: ({ page, t }) => page.getByRole("button", { name: t("Thông tin cá nhân", "Personal details") }).locator(".."),
      fullName: ({ page }) => page.locator("main input:not([type=file])").first(),
      save: ({ page, t }) => page.getByRole("button", { name: t("Lưu thay đổi", "Save changes") }),
    },
  },
  {
    id: "profile-settings-2",
    account: "hv001",
    path: "/student/profile",
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Đổi mật khẩu", "Change password") }).first().click();
    },
    regions: {
      current: ({ page }) => page.locator('main input[type="password"]').nth(0),
      next: ({ page }) => page.locator('main input[type="password"]').nth(1),
      confirm: ({ page }) => page.locator('main input[type="password"]').nth(2),
      save: ({ page, t }) => page.getByRole("button", { name: t("Đổi mật khẩu", "Change password") }).last(),
    },
  },
  {
    id: "profile-settings-3",
    account: "hv001",
    path: "/student",
    clip: ({ page }) => page.locator("header").first(),
    clipPadding: 0,
    regions: {
      language: ({ page, t }) => page.getByRole("group", { name: t("Ngôn ngữ", "Language") }),
      bell: ({ page }) => page.locator("header button[aria-haspopup], header a[href*='notifications']").first(),
      account: ({ page }) => page.locator("header button[aria-expanded]").last(),
    },
  },
];

export default shots;
