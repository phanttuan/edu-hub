// Ảnh minh họa cụm "Quản lý lớp học" — xem cách khai báo ở scripts/capture-guide.mjs

const course = (code, query = "") => async ({ courseId }) => `/teacher/content/courses/${await courseId(code)}${query}`;
/** Học viên không thấy mã khóa học trong danh sách → tìm khóa theo tên */
const studentCourse = (name) => async ({ api }) => {
  const data = await api("/courses?limit=100");
  const found = (data.items ?? data).find((c) => c.name === name);
  if (!found) throw new Error(`Không tìm thấy khóa học ${name}`);
  return `/student/content/courses/${found.id}`;
};

/** Khung nội dung của một tab trong trang khóa học */
const tabPanel = (page) => page.locator("main [role=tabpanel]:visible > div").first();
const dialog = (page) => page.locator("[role=dialog][aria-modal=true]").last();

/** Trang khóa học: chờ hết khung tải (skeleton) — thanh tab và nội dung tab đã hiện */
async function courseReady(page) {
  await page.getByRole("tablist").first().waitFor();
  await tabPanel(page).waitFor();
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(800);
}

const COURSE_PAGE_SHOTS = /^(manage-members-[13]|announcements-|learning-analysis-|trash-)/;

const shots = [
  // ───────────── Thành viên ─────────────
  {
    id: "manage-members-1",
    account: "gv1",
    path: course("WEBT26A", "?tab=members"),
    regions: {
      code: ({ page, t }) => page.getByText(t("Mã khóa học: WEBT26A", "Code: WEBT26A")),
      regenerate: ({ page, t }) => page.getByRole("button", { name: t("Đổi mã khóa học", "Reset code"), exact: true }),
      tab: ({ page, t }) => page.getByRole("tab", { name: t("Thành viên", "Members") }),
      filter: ({ page, t }) => page.getByRole("group", { name: t("Lọc thành viên", "Filter members") }),
      search: ({ page, t }) => page.getByRole("searchbox", { name: t("Tìm thành viên", "Search members") }),
      member: ({ page }) => page.locator("main tbody tr").nth(1).locator("td").first().locator("button"),
      remove: ({ page, t }) => page.locator(`main button[title^="${t("Gỡ ", "Remove ")}"]`).first(),
    },
  },
  {
    id: "manage-members-2",
    account: "gv1",
    path: "/teacher/content/courses",
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Thao tác với Phát triển ứng dụng Web", "Actions for Phát triển ứng dụng Web") }).click();
    },
    regions: {
      code: ({ page }) => page.locator("main span", { hasText: /^WEBT26A$/ }),
      menu: ({ page, t }) => page.getByRole("button", { name: t("Thao tác với Phát triển ứng dụng Web", "Actions for Phát triển ứng dụng Web") }),
      pause: ({ page, t }) => page.getByRole("menuitem", { name: t("Tạm ngừng nhận học viên", "Pause enrollment") }),
      regenerate: ({ page, t }) => page.getByRole("menuitem", { name: t("Đổi mã khóa học", "Reset course code") }),
      paused: ({ page, t }) => page.getByText(t("Tạm ngừng nhận học viên", "Enrollment paused"), { exact: false }).first(),
    },
  },
  {
    id: "manage-members-3",
    account: "gv1",
    path: course("WEBT26A", "?tab=members"),
    prepare: async ({ page, t }) => {
      await page.getByRole("group", { name: t("Lọc thành viên", "Filter members") }).getByRole("button").last().click();
    },
    clip: ({ page }) => tabPanel(page),
    regions: {
      filter: ({ page, t }) => page.getByRole("group", { name: t("Lọc thành viên", "Filter members") }).getByRole("button").last(),
      removedOn: ({ page, t }) => page.locator("main tbody td", { hasText: t("Gỡ ngày", "Removed ") }).first(),
      restore: ({ page, t }) => page.locator(`main button[title^="${t("Khôi phục ", "Restore ")}"]`).first(),
    },
  },

  // ───────────── Thông báo chung ─────────────
  {
    id: "announcements-1",
    account: "gv1",
    path: course("WEBT26A"),
    prepare: async ({ page, t }) => {
      await page.locator(`button[aria-label^="${t("Thao tác với", "Actions for")}"]`).first().click();
    },
    regions: {
      section: ({ page, t }) => page.getByRole("heading", { name: t("Thông báo chung", "Announcements") }),
      post: ({ page, t }) => page.getByRole("button", { name: t("Đăng thông báo", "Post announcement") }),
      meta: ({ page }) => page.locator("main article time").first().locator(".."),
      edit: ({ page, t }) => page.getByRole("menuitem", { name: t("Chỉnh sửa", "Edit") }),
      remove: ({ page, t }) => page.getByRole("menuitem", { name: t("Xóa thông báo", "Remove announcement") }),
    },
  },
  {
    id: "announcements-2",
    account: "gv1",
    path: course("WEBT26A"),
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Đăng thông báo", "Post announcement") }).click();
      await page.locator("#announcement-title").fill(t("Lịch nghỉ lễ và học bù tuần 9", "Holiday schedule and make-up class, week 9"));
    },
    clip: ({ page }) => dialog(page),
    regions: {
      title: ({ page }) => page.locator("#announcement-title"),
      content: ({ page }) => page.locator("[role=group][aria-labelledby=announcement-content-label]"),
      close: ({ page, t }) => dialog(page).getByRole("button", { name: t("Đóng", "Close"), exact: true }),
      submit: ({ page }) => page.locator('button[type=submit][form="announcement-form"]'),
    },
  },
  {
    id: "announcements-3",
    account: "hv001",
    path: studentCourse("Phát triển ứng dụng Web"),
    regions: {
      search: ({ page }) => page.locator("header input").first(),
      section: ({ page, t }) => page.getByRole("heading", { name: t("Thông báo chung", "Announcements") }),
      title: ({ page }) => page.locator("main article h3").first(),
      meta: ({ page }) => page.locator("main article time").first().locator(".."),
    },
  },

  // ───────────── Lịch ─────────────
  {
    id: "calendar-1",
    account: "gv1",
    path: "/teacher/schedule",
    regions: {
      upcoming: ({ page, t }) => page.getByRole("heading", { name: t("Sắp tới", "Upcoming") }),
      range: ({ page, t }) => page.getByRole("combobox", { name: t("Khoảng thời gian", "Time range") }),
      action: ({ page, t }) =>
        page
          .locator("main section")
          .first()
          .locator("a, button")
          .filter({ hasText: t(/^(Xem kết quả|Xem bài nộp|Đi tới|Chi tiết)$/, /^(Results|Submissions|Open|Details)$/) })
          .first(),
      courseFilter: ({ page, t }) => page.getByRole("combobox", { name: t("Lọc theo khóa học", "Filter by course") }),
      add: ({ page, t }) => page.getByRole("button", { name: t("Thêm sự kiện", "New event"), exact: true }),
      kinds: ({ page, t }) => page.getByRole("button", { name: t("Sự kiện lớp", "Course event"), exact: true }).locator(".."),
    },
  },
  {
    id: "calendar-2",
    account: "gv1",
    path: "/teacher/schedule",
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Thêm sự kiện", "New event"), exact: true }).click();
      const d = dialog(page);
      await d.locator("input[type=text]").first().fill(t("Buổi ôn tập giữa kỳ", "Midterm review session"));
      const courseSelect = d.locator("select").first();
      await courseSelect.selectOption(await courseSelect.locator("option", { hasText: "WEBT26A" }).getAttribute("value"));
      await d.locator("input[name=durationMode][value=DURATION_MINUTES]").check();
      // Đưa phần thân hộp thoại về đầu để thấy cả thẻ Sự kiện / Việc cần làm
      await d.locator("form").evaluate((form) => {
        let el = form;
        while (el && el.scrollHeight <= el.clientHeight) el = el.parentElement;
        if (el) el.scrollTop = 0;
      });
    },
    clip: ({ page }) => dialog(page),
    regions: {
      type: ({ page, t }) => dialog(page).getByRole("group", { name: t("Thêm vào lịch", "Add to calendar") }),
      scope: ({ page }) => dialog(page).locator("fieldset").first(),
      course: ({ page }) => dialog(page).locator("select").nth(0),
      link: ({ page }) => dialog(page).locator("select").nth(1),
      duration: ({ page }) => dialog(page).locator("fieldset").last(),
      save: ({ page, t }) => dialog(page).getByRole("button", { name: t("Lưu vào lịch", "Save"), exact: true }),
    },
  },
  {
    id: "calendar-3",
    account: "hv001",
    path: "/student/schedule",
    prepare: async ({ page, t }) => {
      await page.getByRole("button", { name: t("Thêm sự kiện", "New event"), exact: true }).click();
      const d = dialog(page);
      await d.getByRole("button", { name: t("Việc cần làm", "Task"), exact: true }).click();
      await d.locator("input[type=text]").first().fill(t("Ôn tập chương 2 trước buổi kiểm tra", "Review chapter 2 before the quiz"));
    },
    clip: ({ page }) => dialog(page),
    regions: {
      type: ({ page, t }) => dialog(page).getByRole("group", { name: t("Thêm vào lịch", "Add to calendar") }),
      title: ({ page }) => dialog(page).locator("input[type=text]").first(),
      tag: ({ page }) => dialog(page).locator("select").first(),
      start: ({ page }) => dialog(page).locator("form > div.grid").first(),
      save: ({ page, t }) => dialog(page).getByRole("button", { name: t("Lưu vào lịch", "Save"), exact: true }),
    },
  },
  {
    id: "calendar-4",
    account: "gv1",
    path: "/teacher/schedule",
    prepare: async ({ page }) => {
      await page.locator("main section").first().getByText("Buổi học thực hành phòng máy").first().click();
    },
    clip: ({ page }) => dialog(page),
    regions: {
      kind: ({ page, t }) => dialog(page).getByText(t("Sự kiện lớp", "Course event"), { exact: true }),
      course: ({ page }) => dialog(page).getByRole("link").filter({ hasText: "WEBT26A" }).first(),
      remove: ({ page, t }) => dialog(page).getByRole("button", { name: t("Xóa", "Delete"), exact: true }),
      edit: ({ page, t }) => dialog(page).getByRole("button", { name: t("Chỉnh sửa", "Edit"), exact: true }),
      open: ({ page, t }) => dialog(page).getByRole("link", { name: t("Vào khóa học", "Open course") }),
    },
  },

  // ───────────── Thông báo trong ứng dụng ─────────────
  {
    id: "notifications-1",
    account: "hv001",
    path: "/student",
    prepare: async ({ page }) => {
      await page.locator("header button[aria-haspopup=dialog]").first().click();
    },
    regions: {
      bell: ({ page }) => page.locator("header button[aria-haspopup=dialog]").first(),
      tabs: ({ page, t }) => page.getByRole("tablist", { name: t("Lọc thông báo", "Filter notifications") }),
      markAll: ({ page, t }) => page.locator("header [role=dialog]").getByRole("button", { name: t("Đánh dấu đã đọc tất cả", "Mark all as read") }),
      item: ({ page }) => page.locator("header [role=dialog] li").first(),
      viewAll: ({ page, t }) => page.getByRole("link", { name: t("Xem tất cả thông báo", "View all notifications") }),
    },
  },
  {
    id: "notifications-2",
    account: "gv1",
    path: "/teacher/notifications",
    prepare: async ({ page }) => {
      await page.locator("main section li").first().hover();
    },
    regions: {
      status: ({ page, t }) => page.getByRole("tablist", { name: t("Trạng thái thông báo", "Notification status") }),
      types: ({ page, t }) => page.getByRole("button", { name: t("Tất cả loại", "All types") }).locator(".."),
      options: ({ page, t }) => page.getByRole("button", { name: t("Tùy chọn thông báo", "Notification options") }).first(),
      summary: ({ page, t }) => page.getByRole("heading", { name: t("Tổng quan", "Summary") }).locator(".."),
      byCourse: ({ page, t }) => page.getByRole("heading", { name: t("Theo khóa học", "By course") }).locator(".."),
      search: ({ page }) => page.locator("header input").first(),
    },
  },

  // ───────────── Tình hình học tập ─────────────
  {
    id: "learning-analysis-1",
    account: "gv1",
    path: course("WEBT26A", "?tab=learning-analysis"),
    clip: ({ page }) => tabPanel(page).locator("> section").first(),
    regions: {
      health: ({ page }) => page.locator("main span.uppercase").first(),
      headline: ({ page }) => tabPanel(page).locator("h2").first(),
      refresh: ({ page, t }) => page.getByRole("button", { name: t("Cập nhật & phân tích", "Refresh & analyze") }),
      onTrack: ({ page, t }) => page.getByRole("button", { name: t("Theo kịp lớp", "On track") }),
      support: ({ page, t }) => page.getByRole("button", { name: t("Cần hỗ trợ", "Needs support") }),
      overdue: ({ page, t }) => page.getByRole("button", { name: t("Quá hạn chưa nộp", "Past-due missing") }),
      pending: ({ page, t }) => page.getByRole("button", { name: t("Chờ chấm", "Awaiting grade") }),
    },
  },
  {
    id: "learning-analysis-2",
    account: "gv1",
    path: course("WEBT26A", "?tab=learning-analysis"),
    prepare: async ({ page, t }) => {
      const first = page.locator("main article").first();
      await first.locator("details > summary").click();
      await first.getByRole("button", { name: t("Theo dõi & kiểm tra lại", "Track & re-check") }).click();
      await first.locator("textarea").fill(
        t(
          "Ôn lại React cơ bản trong 15 phút đầu buổi tới, nhắc các bạn nộp bù bài tập tuần 5–7.",
          "Spend the first 15 minutes of the next class reviewing React basics and remind students to hand in weeks 5–7 work.",
        ),
      );
      await first.scrollIntoViewIfNeeded();
    },
    clip: ({ page }) => page.locator("main article").first(),
    regions: {
      finding: ({ page }) => page.locator("main article").first().locator("h4"),
      evidence: ({ page }) => page.locator("main article").first().locator("details > summary"),
      students: ({ page }) => page.locator("main article").first().getByRole("button").first(),
      track: ({ page, t }) => page.locator("main article").first().getByRole("button", { name: t("Theo dõi & kiểm tra lại", "Track & re-check") }),
      plan: ({ page }) => page.locator("main article").first().locator("textarea"),
      start: ({ page, t }) => page.locator("main article").first().getByRole("button", { name: t("Bắt đầu theo dõi", "Start tracking group") }),
    },
  },
  {
    id: "learning-analysis-3",
    account: "gv1",
    path: course("WEBT26A", "?tab=learning-analysis"),
    prepare: async ({ page, t }) => {
      await page.getByRole("heading", { name: t("Bản đồ nhiệt học tập", "Learning mastery heatmap") }).scrollIntoViewIfNeeded();
      await page.mouse.wheel(0, 300);
    },
    clip: ({ page }) => page.locator("#learning-member-results"),
    regions: {
      legend: ({ page, t }) => page.getByRole("list", { name: t("Chú giải", "Legend") }).or(page.locator(`[aria-label="${t("Chú giải", "Legend")}"]`)).first(),
      search: ({ page, t }) => page.getByRole("searchbox", { name: t("Tìm tên học viên", "Search student name") }).or(page.locator(`input[aria-label="${t("Tìm tên học viên", "Search student name")}"]`)).first(),
      student: ({ page }) => page.locator("#learning-member-results tbody tr").first().locator("th, td").first(),
      cell: ({ page }) => page.locator("#learning-member-results tbody tr").first().locator("td").nth(1),
    },
  },

  // ───────────── Thùng rác ─────────────
  {
    id: "trash-1",
    account: "gv1",
    path: course("WEBT26A", "?tab=trash"),
    clip: ({ page }) => tabPanel(page),
    regions: {
      retention: ({ page }) => tabPanel(page).locator("p").first(),
      item: ({ page }) => page.locator("main tbody tr").nth(1).locator("td").first(),
      deleted: ({ page }) => page.locator("main tbody tr").nth(1).locator("td").nth(2),
      purgeAt: ({ page }) => page.locator("main tbody tr").nth(1).locator("td").nth(3),
      restore: ({ page, t }) => page.locator("main tbody tr").nth(1).getByRole("button", { name: t("Khôi phục", "Restore") }),
      purge: ({ page, t }) => page.locator("main tbody tr").nth(1).getByRole("button", { name: t("Xóa vĩnh viễn", "Delete permanently") }),
    },
  },
];

export default shots.map((spec) =>
  COURSE_PAGE_SHOTS.test(spec.id)
    ? {
        ...spec,
        prepare: async (ctx) => {
          await courseReady(ctx.page);
          await spec.prepare?.(ctx);
        },
      }
    : spec,
);
