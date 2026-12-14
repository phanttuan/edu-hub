// Ảnh minh họa cụm "Xây dựng khóa học" — xem cách khai báo ở scripts/capture-guide.mjs
// Mọi thao tác trong `prepare` chỉ mở hộp thoại / menu hoặc gõ vào ô nhập — không bấm nút lưu, tạo, xóa hay gọi AI.

const COURSE = "WEBT26A"; // khóa học có nhiều dữ liệu nhất của gv1
const TOPIC = "Tuần 1–2"; // chủ đề có đủ 5 loại học liệu
const HIDDEN_LESSON = "Bài giảng cũ năm 2024"; // học liệu đang ẩn với học viên
const FOLDER_LESSON = "Mã nguồn ví dụ tuần 1–2";
const AI_LESSON = "Slide bài giảng HTML5"; // tệp PDF đọc được — bài trang nội dung trong dữ liệu kiểm thử đều quá ngắn

/** Tìm chủ đề / học liệu theo tiêu đề trong dữ liệu kiểm thử (không phụ thuộc mã số sau khi seed lại) */
async function content({ courseId, api }) {
  const id = await courseId(COURSE);
  const data = await api(`/courses/${id}/content`);
  const topic = data.modules.find((m) => m.title.startsWith(TOPIC));
  const lesson = (title) => data.modules.flatMap((m) => m.lessons ?? []).find((l) => l.title.startsWith(title));
  return { id, topic, lesson };
}

/** Khối chủ đề TOPIC trên trang khóa học (đồng bộ — vùng chú thích phải trả về locator ngay) */
const section = ({ page }) =>
  page.locator("section[id^='module-section-']").filter({ has: page.locator("button[id^='module-title-']", { hasText: TOPIC }) });
/** Hộp thoại đang mở — trang khóa học còn một ngăn "Mục lục" ẩn ngoài màn hình cũng mang role="dialog" */
const dialog = (page) => page.getByRole("dialog").last();

