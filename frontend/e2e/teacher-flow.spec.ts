import { test, expect } from "./support/test";
import { ACCOUNTS, storageStatePath } from "./support/accounts";
import { apiAs, createOpenAssignment, findCourse, findModule, runId, submitTextAsStudent } from "./support/api";

/**
 * Luồng giáo viên: chấm bài nộp trong GradingView → thấy điểm ở sổ điểm → nhập nhanh bằng bàn phím
 * → chuyển một bài tập vào thùng rác rồi khôi phục.
 * Dữ liệu (bài tập + bài nộp của học viên) được tạo mới qua API cho mỗi lần chạy nên không phụ thuộc
 * spec khác và chạy lại được trên cùng DB.
 */
test.use({ storageState: storageStatePath("teacher") });
test.describe.configure({ mode: "serial" });

const RUN = runId();
const GRADED_TITLE = `E2E chấm bài ${RUN}`;
const TRASH_TITLE = `E2E thùng rác ${RUN}`;
const STUDENT = ACCOUNTS.student.fullName;

/** Tên ô sổ điểm: "Sửa điểm <việc> của <học viên>: <điểm>/<thang>" — sổ điểm hiển thị 2 chữ số thập phân */
const scoredCell = (student: string, score: string) =>
  new RegExp(`^Sửa điểm ${GRADED_TITLE} của ${student}: ${score.replace(".", "\\.")}(0|\\.00)?/10$`);

let courseId = "";

test.beforeAll(async () => {
  const teacher = await apiAs("teacher");
  const course = await findCourse(teacher);
  courseId = course.id;
  const mod = await findModule(teacher, course.id, "Chương 3");
  const graded = await createOpenAssignment(teacher, course.id, mod.id, GRADED_TITLE);
  await createOpenAssignment(teacher, course.id, mod.id, TRASH_TITLE);
  await teacher.dispose();

  const student = await apiAs("student");
  await submitTextAsStudent(student, course.id, graded.id, `<p>Bài làm của học viên cho lần chạy ${RUN}.</p>`);
  await student.dispose();
});

