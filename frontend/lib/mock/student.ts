/**
 * Mock data hardcore cho khu vực học sinh (/student).
 * Gom chung 1 file theo role để dễ thay bằng API thật sau này
 * (tách nhỏ hơn khi cần: student-dashboard.ts, student-study.ts...).
 */
import type {
  DayScheduleItem,
  StudentDeadline,
  StudentDoc,
  StudentProfile,
  StudentRecentScore,
} from "@/lib/types/student";

export const greetingDateLabel = "Thứ Tư, 24 tháng 9, 2026";

export const studentProfile: StudentProfile = {
  fullName: "Nguyễn Thảo Chi",
  role: "Sinh viên",
  avatarUrl: "/images/student.webp",
  mssv: "2311ST2B",
  year: "Sinh viên năm 3",
  major: "Công nghệ thông tin - Kỹ thuật phần mềm",
  university: "Trường Đại học Sư phạm Kỹ thuật TP. Hồ Chí Minh (HCMUTE)",
  email: "2311st2b@hcmute.edu.vn",
  phone: "0333 123 456",
  birthDate: "12/03/2005",
  gender: "Nam",
  address: "Thủ Đức, TP. Hồ Chí Minh",
  bio: "Mình là sinh viên ngành Công nghệ thông tin, yêu thích lập trình web và phát triển phần mềm. Mong muốn học hỏi thêm nhiều kiến thức và tham gia các dự án thực tế.",
  hobbies: ["Lập trình", "Công nghệ", "Đọc sách", "Bóng đá"],
  github: "github.com/nguyenthaochi",
  linkedin: "linkedin.com/in/nguyenthaochi",
};

export const studentDeadlines: StudentDeadline[] = [
  { id: "d1", kind: "assignment", title: "Bài tập 2: JavaScript cơ bản", course: "Lập trình Web nâng cao", dueLabel: "Hạn nộp: 25/09/2026 23:59", daysLeft: "Còn 1 ngày", tone: "red" },
  { id: "d2", kind: "quiz", title: "Kiểm tra 2: HTML & CSS", course: "Lập trình Web nâng cao", dueLabel: "Thời gian làm: 26/09/2026 08:00 - 09:00", daysLeft: "Còn 2 ngày", tone: "purple" },
  { id: "d3", kind: "assignment", title: "Bài tập 3: API với Node.js", course: "Lập trình Web nâng cao", dueLabel: "Hạn nộp: 28/09/2026 23:59", daysLeft: "Còn 4 ngày", tone: "red" },
  { id: "d4", kind: "quiz", title: "Kiểm tra 1: Python cơ bản", course: "Lập trình Python cơ bản", dueLabel: "Thời gian làm: 30/09/2026 08:00 - 09:00", daysLeft: "Còn 6 ngày", tone: "purple" },
];

export const studentRecentScores: StudentRecentScore[] = [
  { id: "s1", title: "Bài tập 1: HTML & CSS", code: "WEB301", score: 8.5, date: "15/09/2026" },
  { id: "s2", title: "Kiểm tra 1: Python cơ bản", code: "PY101", score: 9.0, date: "12/09/2026" },
  { id: "s3", title: "Bài tập 1: Cơ sở dữ liệu", code: "DB201", score: 7.0, date: "10/09/2026" },
];

export const studentDocs: StudentDoc[] = [
  { id: "doc1", title: "Slide - Responsive Web Design", meta: "WEB301 • 2.5 MB", timeAgo: "1 ngày trước" },
  { id: "doc2", title: "Bài giảng - API với Node.js", meta: "WEB301 • 45 phút", timeAgo: "2 ngày trước" },
  { id: "doc3", title: "Tài liệu - Cơ sở dữ liệu nâng cao", meta: "DB201 • 3.1 MB", timeAgo: "3 ngày trước" },
];

export const daySchedule24: DayScheduleItem[] = [
  { id: "e1", time: "08:00 - 09:00", title: "Kiểm tra 2: HTML & CSS", meta: "Khóa học: WEB301 - Phòng thi trực tuyến", action: "quiz", tone: "purple" },
  { id: "e2", time: "10:00 - 11:00", title: "Buổi học: Responsive Web Design", meta: "Khóa học: WEB301 - Google Meet", action: "join", tone: "blue" },
  { id: "e3", time: "14:00 - 15:30", title: "Thảo luận nhóm dự án", meta: "Khóa học: WEB301 - Phòng 301", action: "none", tone: "orange" },
];

/* ---------- Nội dung học tập ---------- */

/* ---------- Bài tập ---------- */

/* ---------- Kiểm tra ---------- */
/* ---------- Sổ điểm ---------- */

/* ---------- Thông báo ---------- */

/* ---------- Lịch học (tuần 22-28/09/2026) ---------- */
