import path from "node:path";

/** Tài khoản mẫu từ `backend/prisma/seed.ts` (mật khẩu chung). */
export const PASSWORD = "Password123@";

export type Role = "admin" | "teacher" | "student";

export const ACCOUNTS: Record<Role, { email: string; fullName: string; home: RegExp }> = {
  admin: { email: "admin@classroomhub.edu.vn", fullName: "Quản trị hệ thống", home: /\/admin(\/|$|\?)/ },
  teacher: { email: "teacher@classroomhub.edu.vn", fullName: "ThS. Nguyễn Văn A", home: /\/teacher(\/|$|\?)/ },
  student: { email: "student1@classroomhub.edu.vn", fullName: "Trần Thị Mai", home: /\/student(\/|$|\?)/ },
};

/** storageState của từng vai trò do project `setup` ghi ra */
export const storageStatePath = (role: Role) => path.join(__dirname, "..", ".auth", `${role}.json`);

/** Khóa học mẫu đầy đủ nhất: giáo viên `teacher` phụ trách, `student1` đã ghi danh */
export const MAIN_COURSE = { code: "WEBNC26A", name: "Lập trình Web nâng cao" };

export const API_URL = (process.env.E2E_API_URL || "http://localhost:5000/api/v1").replace(/\/+$/, "");
