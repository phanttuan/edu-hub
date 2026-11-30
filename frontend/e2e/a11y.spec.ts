import AxeBuilder from "@axe-core/playwright";
import type { Page, TestInfo } from "@playwright/test";
import { test, expect } from "./support/test";
import { storageStatePath, type Role } from "./support/accounts";
import { apiAs, findCourse } from "./support/api";

/**
 * NC-C8: kiểm tra trợ năng tự động bằng axe (WCAG 2.0/2.1 mức A + AA) trên các trang chính của từng vai trò.
 * Chặn khi có vi phạm mức `critical` / `serious`; vi phạm nhẹ hơn chỉ đính kèm vào báo cáo.
 * Ngoại lệ theo quy tắc chỉ thêm vào DISABLED_RULES khi có lý do rõ ràng (ghi kèm chú thích).
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const BLOCKING_IMPACTS = new Set(["critical", "serious"]);
const DISABLED_RULES: string[] = [];

async function checkA11y(page: Page, testInfo: TestInfo) {
  const results = await new AxeBuilder({ page })
    .withTags(WCAG_TAGS)
    .disableRules(DISABLED_RULES)
    .analyze();

  await testInfo.attach("axe-violations.json", { body: JSON.stringify(results.violations, null, 2), contentType: "application/json" });
  const blocking = results.violations.filter((v) => BLOCKING_IMPACTS.has(v.impact ?? ""));
  // Mỗi quy tắc một dòng + tối đa 3 phần tử (đoạn HTML và lý do) để đọc được ngay trong log CI
  const summary = blocking.map(
    (v) =>
      `[${v.impact}] ${v.id} (${v.nodes.length} phần tử): ${v.help}\n` +
      v.nodes
        .slice(0, 3)
        .map((n) => `    ${n.html.replace(/\s+/g, " ").slice(0, 160)}\n      ${(n.failureSummary ?? "").split("\n")[1]?.trim() ?? ""}`)
        .join("\n"),
  );
  expect(summary, `Vi phạm trợ năng nghiêm trọng tại ${page.url()}`).toEqual([]);
}

/**
 * Chờ các vùng đang tải xong (không dùng networkidle: kết nối thông báo realtime luôn mở).
 * Không bắt buộc: vùng phụ tải chậm / lỗi vẫn được axe kiểm ở trạng thái hiện có, nội dung chính đã được
 * mỗi test chờ trước khi gọi.
 */
async function settle(page: Page) {
  for (const loader of [page.getByText(/^Đang tải/), page.locator("[aria-busy='true']")]) {
    await expect(loader).toHaveCount(0, { timeout: 10_000 }).catch(() => undefined);
  }
}

// Tắt hiệu ứng chuyển động để axe không đo tương phản giữa lúc phần tử đang mờ dần
test.use({ contextOptions: { reducedMotion: "reduce" } });

let courseId = "";

test.beforeAll(async () => {
  const teacher = await apiAs("teacher");
  courseId = (await findCourse(teacher)).id;
  await teacher.dispose();
});

test.describe("khách", () => {
  test("trang đăng nhập", async ({ page }, testInfo) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Đăng nhập", exact: true })).toBeVisible();
    await checkA11y(page, testInfo);
  });
});

const asRole = (role: Role) => test.use({ storageState: storageStatePath(role) });

test.describe("giáo viên", () => {
  asRole("teacher");

  test("bảng điều khiển giáo viên", async ({ page }, testInfo) => {
    await page.goto("/teacher");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settle(page);
    await checkA11y(page, testInfo);
  });

  test("chi tiết khóa học", async ({ page }, testInfo) => {
    await page.goto(`/teacher/content/courses/${courseId}`);
    await expect(page.getByRole("tabpanel", { name: "Nội dung" }).getByRole("region").first()).toBeVisible();
    await settle(page);
    await checkA11y(page, testInfo);
  });

  test("sổ điểm", async ({ page }, testInfo) => {
    await page.goto(`/teacher/content/courses/${courseId}`);
    await page.getByRole("tab", { name: "Sổ điểm" }).click();
    await expect(page.getByRole("grid", { name: "Sổ điểm khóa học" })).toBeVisible();
    await settle(page);
    await checkA11y(page, testInfo);
  });
});

test.describe("học viên", () => {
  asRole("student");

  test("bảng điều khiển học viên", async ({ page }, testInfo) => {
    await page.goto("/student");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await settle(page);
    await checkA11y(page, testInfo);
  });

  test("trang khóa học của học viên", async ({ page }, testInfo) => {
    await page.goto(`/student/content/courses/${courseId}`);
    await expect(page.getByRole("tabpanel", { name: "Nội dung" }).getByRole("region").first()).toBeVisible();
    await settle(page);
    await checkA11y(page, testInfo);
  });
});

test.describe("quản trị viên", () => {
  asRole("admin");

  test("danh sách người dùng", async ({ page }, testInfo) => {
    await page.goto("/admin/users");
    await expect(page.getByRole("region", { name: "Danh sách người dùng" }).getByRole("row").nth(1)).toBeVisible();
    await settle(page);
    await checkA11y(page, testInfo);
  });
});
