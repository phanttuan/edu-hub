import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import { ACTIVE } from '../../common/soft-delete.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';

/**
 * Chỉ admin hoặc giáo viên sở hữu khóa học chứa bài học `:lessonId` mới đi tiếp.
 *
 * Guard chạy TRƯỚC interceptor (multer), nên người không có quyền bị chặn trước khi multer kịp ghi
 * tệp tạm xuống đĩa. Nếu chỉ kiểm tra trong service, bất kỳ tài khoản giáo viên nào (tự đăng ký được)
 * cũng đẩy được tới 20 tệp × UPLOAD_MAX_FILE_MB vào đĩa máy chủ mỗi request (rồi mới bị từ chối).
 * Service vẫn kiểm tra lại (khóa học lưu trữ, loại bài học...) — đây chỉ là chốt chặn sớm.
 */
@Injectable()
export class LessonOwnerGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const user = req.user;
    if (!user) throw new UnauthorizedException('Người dùng chưa được xác thực');

    const rawLessonId = req.params?.lessonId;
    const lessonId = parseBigIntParam(
      typeof rawLessonId === 'string' ? rawLessonId : '',
      'Mã bài học',
    );
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      select: { module: { select: { course: { select: { ownerId: true } } } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    if (user.role === UserRole.ADMIN) return true;
    if (user.role === UserRole.TEACHER && lesson.module.course.ownerId === BigInt(user.id)) {
      return true;
    }
    throw new ForbiddenException('Bạn không phải giáo viên phụ trách khóa học này');
  }
}
