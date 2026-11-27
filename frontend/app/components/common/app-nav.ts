import {
  Award,
  Bell,
  CalendarDays,
  CheckSquare,
  ClipboardCheck,
  GraduationCap,
  Home,
  ListTodo,
  NotebookPen,
  ScrollText,
  Users,
  type LucideIcon,
} from "lucide-react";

/** Khu vực có thanh bên chính */
export type AppArea = "teacher" | "student" | "admin";

export interface AppNavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
}

/**
 * Menu chính của từng khu vực — một nguồn duy nhất cho thanh bên, ngăn kéo mục lục trong khóa học
 * và mọi nơi khác cần liệt kê điều hướng chính (CS-55, CS-57 bỏ trùng lặp hai thanh bên).
 * "Hồ sơ cá nhân" nằm riêng ở cuối thanh bên (xem PROFILE_HREF).
 */
export const APP_NAV: Record<AppArea, AppNavItem[]> = {
  teacher: [
    { id: "home", label: "Tổng quan", icon: Home, href: "/teacher" },
    { id: "content", label: "Khóa học", icon: NotebookPen, href: "/teacher/content/courses" },
    // CS-55: hàng "Cần chấm" tổng hợp mọi khóa học
    { id: "grading", label: "Cần chấm", icon: ClipboardCheck, href: "/teacher/grading" },
    { id: "question-bank", label: "Ngân hàng câu hỏi", icon: CheckSquare, href: "/teacher/question-bank" },
    { id: "notifs", label: "Thông báo", icon: Bell, href: "/teacher/notifications" },
    { id: "schedule", label: "Lịch", icon: CalendarDays, href: "/teacher/schedule" },
  ],
  student: [
    { id: "home", label: "Tổng quan", icon: Home, href: "/student" },
    { id: "content", label: "Khóa học", icon: NotebookPen, href: "/student/content" },
    // CS-55: trang tổng hợp nhiều khóa học
    { id: "todo", label: "Việc cần làm", icon: ListTodo, href: "/student/todo" },
    { id: "grades", label: "Điểm số", icon: Award, href: "/student/grades" },
    { id: "notifs", label: "Thông báo", icon: Bell, href: "/student/notifications" },
    { id: "schedule", label: "Lịch", icon: CalendarDays, href: "/student/schedule" },
  ],
  admin: [
    { id: "home", label: "Tổng quan", icon: Home, href: "/admin" },
    { id: "users", label: "Người dùng", icon: Users, href: "/admin/users" },
    { id: "classes", label: "Khóa học", icon: GraduationCap, href: "/admin/classes" },
    { id: "audit-logs", label: "Nhật ký", icon: ScrollText, href: "/admin/audit-logs" },
  ],
};

/** Trang hồ sơ của khu vực (admin không có trang hồ sơ riêng) */
export const PROFILE_HREF: Record<AppArea, string | null> = {
  teacher: "/teacher/profile",
  student: "/student/profile",
  admin: null,
};

/** Danh sách khóa học của khu vực — lối về rõ ràng khi đang ở trong một khóa học */
export const COURSE_LIST_HREF: Record<Exclude<AppArea, "admin">, string> = {
  teacher: "/teacher/content/courses",
  student: "/student/content",
};

/**
 * Mục đang chọn: ưu tiên `activeId` trang truyền vào; nếu id đó không có trong menu thì dò theo đường dẫn
 * (mục có href dài nhất là tiền tố của đường dẫn hiện tại) — trang mới chỉ cần nằm đúng đường dẫn là sáng.
 */
export function resolveActiveNavId(items: AppNavItem[], activeId: string | undefined, pathname: string | null): string | undefined {
  if (activeId && items.some((i) => i.id === activeId)) return activeId;
  if (!pathname) return activeId;
  let best: AppNavItem | undefined;
  for (const item of items) {
    const match = pathname === item.href || pathname.startsWith(`${item.href}/`);
    if (match && (!best || item.href.length > best.href.length)) best = item;
  }
  return best?.id ?? activeId;
}
