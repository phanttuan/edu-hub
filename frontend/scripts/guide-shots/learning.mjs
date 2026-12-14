// Ảnh minh họa cụm "Học tập" (học viên) — xem cách khai báo ở scripts/capture-guide.mjs
// Học viên không thấy mã khóa học (courseCode bị ẩn) → tìm khóa học theo TÊN trong bộ dữ liệu kiểm thử.
// Chỉ mở trang / hộp thoại, KHÔNG bấm nút lưu, nộp, tham gia, rời khóa hay bắt đầu lượt làm bài.
const WEB = "Phát triển ứng dụng Web"; // WEBT26A

async function webId(ctx) {
  const data = await ctx.api("/courses?limit=100");
  const course = (data.items ?? data).find((c) => c.name === WEB);
  if (!course) throw new Error(`Không tìm thấy khóa học ${WEB}`);
  return course.id;
}
const coursePath = async (ctx) => `/student/content/courses/${await webId(ctx)}`;

async function lessonPath(ctx, title) {
  const cid = await webId(ctx);
  const content = await ctx.api(`/courses/${cid}/content`);
  const lesson = content.modules.flatMap((m) => m.lessons).find((l) => l.title === title);
  if (!lesson) throw new Error(`Không tìm thấy học liệu ${title}`);
  return `/student/content/courses/${cid}/lessons/${lesson.id}`;
}
async function activityId(ctx, cid, kind, prefix) {
  const list = await ctx.api(`/courses/${cid}/${kind}`);
  const item = (list.items ?? list).find((x) => x.title.startsWith(prefix));
  if (!item) throw new Error(`Không tìm thấy ${kind} ${prefix}`);
  return item.id;
}
async function assignmentPath(ctx, prefix, suffix = "") {
  const cid = await webId(ctx);
  return `/student/content/courses/${cid}/assignments/${await activityId(ctx, cid, "assignments", prefix)}${suffix}`;
}
async function quizPath(ctx, prefix) {
  const cid = await webId(ctx);
  return `/student/content/courses/${cid}/quizzes/${await activityId(ctx, cid, "quizzes", prefix)}`;
}

const hero = (page) => page.locator("div.rounded-3xl").filter({ has: page.locator("h1") }).first();
const heroStats = (page) => hero(page).locator("h1 + div");
const heroStatus = (page) => hero(page).locator("div.text-right").last();
/** Thẻ (Card) có tiêu đề h2 đúng bằng chuỗi */
const card = (page, title) => page.locator("main section").filter({ has: page.getByRole("heading", { name: title, exact: true }) }).last();
/** Một dòng "nhãn — giá trị" trong thẻ trạng thái nộp bài */
const statusRow = (page, label) => page.locator("main div.grid").filter({ has: page.getByText(label, { exact: true }) }).last();
const moduleSection = (page, title) => page.locator("section[id^='module-section-']").filter({ hasText: title }).first();
const itemRow = (scope, page, title) => scope.locator("div.group").filter({ has: page.getByRole("link", { name: title, exact: true }) }).first();

