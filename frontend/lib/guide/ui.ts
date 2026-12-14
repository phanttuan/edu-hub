import type { Locale } from "@/lib/i18n/locale";
import type { GuideRole } from "./types";

/**
 * Chữ trên khung trang hướng dẫn (tiêu đề, nhãn, nút). Để ở đây thay vì vi.json / en.json vì chỉ Server Component
 * và vài component nhỏ của trang /guide dùng — không cần tải về cùng bộ từ điển chung của toàn ứng dụng.
 */
const UI = {
  vi: {
    metaTitle: "Hướng dẫn sử dụng",
    metaDescription:
      "Hướng dẫn từng bước sử dụng EduHub cho giáo viên và học viên: tạo khóa học, giao bài, chấm điểm, tham gia lớp, nộp bài và làm bài kiểm tra, kèm ảnh minh họa có chú thích.",
    badge: "Trung tâm trợ giúp",
    heroTitle: "Hướng dẫn sử dụng EduHub",
    heroIntro:
      "Bạn muốn làm gì trên EduHub? Chọn một mục bên dưới để xem hướng dẫn từng bước, có hình minh họa đi kèm.",
    statFeatures: "bài hướng dẫn",
    statClusters: "chủ đề",
    statRoles: "Dành cho giáo viên và học viên",
    searchLabel: "Tìm hướng dẫn",
    searchPlaceholder: "Bạn cần hướng dẫn gì? Ví dụ: chấm bài, tham gia lớp, xem điểm…",
    clearSearch: "Xóa nội dung tìm kiếm",
    roleFilter: "Bạn là ai?",
    allRoles: "Tất cả",
    jumpTo: "Chủ đề",
    steps: (n: number) => `${n} bước`,
    viewGuide: "Xem hướng dẫn",
    resultCount: (n: number) => `${n} hướng dẫn phù hợp`,
    emptyTitle: "Không tìm thấy hướng dẫn phù hợp",
    emptyText: "Thử gõ từ khác ngắn gọn hơn, hoặc chọn lại “Tất cả”.",
    resetFilters: "Xóa bộ lọc",
    // Trang chi tiết
    breadcrumb: "Đường dẫn",
    home: "Trang chủ",
    guideHome: "Hướng dẫn sử dụng",
    forRoles: "Dành cho",
    whereToFind: "Tìm chức năng này ở đâu",
    stepsCount: (n: number) => `${n} bước`,
    beforeYouStart: "Bạn cần chuẩn bị",
    stepsHeading: "Các bước làm",
    onThisPage: "Nội dung",
    step: (n: number) => `Bước ${n}`,
    tip: "Mẹo",
    warning: "Lưu ý",
    outcome: "Sau khi làm xong",
    faqHeading: "Câu hỏi thường gặp",
    relatedHeading: "Hướng dẫn liên quan",
    previous: "Hướng dẫn trước",
    next: "Hướng dẫn tiếp theo",
    allGuides: "Tất cả hướng dẫn",
    sidebarLabel: "Danh mục hướng dẫn",
    // Ảnh chú thích
    zoomHint: "Bấm để xem ảnh lớn",
    zoomIn: "Phóng to ảnh",
    closeZoom: "Đóng ảnh phóng to",
    callouts: "Giải thích các số trên hình",
    backToTop: "Lên đầu trang",
    notFoundTitle: "Không tìm thấy hướng dẫn",
  },
  en: {
    metaTitle: "User guide",
    metaDescription:
      "Step-by-step guides to EduHub for instructors and students: building courses, setting work, grading, joining classes, submitting work and taking quizzes, with annotated screenshots.",
    badge: "Help center",
    heroTitle: "EduHub user guide",
    heroIntro:
      "What would you like to do in EduHub? Pick a topic below for simple step-by-step instructions with pictures.",
    statFeatures: "guides",
    statClusters: "topics",
    statRoles: "For instructors and students",
    searchLabel: "Search the guide",
    searchPlaceholder: "What do you need help with? e.g. grading, joining a class, grades…",
    clearSearch: "Clear search",
    roleFilter: "Who are you?",
    allRoles: "All",
    jumpTo: "Topics",
    steps: (n: number) => `${n} ${n === 1 ? "step" : "steps"}`,
    viewGuide: "Open guide",
    resultCount: (n: number) => `${n} matching ${n === 1 ? "guide" : "guides"}`,
    emptyTitle: "No matching guides",
    emptyText: "Try a shorter or different word, or choose “All” again.",
    resetFilters: "Clear filters",
    breadcrumb: "Breadcrumb",
    home: "Home",
    guideHome: "User guide",
    forRoles: "For",
    whereToFind: "Where to find it",
    stepsCount: (n: number) => `${n} ${n === 1 ? "step" : "steps"}`,
    beforeYouStart: "What you need",
    stepsHeading: "Steps",
    onThisPage: "On this page",
    step: (n: number) => `Step ${n}`,
    tip: "Tip",
    warning: "Note",
    outcome: "When you're done",
    faqHeading: "Frequently asked questions",
    relatedHeading: "Related guides",
    previous: "Previous guide",
    next: "Next guide",
    allGuides: "All guides",
    sidebarLabel: "Guide contents",
    zoomHint: "Click to see a larger image",
    zoomIn: "Enlarge image",
    closeZoom: "Close enlarged image",
    callouts: "What the numbers mean",
    backToTop: "Back to top",
    notFoundTitle: "Guide not found",
  },
} satisfies Record<Locale, Record<string, unknown>>;

export type GuideUi = (typeof UI)["vi"];

export function guideUi(locale: Locale): GuideUi {
  return UI[locale];
}

const ROLE_LABELS: Record<Locale, Record<GuideRole, string>> = {
  vi: { teacher: "Giáo viên", student: "Học viên" },
  en: { teacher: "Instructor", student: "Student" },
};

export function roleLabel(role: GuideRole, locale: Locale): string {
  return ROLE_LABELS[locale][role];
}

/** Màu nhãn vai trò, dùng chung cho thẻ tính năng và trang chi tiết */
export const ROLE_BADGE: Record<GuideRole, string> = {
  teacher: "bg-blue-50 text-blue-700 ring-blue-200",
  student: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

/** Màu nhãn vai trò trên nền tối của phần đầu trang chi tiết */
export const ROLE_BADGE_DARK: Record<GuideRole, string> = {
  teacher: "bg-sky-400/15 text-sky-100 ring-sky-300/30",
  student: "bg-emerald-400/15 text-emerald-100 ring-emerald-300/30",
};
