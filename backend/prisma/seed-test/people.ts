/**
 * Tài khoản của bộ dữ liệu kiểm thử. Mọi tài khoản dùng chung mật khẩu PASSWORD, email đuôi @eduhub.test
 * (tên miền dành riêng cho kiểm thử, không bao giờ gửi được thư thật → không làm phiền ai).
 *
 * Học viên hv001…hv143 sinh tên tiếng Việt bằng bộ số ngẫu nhiên có hạt giống cố định: máy nào chạy cũng ra
 * đúng một danh sách. Một số học viên có vai trò "kịch bản" cố định (học viên tiêu biểu, học viên yếu, bị gỡ khỏi
 * lớp, tự rời lớp…) — ghi trong `note` để xuất ra file Excel hướng dẫn kiểm thử.
 */
import { UserRole, UserStatus } from '../../src/generated/prisma/enums.js';

export const PASSWORD = 'Password123@';
export const EMAIL_DOMAIN = 'eduhub.test';
export const email = (local: string) => `${local}@${EMAIL_DOMAIN}`;

export interface SeedUser {
  key: string;
  email: string;
  fullName: string;
  role: UserRole;
  status?: UserStatus;
  lockReason?: string;
  mustChangePassword?: boolean;
  /** Tài khoản đăng nhập bằng Google: có googleSub, KHÔNG có mật khẩu */
  googleOnly?: boolean;
  avatarUrl?: string;
  /** Năng lực học tập (−2 … 2) — quyết định điểm, tỉ lệ nộp bài, tiến độ */
  ability?: number;
  /** Mô tả kịch bản để người kiểm thử biết dùng tài khoản này làm gì */
  note: string;
}

/** Bộ sinh số ngẫu nhiên có hạt giống cố định (mulberry32) */
export function createRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STAFF: SeedUser[] = [
  {
    key: 'admin',
    email: email('admin'),
    fullName: 'Quản trị viên EduHub',
    role: UserRole.ADMIN,
    avatarUrl: '/images/teacher.webp',
    note: 'Quản trị chính: quản lý người dùng (khóa / mở khóa, mời, đặt lại mật khẩu), mọi khóa học, nhật ký hệ thống, thống kê AI.',
  },
  {
    key: 'admin2',
    email: email('admin2'),
    fullName: 'Phạm Thu Trang',
    role: UserRole.ADMIN,
    note: 'Quản trị viên thứ hai — kiểm tra một quản trị viên không tự khóa / hạ quyền chính mình nhưng thao tác được trên người khác.',
  },
  {
    key: 'gv1',
    email: email('gv1'),
    fullName: 'ThS. Nguyễn Minh Anh',
    role: UserRole.TEACHER,
    avatarUrl: '/images/teacher.webp',
    note: 'Giáo viên CHÍNH: sở hữu 6 khóa (WEBT26A đầy đủ mọi trạng thái, CSDLT26B, TTNT26C có AI, MMTT25E đã kết thúc, EMPTY26H trống, DATN26M lớp nhỏ).',
  },
  {
    key: 'gv2',
    email: email('gv2'),
    fullName: 'TS. Trần Quốc Bảo',
    role: UserRole.TEACHER,
    note: 'Sở hữu LTDD26D, KTPMT24F (đã lưu trữ), ENGT26L (nội dung tiếng Anh). Dùng để test phân quyền chéo với gv1.',
  },
  {
    key: 'gv3',
    email: email('gv3'),
    fullName: 'ThS. Lê Hoàng Yến',
    role: UserRole.TEACHER,
    note: 'Sở hữu UXT26G (sắp khai giảng, toàn bản nháp) và DSAT26J (nhiều mục trong thùng rác, câu hỏi đã ngừng dùng, chấm lại "cho điểm tất cả").',
  },
  {
    key: 'gv4',
    email: email('gv4'),
    fullName: 'ThS. Đỗ Gia Khánh',
    role: UserRole.TEACHER,
    status: UserStatus.LOCKED,
    lockReason: 'Giảng viên đã chuyển công tác — tạm khóa theo đề nghị của khoa.',
    note: 'Giáo viên BỊ KHÓA (không đăng nhập được) nhưng vẫn sở hữu PYTT26K → học viên vẫn học bình thường, admin thấy chủ khóa bị khóa.',
  },
  {
    key: 'gv5',
    email: email('gv5'),
    fullName: 'Võ Thị Ngọc Hân',
    role: UserRole.TEACHER,
    mustChangePassword: true,
    note: 'Giáo viên MỚI được mời: phải đổi mật khẩu ở lần đăng nhập đầu, chưa có khóa học nào (test tạo khóa học từ đầu).',
  },
];

