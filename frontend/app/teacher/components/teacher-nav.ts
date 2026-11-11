import type { SidebarItem } from "@/lib/types/teacher";

/** Menu điều hướng bên trái của khu vực giáo viên (mục "profile" mở từ avatar, không hiện trong danh sách) */
export const teacherSidebarNav: SidebarItem[] = [
  { id: "home", label: "Tổng quan", icon: "home", href: "/teacher" },
  { id: "content", label: "Khóa học", icon: "content", href: "/teacher/content/courses" },
  { id: "question-bank", label: "Ngân hàng câu hỏi", icon: "quiz", href: "/teacher/question-bank" },
  { id: "notifs", label: "Thông báo", icon: "bell", href: "/teacher/notifications" },
  { id: "schedule", label: "Lịch", icon: "calendar", href: "/teacher/schedule" },
  { id: "profile", label: "Hồ sơ cá nhân", icon: "profile", href: "/teacher/profile" },
];
