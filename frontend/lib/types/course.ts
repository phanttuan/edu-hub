import type { TeacherClass } from './teacher';
import type { StudentClass, StudentClassStatus } from './student';
import { translate } from '../i18n';
import { formatDate } from '../format-date';
import type { Paginated } from './pagination';

export type BackendCourseStatus = 'ACTIVE' | 'CLOSED' | 'ARCHIVED';

/** Nhãn trạng thái khóa học dùng chung cho mọi màn hình */
export const COURSE_STATUS_LABEL: Record<BackendCourseStatus, string> = {
  get ACTIVE() {
    return translate('courseStatus.ACTIVE');
  },
  get CLOSED() {
    return translate('courseStatus.CLOSED');
  },
  get ARCHIVED() {
    return translate('courseStatus.ARCHIVED');
  },
};

export interface CourseDto {
  startDate?: string | null;
  endDate?: string | null;
  weekCount?: number | null;
  id: string;
  ownerId: string;
  /** Chỉ máy chủ trả cho giáo viên / admin — với học viên trường này không có (CS-22); giữ kiểu string cho mã cũ */
  courseCode: string;
  name: string;
  description?: string | null;
  status: BackendCourseStatus;
  /** Nhận học viên mới bằng mã khóa học (CS-21) */
  joinEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: {
    enrollments?: number;
    modules?: number;
    assignments?: number;
    quizzes?: number;
  };
  owner?: {
    id: string;
    fullName: string;
    email: string;
    avatarUrl?: string | null;
  };
}

export interface CreateCoursePayload {
  name: string;
  description?: string;
}

export interface UpdateCoursePayload {
  name?: string;
  description?: string;
  joinEnabled?: boolean;
}

export interface UpdateCourseStatusPayload {
  status: BackendCourseStatus;
}

export interface CourseListResponse {
  items: CourseDto[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface CourseMemberDto {
  id: string;
  fullName: string;
  /** Chỉ có khi người xem là chủ khóa / admin (hoặc là chính mình) — email bạn học được ẩn */
  email?: string;
  avatarUrl?: string | null;
  status?: string;
  joinedAt?: string;
  removedAt?: string | null;
}

/** Bộ lọc danh sách thành viên (NC-A2 — phân trang, tìm kiếm ở máy chủ) */
export type CourseMemberStatusFilter = 'ACTIVE' | 'REMOVED';

export interface CourseMembersQuery {
  page?: number;
  limit?: number;
  /** Họ tên (chủ khóa học / quản trị viên tìm được cả theo email) */
  search?: string;
  /** REMOVED chỉ dành cho chủ khóa học / quản trị viên */
  status?: CourseMemberStatusFilter;
}

export interface CourseMembersResponse extends Paginated<CourseMemberDto> {
  owner: CourseMemberDto | null;
  /** Số học viên đã bị gỡ — chỉ trả cho chủ khóa học / quản trị viên */
  removedCount?: number;
}

// =========================================================================
// THÙNG RÁC KHÓA HỌC (NC-A5)
// =========================================================================

export type TrashItemType = 'module' | 'lesson' | 'assignment' | 'quiz';

export interface TrashItemDto {
  type: TrashItemType;
  id: string;
  title: string;
  moduleId: string | null;
  moduleTitle: string | null;
  /** Chủ đề chứa mục này cũng đang ở thùng rác → phải khôi phục chủ đề trước */
  moduleTrashed: boolean;
  deletedAt: string;
  deletedBy: { id: string; fullName: string } | null;
  /** Thời điểm hệ thống xóa hẳn (nếu không còn dữ liệu học tập) */
  purgeAt: string;
  /** Chỉ với chủ đề: số mục bị xóa cùng lúc, được khôi phục cùng chủ đề */
  contents?: { lessons: number; assignments: number; quizzes: number };
}

export interface CourseTrashResponse {
  items: TrashItemDto[];
  retentionDays: number;
}

export function mapCourseDtoToTeacherClass(dto: CourseDto): TeacherClass {
  const statusMap: Record<BackendCourseStatus, 'active' | 'closed' | 'archived'> = {
    ACTIVE: 'active',
    CLOSED: 'closed',
    ARCHIVED: 'archived',
  };

  const gradients = [
    'from-blue-100 via-sky-100 to-slate-200',
    'from-emerald-100 via-teal-100 to-slate-200',
    'from-amber-100 via-orange-100 to-slate-200',
    'from-purple-100 via-indigo-100 to-slate-200',
    'from-rose-100 via-pink-100 to-slate-200',
  ];
  const emojis = ['📚', '💻', '📐', '🔬', '🎨', '🌐', '🧠'];
  const hash = Math.abs(dto.name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0));
  const coverGradient = gradients[hash % gradients.length];
  const coverEmoji = emojis[hash % emojis.length];

  // NC-C6: định dạng ngày dùng chung (lib/format-date); ngày sai → giữ chuỗi gốc như trước
  const formattedDate = formatDate(dto.updatedAt, dto.updatedAt);

  return {
    id: dto.id,
    code: dto.courseCode ?? '',
    name: dto.name,
    joinEnabled: dto.joinEnabled ?? true,
    studentCount: dto._count?.enrollments ?? 0,
    courseCount: dto._count?.modules ?? 0,
    assignmentCount: dto._count?.assignments ?? 0,
    quizCount: dto._count?.quizzes ?? 0,
    updatedAt: formattedDate,
    status: statusMap[dto.status] ?? 'active',
    coverGradient,
    coverEmoji,
    description: dto.description ?? '',
  };
}

export function mapCourseDtoToStudentClass(dto: CourseDto): StudentClass {
  const gradients = [
    'from-blue-600 via-indigo-600 to-sky-600',
    'from-emerald-600 via-teal-600 to-cyan-600',
    'from-amber-600 via-orange-600 to-red-500',
    'from-purple-600 via-violet-600 to-indigo-600',
    'from-rose-600 via-pink-600 to-purple-600',
    'from-cyan-600 via-blue-600 to-indigo-600',
  ];
  const emojis = ['📚', '💻', '📐', '🔬', '🎨', '🌐', '🧠', '⚡'];
  const hash = Math.abs(dto.name.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0));
  const coverGradient = gradients[hash % gradients.length];
  const coverEmoji = emojis[hash % emojis.length];

  const status: StudentClassStatus = dto.status === 'ACTIVE' ? 'studying' : 'finished';

  return {
    id: dto.id,
    code: '',
    name: dto.name,
    teacher: dto.owner?.fullName || translate('roles.TEACHER'),
    status,
    memberCount: dto._count?.enrollments ?? 0,
    coverGradient,
    coverEmoji,
    coverImageUrl: null,
    progress: 0,
    lessonsDone: 0,
    lessonsTotal: dto._count?.modules ?? 0,
    currentScore: null,
    assignmentNote: dto._count?.assignments
      ? translate('courseStatus.assignmentCount', { count: dto._count.assignments })
      : undefined,
    quizNote: dto._count?.quizzes
      ? translate('courseStatus.quizCount', { count: dto._count.quizzes })
      : undefined,
  };
}

