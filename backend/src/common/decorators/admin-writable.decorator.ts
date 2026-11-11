import { SetMetadata } from '@nestjs/common';

export const ADMIN_WRITABLE_KEY = 'adminWritable';

/**
 * Quản trị viên chỉ được XEM nội dung khóa học (bài học, bài tập, đề, bài nộp, sổ điểm...),
 * không được tạo / sửa / xóa / chấm. JwtAuthGuard chặn mọi request ghi (POST/PUT/PATCH/DELETE)
 * của ADMIN, trừ controller / route gắn decorator này: trang quản trị và dữ liệu của chính admin
 * (hồ sơ, thông báo, lịch cá nhân). Route mới mặc định bị chặn với admin.
 */
export const AdminWritable = () => SetMetadata(ADMIN_WRITABLE_KEY, true);
