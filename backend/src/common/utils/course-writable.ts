import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CourseStatus } from '../../generated/prisma/enums.js';

interface CourseLookup {
  course: {
    findUnique(args: {
      where: { id: bigint };
      select: { status: true };
    }): Promise<{ status: CourseStatus } | null>;
  };
}

/**
 * Quy tắc ghi thống nhất theo trạng thái khóa học (CS-21) — mọi module (bài học, tệp, bài tập, đề kiểm tra,
 * kế hoạch giảng dạy, phân tích học tập…) đều gọi hàm này, áp dụng cho mọi vai trò kể cả admin:
 *
 * | Trạng thái | Ý nghĩa         | Tạo mới hoạt động / chủ đề / ghi danh | Sửa, chấm điểm, quản lý cái đã có | Học viên |
 * |------------|-----------------|----------------------------------------|-----------------------------------|----------|
 * | ACTIVE     | Đang diễn ra    | Được                                   | Được                              | Học bình thường |
 * | CLOSED     | Đã kết thúc     | KHÔNG (`creating: true` bị chặn)       | Được (chấm bài, sửa điểm, sửa nội dung) | Vẫn xem lại được |
 * | ARCHIVED   | Lưu trữ         | KHÔNG                                  | KHÔNG — chỉ đọc                   | Vẫn xem lại được |
 *
 * Việc nhận học viên mới bằng mã khóa học là cờ riêng `Course.joinEnabled`, không phụ thuộc trạng thái
 * (khóa ACTIVE có thể tạm ngừng nhận học viên mà vẫn giao bài bình thường).
 */
export async function assertCourseWritable(
  prisma: CourseLookup,
  courseId: bigint,
  options: { creating?: boolean } = {},
): Promise<void> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { status: true },
  });
  if (!course) throw new NotFoundException('Khóa học không tồn tại');
  assertCourseStatusWritable(course.status, options);
}

/** Phiên bản đồng bộ khi đã có sẵn trạng thái khóa học (tránh truy vấn lại) */
export function assertCourseStatusWritable(status: CourseStatus, options: { creating?: boolean } = {}): void {
  if (status === CourseStatus.ARCHIVED) {
    throw new BadRequestException('Khóa học đã lưu trữ (chỉ đọc), không thể chỉnh sửa');
  }
  if (options.creating && status === CourseStatus.CLOSED) {
    throw new BadRequestException(
      'Khóa học đã kết thúc, không thể tạo hoạt động hoặc nội dung mới. Nội dung đã có vẫn chỉnh sửa và chấm điểm được.',
    );
  }
}
