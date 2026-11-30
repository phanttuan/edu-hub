import { test, expect } from "./support/test";
import { MAIN_COURSE, storageStatePath } from "./support/accounts";
import {
  apiAs,
  createOpenAssignment,
  createOpenQuiz,
  findBankQuestion,
  findCourse,
  findModule,
  runId,
} from "./support/api";

/**
 * Luồng học viên: mở khóa học → xem học liệu → nộp bài tập (văn bản) → làm đề và nộp → xem kết quả.
 * Bài tập và đề được giáo viên tạo mới qua API cho mỗi lần chạy (tên có mã chạy riêng) nên chạy lại
 * nhiều lần trên cùng DB vẫn độc lập, không phụ thuộc số lượt làm còn lại của dữ liệu mẫu.
 */
test.use({ storageState: storageStatePath("student") });

const RUN = runId();
const ASSIGNMENT_TITLE = `E2E bài tập ${RUN}`;
const QUIZ_TITLE = `E2E đề kiểm tra ${RUN}`;
// Hai câu một đáp án trong ngân hàng câu hỏi mẫu (bộ "Seed · WEBNC26A")
const QUESTION_1 = "Hook nào của Next.js dùng để điều hướng trong Client Component?";
const QUESTION_2 = "Trong App Router, file nào định nghĩa giao diện cho một route?";

let courseId = "";

test.beforeAll(async () => {
  const teacher = await apiAs("teacher");
  const course = await findCourse(teacher);
  courseId = course.id;
  const mod = await findModule(teacher, course.id, "Chương 3");
  await createOpenAssignment(teacher, course.id, mod.id, ASSIGNMENT_TITLE);
  const q1 = await findBankQuestion(teacher, QUESTION_1);
  const q2 = await findBankQuestion(teacher, QUESTION_2);
  await createOpenQuiz(teacher, course.id, mod.id, QUIZ_TITLE, [q1.id, q2.id]);
  await teacher.dispose();
});

test.describe.configure({ mode: "serial" });

test("mở khóa học từ danh sách và xem một học liệu", async ({ page }) => {
  await page.goto("/student/content");
  await expect(page.getByRole("heading", { name: "Khóa học của tôi", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: MAIN_COURSE.name, exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`/student/content/courses/${courseId}(\\?|$)`));

  const chapter1 = page.getByRole("region", { name: "Chương 1: Tổng quan & chuẩn bị môi trường" });
  await chapter1.getByRole("link", { name: "Kiến trúc ứng dụng Web hiện đại" }).click();
  await expect(page).toHaveURL(/\/lessons\/\d+/);
  await expect(page.getByRole("heading", { name: "1. Mô hình Client – Server" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Hoạt động tiếp theo/ })).toBeVisible();
});

test("nộp bài tập bằng bài làm văn bản", async ({ page }) => {
  await page.goto(`/student/content/courses/${courseId}`);
  await page.getByRole("tabpanel", { name: "Nội dung" }).getByRole("link", { name: ASSIGNMENT_TITLE }).click();
  await expect(page).toHaveURL(/\/assignments\/\d+$/);
  await expect(page.getByRole("heading", { name: "Trạng thái nộp bài" })).toBeVisible();

  await page.getByRole("link", { name: "Nộp bài" }).or(page.getByRole("button", { name: "Nộp bài" })).first().click();
  await expect(page).toHaveURL(/\/submit$/);

  const answer = `Bài làm kiểm thử ${RUN}: tổ chức component theo App Router, gọi API qua lớp lib/api.`;
  const editor = page.getByRole("textbox").filter({ hasNot: page.locator("input") }).last();
  await editor.click();
  await page.keyboard.type(answer);

  await page.getByRole("main").getByRole("button", { name: "Nộp bài", exact: true }).first().click();
  // Nộp mới trong hạn không cần hộp thoại xác nhận (chỉ hỏi khi sửa bài hoặc nộp trễ)
  await expect(page).toHaveURL(/\/assignments\/\d+$/);
  await expect(page.getByText(answer)).toBeVisible();
  await expect(page.getByText(/Đã nộp|Chờ chấm/).first()).toBeVisible();
});

test("làm đề kiểm tra, nộp bài và xem kết quả", async ({ page }) => {
  await page.goto(`/student/content/courses/${courseId}`);
  await page.getByRole("tabpanel", { name: "Nội dung" }).getByRole("link", { name: QUIZ_TITLE }).click();
  await expect(page).toHaveURL(/\/quizzes\/\d+$/);
  await page.getByRole("button", { name: "Bắt đầu làm bài" }).click();
  await page.getByRole("alertdialog", { name: "Bắt đầu làm bài?" }).getByRole("button", { name: "Bắt đầu", exact: true }).click();
  await expect(page).toHaveURL(/\/attempts\/\d+$/);

  // Câu 1 chọn đúng (useRouter), câu 2 chọn đúng (page.tsx)
  await page.getByRole("radio", { name: "useRouter" }).check();
  await page.getByRole("radio", { name: "page.tsx" }).check();

  await page.getByRole("button", { name: /Nộp bài/ }).first().click();
  const confirmSubmit = page.getByRole("alertdialog");
  await confirmSubmit.getByRole("button", { name: /Nộp bài/ }).click();

  await expect(page).toHaveURL(/\/attempts\/\d+\/result$/);
  await expect(page.getByText(/2\s*\/\s*2/).first()).toBeVisible();
});