const shots = [
  // ---------- join-course ----------
  {
    id: "join-course-1",
    account: "hv.moi",
    path: "/student/content",
    regions: {
      menu: ({ page }) => page.locator("aside a[href='/student/content']"),
      join: ({ page, t }) => page.locator("main").getByRole("button", { name: t("Tham gia khóa học", "Join course") }),
      empty: ({ page, t }) => page.getByRole("button", { name: t("Tham gia bằng mã", "Join with code") }),
    },
  },
  {
    id: "join-course-2",
    account: "hv.moi",
    path: "/student/content",
    prepare: async ({ page, t }) => {
      await page.locator("main").getByRole("button", { name: t("Tham gia khóa học", "Join course") }).first().click();
      await page.locator("#course-code-input").fill("WEBT26A");
    },
    clip: ({ page }) => page.getByRole("dialog"),
    regions: {
      hint: ({ page }) => page.getByRole("dialog").locator("p").first(),
      code: ({ page }) => page.locator("#course-code-input"),
      format: ({ page, t }) =>
        page.getByRole("dialog").getByText(t("Không phân biệt hoa thường và không chứa khoảng trắng.", "Case-insensitive, no spaces.")),
      submit: ({ page }) => page.getByRole("dialog").locator("button[type=submit]"),
      cancel: ({ page, t }) => page.getByRole("dialog").getByRole("button", { name: t("Hủy", "Cancel"), exact: true }),
    },
  },
  {
    id: "join-course-3",
    account: "hv001",
    path: coursePath,
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Rời khóa học", "Leave course") }).click();
    },
    clip: ({ page }) => page.getByRole("alertdialog").last(),
    regions: {
      message: ({ page }) => page.getByRole("alertdialog").last().locator("h2 + *"),
      confirm: ({ page }) => page.getByRole("alertdialog").last().locator("button").last(),
      cancel: ({ page, t }) => page.getByRole("alertdialog").last().getByRole("button", { name: t("Hủy", "Cancel"), exact: true }),
    },
  },

  // ---------- study-materials ----------
  {
    id: "study-materials-1",
    account: "hv001",
    path: coursePath,
    regions: {
      outline: ({ page, t }) => page.getByRole("button", { name: t("Mở mục lục khóa học", "Open course outline") }),
      search: ({ page }) => page.locator("header input").first(),
      progress: ({ page, t }) => page.getByText(t("Tiến độ:", "Progress:"), { exact: true }).locator(".."),
      stats: ({ page }) => heroStats(page),
      tabs: ({ page }) => page.getByRole("tablist"),
      leave: ({ page, t }) => page.getByRole("button", { name: t("Rời khóa học", "Leave course") }),
    },
  },
  {
    id: "study-materials-2",
    account: "hv001",
    path: coursePath,
    viewport: { width: 1440, height: 1000 },
    prepare: async ({ page }) => {
      const section = moduleSection(page, "Tuần 1–2: HTML & CSS nền tảng");
      await section.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 84));
    },
    clip: ({ page }) => moduleSection(page, "Tuần 1–2: HTML & CSS nền tảng"),
    regions: {
      page: ({ page }) => itemRow(moduleSection(page, "Tuần 1–2"), page, "Cấu trúc tài liệu HTML").getByRole("link").first(),
      file: ({ page }) => itemRow(moduleSection(page, "Tuần 1–2"), page, "Slide bài giảng HTML5").getByRole("link").first(),
      folder: ({ page }) => itemRow(moduleSection(page, "Tuần 1–2"), page, "Mã nguồn ví dụ tuần 1–2").getByRole("link").first(),
      link: ({ page }) => itemRow(moduleSection(page, "Tuần 1–2"), page, "MDN – Danh mục thẻ HTML").locator("a[target=_blank]"),
      markDone: ({ page }) => itemRow(moduleSection(page, "Tuần 1–2"), page, "Slide bài giảng HTML5").locator("button[aria-pressed]"),
      done: ({ page }) => itemRow(moduleSection(page, "Tuần 1–2"), page, "Cấu trúc tài liệu HTML").locator("button[aria-pressed=true]"),
      activity: ({ page }) =>
        itemRow(moduleSection(page, "Tuần 1–2"), page, "Kiểm tra 15 phút: HTML").locator("span.rounded-full").last(),
    },
  },
  {
    id: "study-materials-3",
    account: "hv001",
    path: (ctx) => lessonPath(ctx, "Mã nguồn ví dụ tuần 1–2"),
    regions: {
      stats: ({ page }) => heroStats(page),
      complete: ({ page }) => hero(page).locator("button").last(),
      status: ({ page }) => heroStatus(page),
      preview: ({ page }) => page.locator("main table tbody tr").first().locator("td").last().locator("button, a").first(),
      download: ({ page }) => page.locator("main table tbody tr").first().locator("td").last().locator("button, a").last(),
      downloadAll: ({ page, t }) => page.getByRole("button", { name: t("Tải tất cả", "Download all") }),
      next: ({ page, t }) => page.locator("main a").filter({ hasText: t("Hoạt động tiếp theo", "Next activity") }),
    },
  },

  // ---------- submit-assignment ----------
  {
    id: "submit-assignment-1",
    account: "hv001",
    path: (ctx) => assignmentPath(ctx, "Bài tập 7:"),
    viewport: { width: 1440, height: 1060 },
    regions: {
      stats: ({ page }) => heroStats(page),
      status: ({ page }) => heroStatus(page),
      state: ({ page, t }) => statusRow(page, t("Trạng thái nộp bài", "Submission status")),
      remaining: ({ page, t }) => statusRow(page, t("Thời gian còn lại", "Time remaining")),
      submit: ({ page, t }) => page.locator("main").getByRole("button", { name: t("Nộp bài", "Submit work"), exact: true }),
      late: ({ page, t }) => card(page, t("Thông tin bài tập", "Assignment details")).locator("div.flex.items-start").nth(4),
      rules: ({ page, t }) => card(page, t("Quy định tệp nộp", "File guidelines")),
    },
  },
  {
    id: "submit-assignment-2",
    account: "hv001",
    path: (ctx) => assignmentPath(ctx, "Bài tập 7:", "/submit"),
    viewport: { width: 1440, height: 1300 },
    prepare: async ({ page }) => {
      await page.locator("main [contenteditable=true]").first().click();
      await page.keyboard.type("Link GitHub: https://github.com/tranthimai/nextjs-products");
    },
    regions: {
      text: ({ page }) => page.locator("main [contenteditable=true]").first(),
      file: ({ page, t }) => page.getByText(t("Kéo thả tệp vào đây hoặc bấm để chọn", "Drop your file here or click to browse")).locator(".."),
      deadline: ({ page, t }) => card(page, t("Thời hạn", "Deadlines")),
      unsaved: ({ page, t }) => hero(page).getByText(t("Chưa lưu thay đổi", "Unsaved changes")),
      submit: ({ page }) => page.locator("main form button[type=submit]"),
    },
  },
  {
    id: "submit-assignment-3",
    account: "hv001",
    path: (ctx) => assignmentPath(ctx, "Đồ án cuối kỳ"),
    prepare: async ({ page, t }) => {
      const edit = page.getByRole("button", { name: t("Sửa bài nộp", "Edit submission") });
      await edit.scrollIntoViewIfNeeded();
      await page.evaluate(() => window.scrollBy(0, 120));
    },
    clip: ({ page, t }) => card(page, t("Trạng thái nộp bài", "Submission status")),
    regions: {
      state: ({ page, t }) => statusRow(page, t("Trạng thái nộp bài", "Submission status")),
      cutoff: ({ page, t }) => statusRow(page, t("Nhận trễ tới", "Late cutoff")),
      file: ({ page, t }) => statusRow(page, t("Tệp đính kèm", "Attachment")),
      edit: ({ page, t }) => page.getByRole("button", { name: t("Sửa bài nộp", "Edit submission") }),
      remove: ({ page, t }) => page.getByRole("button", { name: t("Gỡ bài nộp", "Remove submission") }),
    },
  },
  {
    id: "submit-assignment-4",
    account: "hv001",
    path: (ctx) => assignmentPath(ctx, "Bài thu hoạch seminar"),
    prepare: async ({ page }) => {
      await page.evaluate(() => window.scrollBy(0, 300));
    },
    clip: ({ page, t }) => card(page, t("Trạng thái nộp bài", "Submission status")),
    regions: {
      grade: ({ page, t }) => statusRow(page, t("Chấm điểm", "Grading status")),
      history: ({ page, t }) => statusRow(page, t("Chấm điểm", "Grading status")).locator("button"),
      feedback: ({ page, t }) => statusRow(page, t("Nhận xét", "Feedback")),
      locked: ({ page, t }) => card(page, t("Trạng thái nộp bài", "Submission status")).locator("div.rounded-xl.bg-slate-50").last(),
    },
  },

  // ---------- take-quiz ----------
  {
    id: "take-quiz-1",
    account: "hv001",
    path: (ctx) => quizPath(ctx, "Luyện tập CSS"),
    regions: {
      stats: ({ page }) => heroStats(page),
      start: ({ page, t }) => page.getByRole("button", { name: t("Bắt đầu làm bài", "Start quiz") }),
      left: ({ page, t }) => page.getByText(t("Còn 5/5 lượt", "5/5 attempt(s) left")),
      attempts: ({ page, t }) => page.locator("main").getByText(t("Số lượt", "Attempts"), { exact: true }).locator(".."),
      grading: ({ page, t }) => page.locator("main").getByText(t("Tính điểm", "Grading method"), { exact: true }).locator(".."),
      answers: ({ page, t }) => page.locator("main").getByText(t("Đáp án", "Correct answers"), { exact: true }).locator(".."),
    },
  },
  {
    id: "take-quiz-2",
    account: "hv001",
    path: (ctx) => quizPath(ctx, "Luyện tập CSS"),
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Bắt đầu làm bài", "Start quiz") }).click();
    },
    clip: ({ page }) => page.getByRole("alertdialog").last(),
    regions: {
      message: ({ page }) => page.getByRole("alertdialog").last().locator("h2 + *"),
      confirm: ({ page }) => page.getByRole("alertdialog").last().locator("button").last(),
      cancel: ({ page, t }) => page.getByRole("alertdialog").last().getByRole("button", { name: t("Hủy", "Cancel"), exact: true }),
    },
  },
  {
    // hv007 có sẵn một lượt "Luyện tập CSS" đang làm dở trong bộ dữ liệu kiểm thử (chỉ mở xem, không chọn đáp án)
    id: "take-quiz-3",
    account: "hv007",
    path: async (ctx) => {
      const cid = await webId(ctx);
      const qid = await activityId(ctx, cid, "quizzes", "Luyện tập CSS");
      const mine = await ctx.api(`/courses/${cid}/quizzes/${qid}/attempts/me`);
      const attemptId = mine.window?.inProgressAttemptId;
      if (!attemptId) throw new Error("hv007 không còn lượt làm dở");
      return `/student/content/courses/${cid}/quizzes/${qid}/attempts/${attemptId}`;
    },
    regions: {
      status: ({ page }) => heroStatus(page),
      question: ({ page }) => page.locator("main fieldset").first(),
      flag: ({ page, t }) => page.getByRole("button", { name: t("Đánh dấu", "Flag") }).first(),
      autosave: ({ page, t }) => page.getByText(t("Tự động lưu đáp án", "Answers save automatically")).first(),
      nav: ({ page, t }) => page.getByRole("navigation", { name: t("Tiến độ", "Progress") }),
      submit: ({ page }) => page.locator("main aside").getByRole("button").last(),
    },
  },
  {
    id: "take-quiz-4",
    account: "hv001",
    path: (ctx) => quizPath(ctx, "Kiểm tra JavaScript"),
    prepare: async ({ page }) => {
      await page.evaluate(() => window.scrollBy(0, 240));
    },
    regions: {
      score: ({ page }) => heroStats(page),
      table: ({ page }) => page.locator("main table").first(),
      result: ({ page, t }) => page.getByRole("button", { name: t("Xem kết quả", "View result") }).last(),
      closed: ({ page, t }) => page.getByText(t("Đã hết hạn làm bài.", "The quiz deadline has passed."), { exact: false }).first(),
      review: ({ page, t }) => page.locator("main").getByText(t("Xem lại bài", "Response review"), { exact: true }).locator(".."),
    },
  },

  {
    // Lượt gần nhất của hv001 ở đề "Kiểm tra JavaScript" (đã đóng, xem đáp án sau khi đóng đề)
    id: "take-quiz-5",
    account: "hv001",
    path: async (ctx) => {
      const cid = await webId(ctx);
      const qid = await activityId(ctx, cid, "quizzes", "Kiểm tra JavaScript");
      const mine = await ctx.api(`/courses/${cid}/quizzes/${qid}/attempts/me`);
      const last = [...mine.attempts].sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
      if (!last) throw new Error("hv001 chưa có lượt làm đề Kiểm tra JavaScript");
      return `/student/content/courses/${cid}/quizzes/${qid}/attempts/${last.id}/result`;
    },
    regions: {
      score: ({ page }) => heroStats(page),
      status: ({ page }) => heroStatus(page),
      question: ({ page }) => page.locator("main section").first(),
      pick: ({ page, t }) => page.getByText(t("Bạn chọn", "Your pick"), { exact: true }).first(),
      summary: ({ page, t }) => card(page, t("Tổng kết", "Summary")),
    },
  },

  // ---------- grades-and-todo ----------
  {
    id: "grades-and-todo-1",
    account: "hv001",
    path: "/student",
    regions: {
      stats: ({ page }) => page.locator("main a[href='/student/content']").first().locator(".."),
      todo: ({ page, t }) => page.locator("main section").filter({ has: page.getByRole("heading", { name: t("Việc cần làm", "To-do") }) }).first(),
      grades: ({ page, t }) =>
        page.locator("main section").filter({ has: page.getByRole("heading", { name: new RegExp(t("Điểm mới nhận", "Recent grades")) }) }).first(),
      missing: ({ page, t }) => page.getByRole("heading", { name: t("Chưa nộp quá hạn", "Missing work") }),
    },
  },
  {
    id: "grades-and-todo-2",
    account: "hv001",
    path: "/student/todo",
    regions: {
      filter: ({ page }) => page.locator("main select").first(),
      pending: ({ page, t }) => page.getByRole("heading", { name: t("Cần hoàn thành", "Pending") }),
      badge: ({ page }) => page.locator("main section").first().locator("li").first().locator("span.rounded-full, span[class*='rounded']").last(),
      missing: ({ page, t }) => page.getByRole("heading", { name: t("Thiếu bài", "Missing") }),
    },
  },
  {
    id: "grades-and-todo-3",
    account: "hv001",
    path: "/student/grades",
    prepare: async ({ page }) => {
      await page.locator("main section button[aria-expanded]").first().click();
    },
    regions: {
      average: ({ page, t }) => page.getByText(t("Điểm tổng kết TB", "Average final score")).locator("../.."),
      course: ({ page }) => page.locator("main section button[aria-expanded]").first(),
      items: ({ page }) => page.locator("main section").first().locator("ul li").first(),
      gradebook: ({ page, t }) => page.getByRole("link", { name: t("Mở sổ điểm khóa học →", "Open course gradebook →") }).first(),
    },
  },
  {
    id: "grades-and-todo-4",
    account: "hv001",
    path: async (ctx) => `${await coursePath(ctx)}?tab=grades`,
    prepare: async ({ page }) => {
      await page.getByRole("tablist").evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 80));
    },
    regions: {
      tab: ({ page }) => page.getByRole("tab", { selected: true }),
      final: ({ page, t }) => page.getByText(t("Điểm tổng kết (thang 10)", "Final score (scale 10)"), { exact: false }).first().locator("../.."),
      formula: ({ page, t }) => page.getByRole("button", { name: t("Cách tính điểm", "How grades work") }),
      table: ({ page }) => page.locator("main table").first(),
    },
  },
];

/** Chờ dữ liệu trang tải xong (tránh chụp lúc còn khung xương): trang khóa học chờ thanh tab, trang hoạt động chờ banner + thẻ nội dung */
async function ready({ page }) {
  const url = page.url();
  if (/\/courses\/\d+(\?|$)/.test(url)) await page.getByRole("tablist").waitFor({ timeout: 20_000 });
  else if (url.includes("/courses/")) {
    await hero(page).waitFor({ timeout: 20_000 });
    await page.locator("main section").first().waitFor({ timeout: 20_000 });
  } else await page.locator("main h1").first().waitFor({ timeout: 20_000 });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(700);
}

export default shots.map((spec) => ({
  ...spec,
  prepare: async (ctx) => {
    await ready(ctx);
    if (spec.prepare) await spec.prepare(ctx);
  },
}));
