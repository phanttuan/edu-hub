// Ảnh minh họa cụm "Bài tập, kiểm tra & điểm số" — xem cách khai báo ở scripts/capture-guide.mjs
// Chỉ mở trang / hộp thoại / tab và gõ vào ô nhập; không bấm nút lưu, chấm, công bố, xuất hay xóa.
const COURSE = "WEBT26A";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Một dòng Field (nhãn bên trái + ô nhập) của form soạn bài tập / đề kiểm tra */
const field = (page, label) =>
  page
    .locator("main form label.pt-2")
    .filter({ hasText: new RegExp(`^${escapeRe(label)}\\s*\\*?$`) })
    .locator("..");
/** Hộp thoại đang mở (bỏ qua ngăn kéo mục lục khóa học cũng mang role="dialog", nằm ngoài màn hình) */
const dlg = (page) => page.getByRole("dialog").last();
const button = (page, name, exact = true) => page.getByRole("button", { name, exact });

/** Chờ trang khóa học và lưới sổ điểm tải xong (tránh chụp khung xương đang tải) */
async function waitGradebook(page) {
  await page.getByRole("tablist").first().waitFor();
  await page.locator("[aria-label][role=grid], table, [role=grid]").first().waitFor({ timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(800);
}
const coursePath = async ({ courseId }) => `/teacher/content/courses/${await courseId(COURSE)}`;
/** Mã bài tập / đề kiểm tra tra theo tiêu đề trong bộ dữ liệu kiểm thử */
async function activityId(ctx, kind, match) {
  const id = await ctx.courseId(COURSE);
  const list = await ctx.api(`/courses/${id}/${kind}`);
  const found = list.find(match);
  if (!found) throw new Error(`Không tìm thấy ${kind} phù hợp trong ${COURSE}`);
  return found.id;
}
async function firstModuleId(ctx) {
  const id = await ctx.courseId(COURSE);
  const list = await ctx.api(`/courses/${id}/assignments`);
  // Chủ đề tuần 1 (chủ đề hiển thị bình thường) để ảnh không mang tên một chủ đề đang ẩn
  return (list.find((a) => a.title.startsWith("Bài tập 1:")) ?? list[0]).moduleId;
}
const lateAssignment = (a) => a.title.startsWith("Bài tập 3:");
const unreleasedAssignment = (a) => a.status === "PUBLISHED" && a.manualGradeRelease && !a.gradesReleasedAt;
const latestQuiz = (q) => q.title.startsWith("Kiểm tra JavaScript");
const flaggedQuiz = (q) => q.title.startsWith("Kiểm tra giữa kỳ");

const shots = [
  // ───────────── Tạo bài tập ─────────────
  {
    id: "create-assignment-1",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}/lessons/new?section=${await firstModuleId(ctx)}`,
    regions: {
      tabs: ({ page, t }) => button(page, t("Hoạt động", "Activities")).locator(".."),
      assign: ({ page, t }) => button(page, t("Bài tập", "Assignment")).locator(".."),
      quiz: ({ page, t }) => button(page, t("Đề kiểm tra", "Quiz")).locator(".."),
      details: ({ page, t }) => button(page, t("Bài tập", "Assignment")).locator("..").getByRole("button", { name: t("Chi tiết", "Details") }),
    },
  },
  {
    id: "create-assignment-2",
    account: "gv1",
    viewport: { width: 1440, height: 1700 },
    path: async (ctx) => `${await coursePath(ctx)}/lessons/new?section=${await firstModuleId(ctx)}&type=ASSIGNMENT`,
    prepare: async ({ page, t }) => {
      await page.getByRole("checkbox", { name: new RegExp(`^${t("Cho phép nộp sau hạn", "Accept late submissions")}`) }).check();
    },
    clip: ({ page }) => page.locator("main form"),
    regions: {
      title: ({ page, t }) => field(page, t("Tên bài tập", "Assignment title")),
      maxScore: ({ page, t }) => field(page, t("Điểm tối đa", "Max score")),
      window: ({ page, t }) => field(page, t("Thời gian nhận bài", "Submission window")),
      types: ({ page, t }) => field(page, t("Hình thức nộp", "Submission types")),
      late: ({ page, t }) => field(page, t("Nộp trễ", "Late work")),
      release: ({ page, t }) => field(page, t("Công bố điểm", "Grade release")),
      save: ({ page }) => page.locator("main form button[type=submit]").locator(".."),
    },
  },
  {
    id: "create-assignment-3",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}/assignments/${await activityId(ctx, "assignments", lateAssignment)}`,
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Gia hạn riêng", "Extend deadline") }).first().click();
    },
    clip: ({ page }) => dlg(page),
    regions: {
      general: ({ page, t }) => dlg(page).getByText(t("Hạn chung:", "General due date:")),
      due: ({ page, t }) => dlg(page).getByText(t("Hạn nộp riêng", "Personal due date"), { exact: true }).locator(".."),
      cutoff: ({ page, t }) => dlg(page).getByText(t("Hạn chót nộp trễ riêng", "Personal late cutoff"), { exact: true }).locator(".."),
      save: ({ page, t }) => dlg(page).getByRole("button", { name: t("Lưu hạn riêng", "Save deadline") }),
    },
  },

  // ───────────── Chấm bài nộp ─────────────
  {
    id: "grade-submissions-1",
    account: "gv1",
    path: "/teacher/grading",
    prepare: async ({ page }) => {
      await page.locator("main button[aria-expanded]").first().click();
    },
    regions: {
      menu: ({ page }) => page.locator("aside a[href='/teacher/grading']"),
      search: ({ page }) => page.locator("header input").first(),
      course: ({ page }) => page.locator("main select").first().locator(".."),
      badges: ({ page }) => page.locator("main li").first().locator("span.flex.shrink-0").first(),
      list: ({ page }) => page.locator("main li ul").first(),
    },
  },
  {
    id: "grade-submissions-2",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}/assignments/${await activityId(ctx, "assignments", unreleasedAssignment)}`,
    regions: {
      release: ({ page, t }) => button(page, t("Công bố điểm", "Release grades")),
      zip: ({ page, t }) => button(page, t("Tải tất cả (.zip)", "Download all (.zip)")),
      tiles: ({ page, t }) => page.locator("main").getByText(t("Học viên", "Students"), { exact: true }).first().locator("../.."),
      filters: ({ page, t }) => page.getByRole("group", { name: t("Lọc bài nộp", "Filter submissions") }),
      grade: ({ page, t }) => page.getByRole("button", { name: t("Sửa điểm", "Edit grade") }).first(),
      score: ({ page, t }) => page.locator(`main button[title="${t("Xem lịch sử điểm", "View grade history")}"]`).first(),
    },
  },
  {
    id: "grade-submissions-3",
    account: "gv1",
    viewport: { width: 1440, height: 1100 },
    path: async (ctx) => {
      const aid = await activityId(ctx, "assignments", lateAssignment);
      const cid = await ctx.courseId(COURSE);
      const pick = async (filter) =>
        (await ctx.api(`/courses/${cid}/assignments/${aid}/submissions?filter=${filter}&limit=20`)).items.find((r) => r.submission)?.submission.id;
      const sid = (await pick("ungraded")) ?? (await pick("all"));
      return `/teacher/content/courses/${cid}/assignments/${aid}/submissions/${sid}`;
    },
    regions: {
      nav: ({ page, t }) => button(page, t("Bài sau", "Next")).locator(".."),
      work: ({ page, t }) => page.locator("main").getByText(t("Bài làm văn bản", "Online text"), { exact: true }).first(),
      score: ({ page }) => page.locator("main aside input[type=number]"),
      quick: ({ page }) => page.locator("main aside button[title^='100%']").locator(".."),
      feedback: ({ page, t }) => page.locator("main aside").getByText(t("Nhận xét", "Feedback"), { exact: true }).first(),
      history: ({ page, t }) => button(page, t("Lịch sử điểm", "Grade history")),
      save: ({ page, t }) => button(page, t("Lưu điểm", "Save grade")).or(button(page, t("Lưu thay đổi", "Save changes"))),
      next: ({ page, t }) => button(page, t("Lưu & chấm bài tiếp", "Save & grade next")),
    },
  },

  // ───────────── Tạo đề kiểm tra ─────────────
  {
    id: "create-quiz-1",
    account: "gv1",
    viewport: { width: 1440, height: 2000 },
    path: async (ctx) => `${await coursePath(ctx)}/lessons/new?section=${await firstModuleId(ctx)}&type=QUIZ`,
    prepare: async ({ page }) => {
      await page.locator("main form input[type=number]").nth(1).fill("2");
    },
    clip: ({ page }) => page.locator("main form"),
    regions: {
      tabs: ({ page }) => page.locator("main form [role=tablist]"),
      title: ({ page, t }) => field(page, t("Tên đề kiểm tra", "Quiz title")),
      window: ({ page, t }) => field(page, t("Thời gian mở / đóng", "Open / close window")),
      duration: ({ page, t }) => field(page, t("Thời lượng (phút)", "Time limit (minutes)")),
      attempts: ({ page, t }) => field(page, t("Số lượt tối đa", "Max attempts")),
      grading: ({ page, t }) => field(page, t("Cách tính điểm", "Grading method")),
      shuffle: ({ page, t }) => field(page, t("Ngẫu nhiên hóa", "Shuffle options")),
      review: ({ page, t }) => field(page, t("Chấm điểm", "Grading")),
    },
  },
  {
    id: "create-quiz-2",
    account: "gv1",
    viewport: { width: 1440, height: 1500 },
    path: async (ctx) => `${await coursePath(ctx)}/lessons/new?section=${await firstModuleId(ctx)}&type=QUIZ`,
    prepare: async ({ page, t }) => {
      await page.locator("main form [role=tab]").nth(1).click();
      // Thêm câu vào đề chỉ đổi trạng thái của form (chưa lưu gì lên máy chủ)
      await button(page, t("Thêm vào đề", "Add to quiz")).first().click();
    },
    clip: ({ page }) => page.locator("main form"),
    regions: {
      chosen: ({ page, t }) => page.locator("main form").getByText(t("Câu hỏi trong đề", "Quiz questions")).locator(".."),
      create: ({ page, t }) => button(page, t("Tạo câu hỏi mới", "New question"), false),
      points: ({ page }) => page.locator("main form input[type=number]").first(),
      set: ({ page, t }) => page.locator(`main form select[aria-label="${t("Bộ câu hỏi", "Question set")}"]`),
      search: ({ page, t }) => page.locator(`main form input[aria-label="${t("Tìm nội dung câu hỏi...", "Search question text...")}"]`),
      add: ({ page, t }) => button(page, t("Thêm vào đề", "Add to quiz")).first(),
      publish: ({ page }) => page.locator("main form button[type=submit]").locator(".."),
    },
  },
  {
    id: "create-quiz-3",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}/quizzes/${await activityId(ctx, "quizzes", latestQuiz)}`,
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Quản lý", "Manage") }).first().click();
    },
    clip: ({ page }) => dlg(page),
    regions: {
      attempts: ({ page, t }) => dlg(page).getByLabel(t("Thêm lượt", "Extra attempts")),
      minutes: ({ page, t }) => dlg(page).getByLabel(t("Thêm phút", "Extra minutes")),
      due: ({ page, t }) => dlg(page).getByText(t("Hạn riêng", "Personal close time"), { exact: true }).locator(".."),
      history: ({ page }) => dlg(page).locator("ul"),
      save: ({ page, t }) => dlg(page).getByRole("button", { name: t("Lưu ngoại lệ", "Save override") }),
    },
  },

  // ───────────── Kết quả & phân tích đề ─────────────
  {
    id: "quiz-analysis-1",
    account: "gv1",
    viewport: { width: 1440, height: 1160 },
    path: async (ctx) => `${await coursePath(ctx)}/quizzes/${await activityId(ctx, "quizzes", latestQuiz)}`,
    regions: {
      analyze: ({ page, t }) => page.getByRole("link", { name: t("Phân tích đề", "Item analysis") }).or(button(page, t("Phân tích đề", "Item analysis"))),
      tiles: ({ page, t }) => page.locator("main").getByText(t("Điểm TB", "Avg score"), { exact: true }).locator("../.."),
      filters: ({ page, t }) => page.getByRole("group", { name: t("Lọc học viên theo trạng thái làm bài", "Filter students by attempt status") }),
      attempt: ({ page, t }) => page.locator(`main button[title^="${t("Lượt 1", "Attempt 1")}"]`).first(),
      manage: ({ page, t }) => page.getByRole("button", { name: t("Quản lý", "Manage") }).first(),
      regrade: ({ page, t }) => page.locator(`main button[title^="${t("Chấm lại câu", "Regrade question")}"]`).first(),
    },
  },
  {
    id: "quiz-analysis-2",
    account: "gv1",
    viewport: { width: 1440, height: 1320 },
    path: async (ctx) => `${await coursePath(ctx)}/quizzes/${await activityId(ctx, "quizzes", flaggedQuiz)}/analysis`,
    regions: {
      tiles: ({ page, t }) => page.locator("main").getByText(t("Câu cần xem lại", "Flagged items"), { exact: true }).locator("../.."),
      reliability: ({ page }) => page.locator("section[aria-labelledby='quiz-reliability-heading']"),
      distribution: ({ page }) => page.locator("section[aria-labelledby='quiz-distribution-heading']"),
      ai: ({ page, t }) => button(page, t("Nhận gợi ý AI", "Get AI advice")).or(button(page, t("Cập nhật gợi ý", "Refresh advice"))),
      filter: ({ page, t }) => page.getByRole("group", { name: t("Lọc câu hỏi", "Filter questions") }),
      metrics: ({ page, t }) => page.locator("main").getByText(t("Làm đúng", "Correct rate"), { exact: true }).filter({ visible: true }).first().locator("../.."),
    },
  },
  {
    id: "quiz-analysis-3",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}/quizzes/${await activityId(ctx, "quizzes", latestQuiz)}`,
    prepare: async ({ page, t }) => {
      await page.locator(`main button[title^="${t("Lượt 1", "Attempt 1")}"]`).first().click();
      await page.waitForURL(/\/attempts\//);
    },
    regions: {
      hero: ({ page }) => page.locator("main h1, h1").first(),
      question: ({ page }) => page.locator("main section[id^='q-']").first(),
      pick: ({ page, t }) => page.locator("main").getByText(t("Học viên chọn", "Student's pick"), { exact: true }).first(),
      summary: ({ page, t }) => page.getByText(t("Tổng kết", "Summary"), { exact: true }).first(),
      back: ({ page, t }) => page.getByRole("link", { name: t("Về bảng kết quả", "Back to results") }).or(button(page, t("Về bảng kết quả", "Back to results"), false)),
    },
  },

  // ───────────── Sổ điểm ─────────────
  {
    id: "gradebook-1",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}?tab=grades`,
    prepare: async ({ page }) => {
      await waitGradebook(page);
    },
    regions: {
      tab: ({ page, t }) => page.getByRole("tab", { name: t("Sổ điểm", "Gradebook") }),
      filters: ({ page, t }) => page.locator(`select[aria-label="${t("Lọc nhóm đầu điểm", "Filter grade categories")}"]`),
      config: ({ page, t }) => button(page, t("Cách tính điểm", "Grading setup")),
      export: ({ page, t }) => button(page, t("Xuất Excel", "Export Excel")).locator(".."),
      fillZero: ({ page, t }) => page.getByRole("button", { name: t("Cho 0 bài thiếu", "Zero missing") }).first(),
      cell: ({ page, t }) => page.locator(`[aria-label^="${t("Nhận xét và lịch sử", "Feedback and history")}"]`).first().locator(".."),
      final: ({ page, t }) => page.getByText(t("∑ Điểm tổng kết", "∑ Final score"), { exact: true }),
    },
  },
  {
    id: "gradebook-2",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}?tab=grades`,
    prepare: async ({ page, t }) => {
      await waitGradebook(page);
      await button(page, t("Cách tính điểm", "Grading setup")).click();
    },
    clip: ({ page }) => dlg(page),
    regions: {
      presets: ({ page, t }) => dlg(page).getByText(t("Chọn nhanh:", "Presets:")).locator(".."),
      weights: ({ page, t }) => dlg(page).getByText(t("Bài tập (%)", "Assignments (%)")).locator("../.."),
      total: ({ page, t }) => dlg(page).getByText(t("Tổng trọng số", "Total weight")).locator("../.."),
      aggregation: ({ page }) => dlg(page).locator("select"),
      missing: ({ page }) => dlg(page).locator("input[type=checkbox]").locator(".."),
      save: ({ page, t }) => dlg(page).getByRole("button", { name: t("Lưu cấu hình", "Save settings") }),
    },
  },
  {
    id: "gradebook-3",
    account: "gv1",
    path: async (ctx) => `${await coursePath(ctx)}?tab=grades`,
    prepare: async ({ page, t }) => {
      await waitGradebook(page);
      await page.locator(`[aria-label^="${t("Nhận xét và lịch sử", "Feedback and history")}"]`).first().click();
    },
    clip: ({ page }) => dlg(page),
    regions: {
      current: ({ page, t }) => dlg(page).getByText(t("Điểm hiện tại", "Current score")).locator(".."),
      score: ({ page }) => dlg(page).locator("input").first(),
      feedback: ({ page }) => dlg(page).locator("textarea"),
      reason: ({ page }) => dlg(page).locator("input").nth(1),
      history: ({ page, t }) => dlg(page).getByText(t("Lịch sử điểm", "Grade history")).locator(".."),
      remove: ({ page, t }) => dlg(page).getByRole("button", { name: t("Xóa điểm", "Delete grade") }),
      save: ({ page, t }) => dlg(page).getByRole("button", { name: t("Lưu điểm", "Save grade") }),
    },
  },
];

export default shots;
