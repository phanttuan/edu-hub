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
 * Chặn ghi vào khóa học theo trạng thái (áp dụng cho mọi vai trò, kể cả admin):
 * - BR-EDU-024: ARCHIVED là chỉ đọc → không tạo / sửa / xuất bản / đóng hoạt động.
 * - BR-EDU-023: CLOSED không cho tạo hoạt động mới (`creating: true`); hoạt động sẵn có vẫn quản lý được.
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
  if (course.status === CourseStatus.ARCHIVED) {
    throw new BadRequestException('Khóa học đã lưu trữ (chỉ đọc), không thể chỉnh sửa hoạt động');
  }
  if (options.creating && course.status === CourseStatus.CLOSED) {
    throw new BadRequestException('Khóa học đã đóng, không thể tạo hoạt động mới');
  }
}
