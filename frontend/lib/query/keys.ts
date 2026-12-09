/**
 * NC-C4: quy ước khóa truy vấn TanStack Query — MỌI `useQuery` / `invalidateQueries` lấy khóa từ đây,
 * không viết mảng khóa tay trong component.
 *
 * Quy tắc:
 *  - Phần tử đầu là tên miền (`"course"`, `"quiz"`…). Xóa đệm cả miền: `invalidateQueries({ queryKey: queryKeys.quiz.all })`.
 *  - Khóa đi từ rộng tới hẹp: `[miền, loại, id, tham số]` → xóa đệm theo tiền tố được (vd. mọi danh sách bài nộp của một bài tập).
 *  - Tham số lọc / phân trang đặt cuối cùng dưới dạng một đối tượng (`{ page, limit, status }`), giá trị `undefined` bị bỏ qua khi so khớp.
 *  - Id luôn là chuỗi (id BigInt từ backend đã ở dạng chuỗi).
 *
 * Các agent miền bổ sung khóa con TRONG miền của mình (giữ nguyên tiền tố `all`).
 */

type Params = Record<string, unknown> | undefined;

/** Tạo nhóm khóa cho một miền: `all` (tiền tố của cả miền), `list(params)` và `detail(id)` dùng chung */
function domain<const D extends string>(name: D) {
  const all = [name] as const;
  return {
    all,
    lists: () => [name, "list"] as const,
    list: (params?: Params) => [name, "list", params ?? {}] as const,
    details: () => [name, "detail"] as const,
    detail: (id: string) => [name, "detail", id] as const,
  };
}

