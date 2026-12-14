import { ClipboardCheck, GraduationCap, LayoutDashboard, Rocket, Users } from "lucide-react";
import type { GuideCluster } from "./types";

/** Cụm tính năng — thứ tự hiển thị trên trang tổng hợp đi theo hành trình: bắt đầu → xây dựng → đánh giá → tổ chức → học */
export const GUIDE_CLUSTERS: GuideCluster[] = [
  {
    id: "getting-started",
    icon: Rocket,
    title: { vi: "Bắt đầu", en: "Getting started" },
    description: {
      vi: "Tạo tài khoản, đăng nhập, khôi phục mật khẩu và thiết lập hồ sơ cá nhân.",
      en: "Create an account, sign in, recover your password and set up your profile.",
    },
  },
  {
    id: "course-building",
    icon: LayoutDashboard,
    title: { vi: "Xây dựng khóa học", en: "Building courses" },
    description: {
      vi: "Tạo khóa học, tổ chức chủ đề và học liệu, xây dựng ngân hàng câu hỏi với sự hỗ trợ của trợ lý AI.",
      en: "Create courses, organise topics and materials, and build a question bank with help from the AI assistant.",
    },
  },
  {
    id: "assessment",
    icon: ClipboardCheck,
    title: { vi: "Giao bài và đánh giá", en: "Assignments and assessment" },
    description: {
      vi: "Giao bài tập, tạo bài kiểm tra trắc nghiệm, chấm điểm, công bố điểm và quản lý sổ điểm.",
      en: "Set assignments, create multiple-choice quizzes, grade, release grades and manage the gradebook.",
    },
  },
  {
    id: "class-management",
    icon: Users,
    title: { vi: "Tổ chức và theo dõi lớp học", en: "Running and monitoring a class" },
    description: {
      vi: "Quản lý thành viên, thông báo, lịch học và theo dõi tình hình học tập của lớp.",
      en: "Manage members, announcements and the calendar, and follow how the class is learning.",
    },
  },
  {
    id: "learning",
    icon: GraduationCap,
    title: { vi: "Học tập", en: "Learning" },
    description: {
      vi: "Tham gia khóa học, học theo chủ đề, nộp bài, làm bài kiểm tra và theo dõi kết quả.",
      en: "Join courses, study by topic, submit work, take quizzes and follow your results.",
    },
  },
];