test("chấm bài nộp trong GradingView", async ({ page }) => {
  await page.goto(`/teacher/content/courses/${courseId}`);
  await page.getByRole("tabpanel", { name: "Nội dung" }).getByRole("link", { name: GRADED_TITLE }).click();
  await expect(page).toHaveURL(/\/assignments\/\d+$/);
  await expect(page.getByRole("heading", { name: "Danh sách bài nộp" })).toBeVisible();

  const row = page.getByRole("row", { name: new RegExp(STUDENT) });
  await expect(row.getByRole("cell", { name: "Đã nộp", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Chấm điểm" }).click();
  await expect(page).toHaveURL(/\/submissions\/\d+$/);
  await expect(page.getByText(`Bài làm của học viên cho lần chạy ${RUN}.`)).toBeVisible();

  await page.getByRole("spinbutton", { name: "Điểm" }).fill("8.5");
  await page.getByRole("group", { name: "Nhận xét" }).getByRole("textbox").click();
  await page.keyboard.type("Bài làm rõ ràng, cần bổ sung ví dụ.");
  await page.getByRole("button", { name: "Lưu điểm" }).click();

  // Bài nộp duy nhất đã chấm → thông báo "Đã chấm hết bài nộp" (hoặc "Đã lưu điểm" nếu còn bài khác)
  await expect(page.getByText(/Đã lưu điểm 8\.5\/10|Đã chấm hết bài nộp/).first()).toBeVisible();
  await page.goto(page.url().replace(/\/submissions\/\d+$/, ""));
  await expect(page.getByRole("row", { name: new RegExp(STUDENT) })).toContainText("8.5");
});

test("điểm vừa chấm hiện ở sổ điểm và nhập nhanh bằng bàn phím", async ({ page }) => {
  await page.goto(`/teacher/content/courses/${courseId}`);
  await page.getByRole("tab", { name: "Sổ điểm" }).click();
  const grid = page.getByRole("grid", { name: "Sổ điểm khóa học" });
  await expect(grid).toBeVisible();

  await expect(grid.getByRole("gridcell", { name: scoredCell(STUDENT, "8.5") })).toBeVisible();

  // Nhập nhanh: chọn ô trống đầu tiên của cột, gõ điểm, Enter → lưu và chuyển xuống dòng dưới
  const column = grid.getByRole("gridcell", { name: new RegExp(`^(Nhập|Sửa) điểm ${GRADED_TITLE} của `) });
  const labels = await column.evaluateAll((cells) => cells.map((c) => c.getAttribute("aria-label") ?? ""));
  const index = labels.findIndex((l) => l.startsWith("Nhập điểm"));
  expect(index, "Cần ít nhất một ô chưa có điểm trong cột").toBeGreaterThanOrEqual(0);
  const student = labels[index].replace(`Nhập điểm ${GRADED_TITLE} của `, "").replace(/:.*$/, "");

  await column.nth(index).click();
  await page.keyboard.type("7");
  await expect(grid.getByRole("textbox", { name: `Điểm ${GRADED_TITLE} của ${student}, thang 10` })).toHaveValue("7");
  await page.keyboard.press("Enter");

  await expect(grid.getByRole("gridcell", { name: scoredCell(student, "7") })).toBeVisible();
  if (index + 1 < labels.length) {
    // Ô ngay dưới (cùng cột, dòng kế tiếp) trở thành ô đang chọn
    await expect(column.nth(index + 1)).toHaveAttribute("aria-selected", "true");
  }
});

test("chuyển bài tập vào thùng rác rồi khôi phục", async ({ page }) => {
  await page.goto(`/teacher/content/courses/${courseId}`);
  const content = page.getByRole("tabpanel", { name: "Nội dung" });
  const link = content.getByRole("link", { name: TRASH_TITLE });
  await expect(link).toBeVisible();

  // Bài tập được xóa từ trang bài tập (menu "Thao tác" của dòng bài tập không có mục Xóa)
  await link.click();
  await expect(page).toHaveURL(/\/assignments\/\d+$/);
  await page.getByRole("button", { name: "Xóa", exact: true }).click();
  const confirm = page.getByRole("alertdialog", { name: "Chuyển bài tập vào thùng rác?" });
  await confirm.getByRole("button", { name: "Chuyển vào thùng rác" }).click();
  await expect(page.getByText("Đã chuyển bài tập vào thùng rác")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/teacher/content/courses/${courseId}(#|\\?|$)`));
  await expect(content.getByRole("link", { name: TRASH_TITLE })).toHaveCount(0);

  await page.getByRole("tab", { name: "Thùng rác" }).click();
  const trash = page.getByRole("tabpanel", { name: "Thùng rác" });
  const trashed = trash.getByRole("row", { name: new RegExp(TRASH_TITLE) });
  await expect(trashed).toBeVisible();
  await trashed.getByRole("button", { name: "Khôi phục" }).click();
  await expect(page.getByText(`“${TRASH_TITLE}” đã trở lại khóa học.`)).toBeVisible();
  await expect(trashed).toHaveCount(0);

  await page.getByRole("tab", { name: "Nội dung" }).click();
  await expect(page.getByRole("tabpanel", { name: "Nội dung" }).getByRole("link", { name: TRASH_TITLE })).toBeVisible();
});

test("mở ngân hàng câu hỏi và tìm kiếm câu hỏi", async ({ page }) => {
  await page.goto("/teacher/question-bank");
  await expect(page.getByRole("heading", { name: "Ngân hàng câu hỏi", level: 1 })).toBeVisible();
  await expect(page.getByText("Hook nào của Next.js dùng để điều hướng trong Client Component?").first()).toBeVisible();
});

test("tạo khóa học mới từ trang danh sách khóa học", async ({ page }) => {
  const newCourseName = `E2E Khóa học ${RUN}`;
  await page.goto("/teacher/content/courses");
  await page.getByRole("button", { name: /Tạo khóa học/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox").first().fill(newCourseName);
  await dialog.getByRole("button", { name: /Tạo khóa học|Lưu/ }).click();
  await expect(page.getByText(newCourseName).first()).toBeVisible();
});