export const queryKeys = {
  /** Hồ sơ người đang đăng nhập (`GET /users/me`) — khung giao diện, trang hồ sơ */
  me: ["me"] as const,

  course: {
    ...domain("course"),
    /** Thành viên khóa học (phân trang) */
    members: (courseId: string, params?: Params) => ["course", "detail", courseId, "members", params ?? {}] as const,
    /** Mọi trang / bộ lọc thành viên của một khóa — tiền tố để xóa đệm sau khi gỡ / khôi phục học viên */
    allMembers: (courseId: string) => ["course", "detail", courseId, "members"] as const,
    /** Thùng rác của khóa học (NC-A5) */
    trash: (courseId: string) => ["course", "detail", courseId, "trash"] as const,
  },

  content: {
    ...domain("content"),
    /** Toàn bộ chủ đề + học liệu của một khóa (`GET /courses/:id/content`) */
    course: (courseId: string) => ["content", "course", courseId] as const,
    /**
     * Bài tập / đề kiểm tra của khóa hiển thị trong cây nội dung (trang khóa học, mục lục) — khóa con của
     * `content.course` nên xóa đệm cây nội dung là tải lại cả hai.
     */
    courseAssignments: (courseId: string) => ["content", "course", courseId, "assignments"] as const,
    courseQuizzes: (courseId: string) => ["content", "course", courseId, "quizzes"] as const,
    lesson: (lessonId: string) => ["content", "lesson", lessonId] as const,
  },

  assignment: {
    ...domain("assignment"),
    byCourse: (courseId: string) => ["assignment", "course", courseId] as const,
    /** Bài nộp của một bài tập (phân trang) */
    submissions: (assignmentId: string, params?: Params) => ["assignment", "detail", assignmentId, "submissions", params ?? {}] as const,
  },

  quiz: {
    ...domain("quiz"),
    byCourse: (courseId: string) => ["quiz", "course", courseId] as const,
    /** Lượt làm của một đề (phân trang) */
    attempts: (quizId: string, params?: Params) => ["quiz", "detail", quizId, "attempts", params ?? {}] as const,
    analysis: (quizId: string) => ["quiz", "detail", quizId, "analysis"] as const,
    /** Ngân hàng câu hỏi (phân trang) */
    bank: (params?: Params) => ["quiz", "bank", params ?? {}] as const,
    /** Bộ câu hỏi của giáo viên (ngân hàng câu hỏi) */
    bankSets: () => ["quiz", "bank-sets"] as const,
    /** Số câu "chưa phân bộ" / "đã ẩn" cho thanh bên ngân hàng câu hỏi */
    bankCounts: () => ["quiz", "bank-counts"] as const,
    /** Câu hỏi nháp do AI sinh theo trạng thái */
    aiDrafts: (status: string) => ["quiz", "ai-drafts", status] as const,
    /** Mục tiêu học tập có thể gắn với câu hỏi (mọi khóa của giáo viên) */
    bankObjectives: () => ["quiz", "bank-objectives"] as const,
    /** Lịch sử phiên bản của một câu hỏi trong ngân hàng */
    bankVersions: (questionId: string) => ["quiz", "bank-versions", questionId] as const,
  },

  gradebook: {
    ...domain("gradebook"),
    byCourse: (courseId: string) => ["gradebook", "course", courseId] as const,
    /** Điểm của học viên đang đăng nhập trên mọi khóa */
    mine: () => ["gradebook", "mine"] as const,
    /** Điểm của học viên đang đăng nhập trong một khóa (`GET /courses/:id/gradebook/me`) */
    mineByCourse: (courseId: string) => ["gradebook", "mine", courseId] as const,
    /** Lịch sử điểm của một ô (đầu điểm × học viên) */
    history: (courseId: string, gradeItemId: string, studentId: string) =>
      ["gradebook", "course", courseId, "history", gradeItemId, studentId] as const,
  },

  notification: {
    ...domain("notification"),
    summary: () => ["notification", "summary"] as const,
    /** Thông báo lớp của một khóa (phân trang) */
    announcements: (courseId: string, params?: Params) => ["notification", "announcements", courseId, params ?? {}] as const,
  },

  calendar: {
    ...domain("calendar"),
    /** Sự kiện trong một khoảng thời gian (`from`/`to` ISO) */
    range: (params: { from: string; to: string; courseId?: string }) => ["calendar", "range", params] as const,
    /** Hoạt động gắn được vào sự kiện khóa học (form tạo / sửa sự kiện của giáo viên) */
    linkable: (courseId: string) => ["calendar", "linkable", courseId] as const,
  },

  dashboard: {
    ...domain("dashboard"),
    /** Trang tổng quan theo vai trò (`GET /dashboard/me`) */
    mine: () => ["dashboard", "me"] as const,
    /** Các trang tổng hợp nhiều khóa: việc cần làm, điểm của tôi, hàng chờ chấm */
    page: (name: string) => ["dashboard", "page", name] as const,
  },

  admin: {
    ...domain("admin"),
    users: (params?: Params) => ["admin", "users", params ?? {}] as const,
    classes: (params?: Params) => ["admin", "classes", params ?? {}] as const,
    auditLogs: (params?: Params) => ["admin", "audit-logs", params ?? {}] as const,
    aiUsage: (params?: Params) => ["admin", "ai-usage", params ?? {}] as const,
    /** Chi tiết một người dùng / một lớp trong ngăn kéo quản trị */
    user: (id: string) => ["admin", "user", id] as const,
    course: (id: string) => ["admin", "course", id] as const,
  },

  ai: {
    ...domain("ai"),
    /** Hạn mức lượt AI trong ngày của người dùng hiện tại (NC-D4) */
    quota: () => ["ai", "quota"] as const,
    teachingPlan: (courseId: string) => ["ai", "teaching-plan", courseId] as const,
    learningAnalysis: (courseId: string, params?: Params) => ["ai", "learning-analysis", courseId, params ?? {}] as const,
  },

  /** Công việc nền (NC-A3) — `useJob` tự quản lý khóa này */
  jobs: {
    all: ["jobs"] as const,
    detail: (jobId: string) => ["jobs", jobId] as const,
  },

  /**
   * Bộ đệm GET cấp thấp của http-client (`apiFetch(..., { cacheTtl })`). Không dùng trực tiếp trong component —
   * chỉ để `invalidateApiCache()` xóa đúng phần này.
   */
  http: {
    all: ["http"] as const,
    /** `epoch`: thế hệ bộ đệm — đổi sau mỗi lần xóa đệm để truy vấn đang chạy dở không bị dùng lại */
    url: (url: string, mode: "cached" | "live", epoch: string) => ["http", mode, url, epoch] as const,
  },
} as const;

export type QueryKeys = typeof queryKeys;