const FAMILY = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Phan', 'Vũ', 'Võ', 'Đặng', 'Bùi', 'Đỗ', 'Hồ', 'Ngô', 'Dương', 'Lý', 'Trương', 'Đinh', 'Mai', 'Tạ'];
const MIDDLE = ['Văn', 'Thị', 'Minh', 'Ngọc', 'Hoàng', 'Thanh', 'Quốc', 'Gia', 'Đức', 'Thu', 'Bảo', 'Phương', 'Hữu', 'Khánh', 'Tuấn', 'Thảo'];
const GIVEN = [
  'An', 'Anh', 'Bình', 'Châu', 'Chi', 'Cường', 'Dũng', 'Duy', 'Giang', 'Hà', 'Hải', 'Hạnh', 'Hiếu', 'Hòa', 'Hùng', 'Huy',
  'Khoa', 'Lan', 'Linh', 'Long', 'Mai', 'Minh', 'My', 'Nam', 'Nga', 'Nhi', 'Phong', 'Phúc', 'Quân', 'Quang', 'Sơn', 'Tâm',
  'Thắng', 'Thảo', 'Trang', 'Trí', 'Trung', 'Tú', 'Uyên', 'Vy', 'Yến', 'Đạt', 'Khang', 'Ngân', 'Nhung', 'Tài', 'Vinh', 'Thư',
];

/** Học viên có vai trò kịch bản cố định (ghi đè tên / năng lực / ghi chú sinh ngẫu nhiên) */
const SCRIPTED: Record<number, Partial<SeedUser>> = {
  1: { fullName: 'Trần Thị Mai', ability: 1.3, note: 'Học viên TIÊU BIỂU — ghi danh 10 khóa (9 khóa hiện trong danh sách; KTPMT24F đã lưu trữ nên bị ẩn), thấy đủ mọi trạng thái: bài sắp hạn, quá hạn, chờ chấm, điểm chưa công bố, đề đang mở, lớp đã kết thúc / lưu trữ. Chưa làm đề giữa kỳ WEBT26A để test làm bài.' },
  2: { fullName: 'Lê Văn Tùng', ability: -1.6, note: 'Học viên YẾU: hay nộp trễ / bỏ bài, điểm thấp; được gia hạn riêng bài tập & thêm lượt, thêm giờ đề giữa kỳ WEBT26A.' },
  3: { fullName: 'Phạm Quốc Huy', ability: 0.2, note: 'Bị giáo viên GỠ khỏi WEBT26A → thấy thông báo bị gỡ, KHÔNG tự vào lại bằng mã được (chờ giáo viên khôi phục); bài nộp / điểm cũ vẫn giữ.' },
  4: { fullName: 'Hoàng Ngọc Ánh', ability: 0.5, note: 'TỰ RỜI khóa WEBT26A → nhập lại mã WEBT26A để tham gia lại được ngay.' },
  5: { fullName: 'Đặng Minh Khoa', ability: 0.9, note: 'Được gia hạn riêng Bài tập 5 WEBT26A; có bài nộp lại nhiều lần.' },
  6: { fullName: 'Bùi Thanh Hương', ability: 0.4, note: 'Đang làm dở đề "Kiểm tra giữa kỳ" WEBT26A (lượt IN_PROGRESS còn hạn) → đăng nhập để làm tiếp.' },
  7: { fullName: 'Vũ Đức Thịnh', ability: -0.2, note: 'Đang làm dở đề "Luyện tập CSS" WEBT26A (lượt IN_PROGRESS còn hạn).' },
  8: { fullName: 'Ngô Bảo Trâm', ability: 0.1, note: 'Lượt làm đề giữa kỳ WEBT26A ĐÃ HẾT GIỜ nhưng chưa nộp → hệ thống tự chốt khi mở trang / khi tác vụ định kỳ chạy.' },
  9: { fullName: 'Dương Gia Bảo', ability: 0.7, note: 'Có hạn riêng (dời hạn) đề giữa kỳ WEBT26A.' },
  140: {
    fullName: 'Nguyễn Huỳnh Thị Phương Thảo Ngọc Bích Trâm Anh',
    note: 'Họ tên RẤT DÀI — kiểm tra hiển thị (danh sách lớp, sổ điểm, thanh đầu trang, thông báo).',
  },
};