const shots = [
  // ───────────── create-course ─────────────
  {
    id: "create-course-1",
    account: "gv1",
    path: "/teacher/content/courses",
    regions: {
      create: ({ page, t }) => page.getByRole("button", { name: t("Tạo khóa học mới", "New course") }).first(),
      status: ({ page }) => page.locator("main select").first(),
      search: ({ page, t }) => page.locator(`main input[placeholder="${t("Tìm kiếm...", "Search...")}"]`),
      view: ({ page, t }) => page.getByRole("button", { name: t("Lưới", "Grid") }).locator(".."),
      card: ({ page, t }) => page.getByRole("button", { name: t("Thao tác với Phát triển ứng dụng Web", "Actions for Phát triển ứng dụng Web") }),
    },
  },
  {
    id: "create-course-2",
    account: "gv1",
    path: "/teacher/content/courses",
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Tạo khóa học mới", "New course") }).first().click();
      await dialog(page).locator("input").first().fill(t("Lập trình Python cơ bản", "Python Programming Basics"));
      await dialog(page).locator("textarea").fill(t("Học phần nhập môn dành cho học viên năm nhất.", "An introductory module for first-year students."));
    },
    clip: ({ page }) => dialog(page),
    regions: {
      name: ({ page }) => dialog(page).locator("input").first(),
      desc: ({ page }) => dialog(page).locator("textarea"),
      save: ({ page, t }) => dialog(page).getByRole("button", { name: t("Lưu", "Save"), exact: true }),
    },
  },
  {
    id: "create-course-3",
    account: "gv1",
    path: "/teacher/content/courses",
    prepare: async ({ page, t }) => {
      const button = page.getByRole("button", { name: t("Thao tác với Phát triển ứng dụng Web", "Actions for Phát triển ứng dụng Web") });
      // Đưa thẻ khóa học lên gần đầu màn hình để menu mở xuống dưới, không đè lên thẻ khác
      await button.evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.mouse.wheel(0, -120);
      await page.waitForTimeout(300);
      await button.click();
    },
    // Chỉ chụp thẻ khóa học + menu đang mở để các mục không bị thu quá nhỏ
    clip: ({ page, t }) => [
      page.getByRole("button", { name: t("Thao tác với Phát triển ứng dụng Web", "Actions for Phát triển ứng dụng Web") }).locator("xpath=ancestor::*[contains(@class,'rounded')][1]"),
      page.getByRole("menu"),
    ],
    clipPadding: 24,
    regions: {
      edit: ({ page, t }) => page.getByRole("menuitem", { name: t("Chỉnh sửa", "Edit") }),
      join: ({ page, t }) => page.getByRole("menuitem", { name: t("Tạm ngừng nhận học viên", "Pause enrollment") }),
      code: ({ page, t }) => page.getByRole("menuitem", { name: t("Đổi mã khóa học", "Reset course code") }),
      end: ({ page, t }) => page.getByRole("menuitem", { name: t("Kết thúc khóa học", "End course") }),
      archive: ({ page, t }) => page.getByRole("menuitem", { name: t("Lưu trữ", "Archive") }),
      remove: ({ page, t }) => page.getByRole("menuitem", { name: t("Xóa khóa học", "Delete course") }),
    },
  },
  {
    id: "create-course-4",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId(COURSE)}`,
    prepare: async ({ page }) => {
      // Trang khóa học hiện khung chờ trước khi có dữ liệu → đợi thanh thẻ xuất hiện hẳn rồi mới chụp
      await page.getByRole("tablist").waitFor({ state: "visible" });
      await page.getByText(/WEBT26A/).first().waitFor({ state: "visible" });
      await page.waitForTimeout(1500);
    },
    regions: {
      code: ({ page }) => page.getByText(/WEBT26A/).first(),
      status: ({ page, t }) => page.getByText(t("Trạng thái khóa học", "Course status"), { exact: true }).locator(".."),
      regen: ({ page, t }) => page.getByRole("button", { name: t("Đổi mã khóa học", "Reset code") }),
      edit: ({ page }) => page.getByRole("switch"),
      tabs: ({ page }) => page.getByRole("tablist"),
    },
  },

  // ───────────── course-content ─────────────
  {
    id: "course-content-1",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId(COURSE)}`,
    prepare: async ({ page, t }) => {
      const add = page.getByRole("button", { name: t("Thêm chủ đề", "Add topic"), exact: true });
      await add.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, -120));
      // thu gọn các chủ đề khác để thấy toàn cảnh danh sách
      await page.getByRole("button", { name: t("Thu gọn tất cả", "Collapse all") }).click();
    },
    regions: {
      edit: ({ page }) => page.getByRole("switch"),
      hint: ({ page, t }) => page.getByText(t("Kéo thả hoặc mở menu", "Drag items or use"), { exact: false }),
      add: ({ page, t }) => page.getByRole("button", { name: t("Thêm chủ đề", "Add topic"), exact: true }),
      expand: ({ page, t }) => page.getByRole("button", { name: t("Mở rộng tất cả", "Expand all") }),
      topic: (ctx) => section(ctx).locator("button[id^='module-title-']"),
    },
  },
  {
    id: "course-content-2",
    account: "gv1",
    path: async (ctx) => {
      const { id, topic } = await content(ctx);
      return `/teacher/content/courses/${id}/lessons/new?section=${topic.id}`;
    },
    regions: {
      tabs: ({ page, t }) => page.getByRole("button", { name: t("Tài nguyên", "Resources"), exact: true }).locator(".."),
      page: ({ page, t }) => page.getByRole("button", { name: t("Trang nội dung", "Page"), exact: true }),
      file: ({ page, t }) => page.getByRole("button", { name: t("Tệp tài liệu", "File"), exact: true }),
      folder: ({ page, t }) => page.getByRole("button", { name: t("Thư mục", "Folder"), exact: true }),
      url: ({ page, t }) => page.getByRole("button", { name: t("Liên kết ngoài", "External link"), exact: true }),
      label: ({ page, t }) => page.getByRole("button", { name: t("Nhãn & ghi chú", "Text & media note"), exact: true }),
      info: ({ page, t }) => page.getByRole("button", { name: t("Chi tiết", "Details"), exact: true }).first(),
    },
  },
  {
    id: "course-content-3",
    account: "gv1",
    viewport: { width: 1440, height: 1380 },
    path: async (ctx) => {
      const { id, topic } = await content(ctx);
      return `/teacher/content/courses/${id}/lessons/new?section=${topic.id}&type=FILE`;
    },
    prepare: async ({ page, t }) => {
      await page.locator("main input[type=text], main input:not([type])").first().fill(t("Slide bài giảng Chương 1", "Chapter 1 Lecture Slides"));
    },
    regions: {
      title: ({ page }) => page.locator("main input[type=text], main input:not([type])").first(),
      drop: ({ page, t }) => page.getByText(t("Kéo thả tệp vào đây hoặc bấm để chọn", "Drop files here or click to browse")).locator(".."),
      status: ({ page, t }) => page.locator("main select").filter({ hasText: t("Hiện với học viên", "Visible to students") }),
      topic: ({ page }) => page.locator("main select").filter({ hasText: TOPIC }),
      save: ({ page, t }) => page.getByRole("button", { name: t("Lưu và về khóa học", "Save & return to course") }).first(),
      draft: ({ page, t }) => page.getByRole("button", { name: t("Lưu bản nháp", "Save as draft") }).first(),
      change: ({ page, t }) => page.getByRole("link", { name: t("Đổi loại khác", "Switch type") }).or(page.getByRole("button", { name: t("Đổi loại khác", "Switch type") })),
    },
  },
  {
    id: "course-content-4",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId(COURSE)}`,
    prepare: async (ctx) => {
      const sec = section(ctx);
      const row = sec.locator(".divide-y > div").filter({ hasText: HIDDEN_LESSON });
      await row.scrollIntoViewIfNeeded();
      await ctx.page.evaluate(() => window.scrollBy(0, 160));
      await row.locator("button[aria-haspopup=menu]").click();
    },
    regions: {
      handle: (ctx) => section(ctx).getByRole("button", { name: ctx.t(`Sắp xếp “${HIDDEN_LESSON}`, `Reorder “${HIDDEN_LESSON}`) }),
      hidden: (ctx) =>
        section(ctx).locator(".divide-y > div").filter({ hasText: HIDDEN_LESSON }).locator(`span[title="${ctx.t("Ẩn với học viên", "Hidden from students")}"]`),
      show: ({ page, t }) => page.getByRole("menuitem", { name: t("Hiện với học viên", "Show to students") }),
      move: ({ page, t }) => page.getByRole("menuitem", { name: t("Chuyển lên trên", "Move up") }),
      trash: ({ page, t }) => page.getByRole("menuitem", { name: t("Xóa", "Delete"), exact: true }),
    },
  },
  {
    id: "course-content-5",
    account: "gv1",
    path: async (ctx) => {
      const { id, lesson } = await content(ctx);
      return `/teacher/content/courses/${id}/lessons/${lesson(FOLDER_LESSON).id}`;
    },
    regions: {
      edit: ({ page, t }) => page.getByRole("link", { name: t("Chỉnh sửa", "Edit") }).first(),
      file: ({ page }) => page.locator("main tbody tr").first().locator("td").first(),
      preview: ({ page, t }) => page.locator(`main tbody tr button[title="${t("Xem", "Preview")}"]`).first(),
      all: ({ page, t }) => page.getByRole("button", { name: t("Tải tất cả", "Download all") }),
      back: ({ page, t }) => page.getByRole("link", { name: t("Về khóa học", "Back to course") }).first(),
    },
  },

  // ───────────── question-bank ─────────────
  {
    id: "question-bank-1",
    account: "gv1",
    path: "/teacher/question-bank",
    regions: {
      sets: ({ page, t }) => page.getByRole("button", { name: t("Tạo bộ câu hỏi", "New question set") }),
      filters: ({ page, t }) => page.getByRole("button", { name: t("Chưa phân bộ", "Unfiled") }).first().locator("..").locator(".."),
      create: ({ page, t }) => page.getByRole("button", { name: t("Tạo câu hỏi", "New question") }).first(),
      search: ({ page, t }) => page.getByLabel(t("Tìm câu hỏi theo nội dung", "Search questions by content")),
      type: ({ page, t }) => page.getByLabel(t("Lọc theo loại câu hỏi", "Filter by question type")),
      actions: ({ page, t }) => page.getByRole("button", { name: t("Sửa câu hỏi", "Edit question") }).first().locator(".."),
    },
  },
  {
    id: "question-bank-2",
    account: "gv1",
    path: "/teacher/question-bank",
    viewport: { width: 1440, height: 1240 },
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Tạo câu hỏi", "New question") }).first().click();
      const d = dialog(page);
      await d.locator("textarea").first().fill(t("Nghiệm của phương trình $x^2 - 5x + 6 = 0$ là gì?", "What are the roots of $x^2 - 5x + 6 = 0$?"));
      await d.locator("input[type=checkbox]").first().check();
      await d.locator("select").first().selectOption("MULTIPLE");
      await d.getByRole("button", { name: t("Thêm lựa chọn", "Add choice") }).click();
      const choices = d.locator("fieldset input:not([type=radio]):not([type=checkbox])");
      await choices.nth(0).fill("$x = 2$");
      await choices.nth(1).fill("$x = 3$");
      await choices.nth(2).fill("$x = -6$");
      await d.locator("fieldset input[type=checkbox]").nth(1).check();
    },
    clip: ({ page }) => dialog(page),
    regions: {
      content: ({ page }) => dialog(page).locator("textarea").first(),
      markdown: ({ page }) => dialog(page).locator("input[type=checkbox]").first().locator(".."),
      preview: ({ page, t }) => dialog(page).getByText(t("Xem trước", "Preview"), { exact: true }).locator(".."),
      type: ({ page }) => dialog(page).locator("select").first(),
      set: ({ page }) => dialog(page).locator("select").nth(1),
      choices: ({ page }) => dialog(page).locator("fieldset"),
      objective: ({ page }) => dialog(page).locator("select").last(),
    },
  },

  // ───────────── ai-teaching-plan ─────────────
  {
    id: "ai-teaching-plan-1",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId("TTNT26C")}/teaching-plan`,
    prepare: async ({ page, t }) => {
      const form = page.locator("main fieldset").first();
      await form.locator("input").nth(2).fill(t("Học viên năm 3 ngành Công nghệ thông tin", "Third-year IT students"));
      await form.locator("textarea").nth(1).fill(t("Giải thích và vận dụng các thuật toán tìm kiếm, xây dựng mô hình học máy cơ bản.", "Explain and apply search algorithms, and build basic machine learning models."));
      await form.locator("textarea").nth(2).fill(t("Tác tử thông minh\nTìm kiếm mù và có thông tin\nHọc máy cơ bản\nMạng nơ-ron", "Intelligent agents\nUninformed and informed search\nMachine learning basics\nNeural networks"));
      await form.locator("textarea").nth(3).fill(t(
        "Tuần 1–2: Giới thiệu AI, tác tử thông minh.\nTuần 3–5: Tìm kiếm BFS, DFS, A*; bài tập lập trình.\nTuần 6–9: Học máy có giám sát, đánh giá mô hình.\nTuần 10–12: Mạng nơ-ron; kiểm tra cuối kỳ.",
        "Weeks 1–2: Intro to AI, intelligent agents.\nWeeks 3–5: BFS, DFS, A* search; programming exercise.\nWeeks 6–9: Supervised learning, model evaluation.\nWeeks 10–12: Neural networks; final quiz.",
      ));
    },
    clip: ({ page }) => page.locator("main fieldset").first(),
    regions: {
      name: ({ page }) => page.locator("main fieldset input").nth(0),
      count: ({ page }) => page.locator("main fieldset input").nth(1),
      objectives: ({ page }) => page.locator("main fieldset textarea").nth(1),
      topics: ({ page }) => page.locator("main fieldset textarea").nth(2),
      syllabus: ({ page }) => page.locator("main fieldset textarea").nth(3),
      ai: ({ page, t }) => page.getByRole("button", { name: t("Gợi ý bằng AI", "Suggest with AI") }),
      manual: ({ page, t }) => page.getByRole("button", { name: t("Tự lên khung", "Build manually") }),
      quota: ({ page, t }) => page.locator("main fieldset").getByText(t("lượt AI hôm nay", "AI requests left today"), { exact: false }),
    },
  },
  {
    id: "ai-teaching-plan-2",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId("TTNT26C")}/teaching-plan`,
    prepare: async ({ page, t }) => {
      // "Tự lên khung" chỉ tạo bản xem trước trên trình duyệt — chưa lưu gì vào khóa học
      const form = page.locator("main fieldset").first();
      await form.locator("textarea").nth(1).fill(t("Giải thích các thuật toán tìm kiếm cơ bản.", "Explain basic search algorithms."));
      await form.locator("textarea").nth(2).fill(t("Tìm kiếm\nHọc máy", "Search\nMachine learning"));
      await form.locator("textarea").nth(3).fill(t("Tuần 1: Giới thiệu. Tuần 2: Tìm kiếm mù. Tuần 3: Tìm kiếm có thông tin.", "Week 1: Introduction. Week 2: Uninformed search. Week 3: Informed search."));
      await page.getByRole("button", { name: t("Tự lên khung", "Build manually") }).click();
      await page.locator("main fieldset").nth(1).scrollIntoViewIfNeeded();
    },
    clip: ({ page }) => page.locator("main fieldset").nth(1),
    regions: {
      order: ({ page, t }) => page.locator("main fieldset").nth(1).getByRole("button", { name: t("Xóa chủ đề", "Remove topic") }).locator(".."),
      title: ({ page }) => page.locator("main fieldset").nth(1).locator("input").first(),
      kind: ({ page }) => page.locator("main fieldset").nth(1).locator("tbody tr td").first(),
      edit: ({ page, t }) => page.locator("main fieldset").nth(1).locator("tbody").getByRole("button", { name: t("Chỉnh sửa", "Edit") }),
      status: ({ page }) => page.locator("main fieldset").nth(1).locator("tbody tr td").nth(2),
      move: ({ page }) => page.locator("main fieldset").nth(1).locator("tbody select"),
      add: ({ page, t }) => page.locator("main fieldset").nth(1).getByRole("button", { name: t("Bài tập", "Assignment"), exact: true }).locator(".."),
    },
  },
  {
    id: "ai-teaching-plan-3",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId("TTNT26C")}/teaching-plan`,
    prepare: async ({ page, t }) => {
      const form = page.locator("main fieldset").first();
      await form.locator("textarea").nth(1).fill(t("Giải thích các thuật toán tìm kiếm cơ bản.", "Explain basic search algorithms."));
      await form.locator("textarea").nth(2).fill(t("Tìm kiếm\nHọc máy", "Search\nMachine learning"));
      await form.locator("textarea").nth(3).fill(t("Tuần 1: Giới thiệu. Tuần 2: Tìm kiếm mù. Tuần 3: Tìm kiếm có thông tin.", "Week 1: Introduction. Week 2: Uninformed search. Week 3: Informed search."));
      await page.getByRole("button", { name: t("Tự lên khung", "Build manually") }).click();
      await page.getByRole("button", { name: t("Áp dụng vào khóa học", "Apply to course") }).scrollIntoViewIfNeeded();
    },
    clip: ({ page, t }) => page.getByRole("button", { name: t("Áp dụng vào khóa học", "Apply to course") }).locator("xpath=ancestor::section[1]"),
    regions: {
      addTopic: ({ page, t }) => page.getByRole("button", { name: t("Thêm chủ đề", "Add topic"), exact: true }).last(),
      issues: ({ page, t }) => page.getByText(t("mục cần bổ sung trước khi áp dụng", "still need details before applying"), { exact: false }).locator(".."),
      apply: ({ page, t }) => page.getByRole("button", { name: t("Áp dụng vào khóa học", "Apply to course") }),
    },
  },

  // ───────────── ai-objectives-questions ─────────────
  {
    id: "ai-objectives-questions-1",
    account: "gv1",
    path: async ({ courseId }) => `/teacher/content/courses/${await courseId(COURSE)}`,
    prepare: async (ctx) => {
      const { page, t } = ctx;
      const sec = section(ctx);
      await sec.scrollIntoViewIfNeeded();
      await sec.getByRole("button", { name: t("Thêm mục tiêu", "Add objectives") }).click();
      const d = dialog(page);
      await d.getByRole("button", { name: t("Thêm mục tiêu", "Add objectives") }).click();
      await d.locator("textarea").first().fill(t("Vận dụng các thẻ HTML ngữ nghĩa để xây dựng bố cục trang web", "Apply semantic HTML tags to build a web page layout"));
      await d.locator("select").first().selectOption("APPLY");
    },
    clip: ({ page }) => dialog(page),
    regions: {
      ai: ({ page, t }) => dialog(page).getByText(t("Gợi ý bằng AI từ bài học", "AI suggestions from lesson content")),
      quota: ({ page, t }) => dialog(page).getByText(t("lượt AI hôm nay", "AI requests left today"), { exact: false }),
      suggest: ({ page, t }) => dialog(page).getByRole("button", { name: t("Gợi ý", "Suggest"), exact: true }),
      text: ({ page }) => dialog(page).locator("textarea").first(),
      bloom: ({ page }) => dialog(page).locator("select").first(),
      add: ({ page, t }) => dialog(page).getByRole("button", { name: t("Thêm mục tiêu", "Add objectives") }),
      save: ({ page, t }) => dialog(page).getByRole("button", { name: t("Lưu mục tiêu", "Save objectives") }),
    },
  },
  {
    id: "ai-objectives-questions-2",
    account: "gv1",
    path: async (ctx) => {
      const { id, lesson } = await content(ctx);
      return `/teacher/question-bank?generate=${lesson(AI_LESSON).id}&course=${id}`;
    },
    clip: ({ page }) => dialog(page),
    regions: {
      course: ({ page }) => dialog(page).locator("select").nth(0),
      lesson: ({ page }) => dialog(page).locator("select").nth(1),
      count: ({ page, t }) => dialog(page).getByLabel(t("Giảm số câu", "Decrease count")).locator(".."),
      type: ({ page, t }) => dialog(page).getByRole("button", { name: t("Kết hợp", "Mixed") }).locator(".."),
      quota: ({ page, t }) => dialog(page).getByText(t("lượt AI hôm nay", "AI requests left today"), { exact: false }),
      submit: ({ page, t }) => dialog(page).getByRole("button", { name: t("Sinh câu hỏi", "Generate") }),
    },
  },
  {
    id: "ai-objectives-questions-3",
    account: "gv1",
    path: "/teacher/question-bank",
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Chờ duyệt", "Pending review") }).first().click();
    },
    regions: {
      pending: ({ page, t }) => page.getByRole("button", { name: t("Chờ duyệt", "Pending review") }).first(),
      target: ({ page, t }) => page.locator("main label").filter({ hasText: t("Lưu vào", "Save to") }).first(),
      objective: ({ page, t }) => page.locator("main label").filter({ has: page.getByText(t("Mục tiêu", "Objective"), { exact: true }) }).first(),
      discard: ({ page, t }) => page.getByRole("button", { name: t("Bỏ", "Discard"), exact: true }).first(),
      edit: ({ page, t }) => page.getByRole("button", { name: t("Sửa", "Edit"), exact: true }).first(),
      approve: ({ page, t }) => page.getByRole("button", { name: t("Duyệt", "Approve"), exact: true }).first(),
    },
  },
];

export default shots;