export const STUDENT_COUNT = 143;
export const hv = (n: number) => `hv${String(n).padStart(3, '0')}`;

function buildStudents(): SeedUser[] {
  const random = createRandom(20261208);
  const students: SeedUser[] = [];
  for (let n = 1; n <= STUDENT_COUNT; n++) {
    const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
    const generated = `${pick(FAMILY)} ${pick(MIDDLE)} ${pick(GIVEN)}`;
    // Năng lực phân bố gần chuẩn (tổng 3 số đều) trong khoảng −1.8 … 1.8
    const ability = Math.round(((random() + random() + random()) / 3 - 0.5) * 3.6 * 100) / 100;
    const scripted = SCRIPTED[n] ?? {};
    students.push({
      key: hv(n),
      email: email(hv(n)),
      fullName: scripted.fullName ?? generated,
      role: UserRole.STUDENT,
      ability: scripted.ability ?? ability,
      avatarUrl: n % 7 === 0 ? '/images/student.webp' : undefined,
      note: scripted.note ?? 'Học viên thường',
    });
  }
  return students;
}

const SPECIAL_STUDENTS: SeedUser[] = [
  {
    key: 'hv.moi',
    email: email('hv.moi'),
    fullName: 'Lâm Nhật Minh',
    role: UserRole.STUDENT,
    note: 'Học viên MỚI chưa ghi danh khóa nào → test tham gia bằng mã (WEBT26A, CSDLT26B… mở; TTNT26C / DATN26M đã tắt tham gia bằng mã; MMTT25E đã kết thúc; KTPMT24F lưu trữ).',
  },
  {
    key: 'hv.khoa',
    email: email('hv.khoa'),
    fullName: 'Tạ Quang Vinh',
    role: UserRole.STUDENT,
    status: UserStatus.LOCKED,
    lockReason: 'Vi phạm quy chế thi: chia sẻ đề kiểm tra lên mạng xã hội.',
    note: 'Học viên BỊ KHÓA: đăng nhập bị từ chối kèm lý do. Vẫn còn trong danh sách lớp WEBT26A (giáo viên thấy trạng thái khóa).',
  },
  {
    key: 'hv.doimk',
    email: email('hv.doimk'),
    fullName: 'Mai Phương Linh',
    role: UserRole.STUDENT,
    mustChangePassword: true,
    note: 'Bắt buộc ĐỔI MẬT KHẨU ở lần đăng nhập đầu (tài khoản do quản trị viên tạo / đặt lại mật khẩu). Đã ghi danh CSDLT26B.',
  },
  {
    key: 'hv.google',
    email: email('hv.google'),
    fullName: 'Hồ Thanh Tâm',
    role: UserRole.STUDENT,
    googleOnly: true,
    note: 'Tài khoản tạo bằng Google (không có mật khẩu) → KHÔNG đăng nhập bằng mật khẩu được; dùng để xem cách trang quản trị hiển thị tài khoản Google.',
  },
];

export const USERS: SeedUser[] = [...STAFF, ...buildStudents(), ...SPECIAL_STUDENTS];
export const USER_BY_KEY = new Map(USERS.map((u) => [u.key, u]));

/** hv(from)…hv(to) */
export const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => hv(from + i));
