import { ConflictException, Controller, Delete, Get, NotFoundException, Param, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AdminWritable } from '../../common/decorators/admin-writable.decorator.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { JobQueue } from '../../common/jobs/job-queue.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import { UserRole } from '../../generated/prisma/enums.js';

/** Giao diện có thể hỏi trạng thái định kỳ khi mất kết nối thời gian thực → nới hạn mức đọc */
const READ_THROTTLE = { default: { limit: 300, ttl: 60_000 } };

/**
 * Trạng thái việc nền (NC-A3). Chỉ người tạo việc hoặc quản trị viên được xem / hủy; việc của người khác trả 404
 * (không lộ việc có tồn tại hay không). Quản trị viên được hủy việc nên controller gắn @AdminWritable.
 */
@AdminWritable()
@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobQueue) {}

  private viewer(req: RequestWithUser) {
    return { id: BigInt(req.user!.id), isAdmin: req.user!.role === UserRole.ADMIN };
  }

  @Get(':id')
  @Throttle(READ_THROTTLE)
  async get(@Req() req: RequestWithUser, @Param('id') rawId: string) {
    const viewer = this.viewer(req);
    const job = await this.jobs.getJob(parseBigIntParam(rawId, 'Mã công việc'), viewer.id, viewer.isAdmin);
    if (!job) throw new NotFoundException('Không tìm thấy công việc');
    return job;
  }

  /** Hủy việc đang chờ / đang chạy; việc đang chạy tự dừng ở lần kiểm tra `isCancelled` kế tiếp */
  @Delete(':id')
  async cancel(@Req() req: RequestWithUser, @Param('id') rawId: string) {
    const viewer = this.viewer(req);
    const id = parseBigIntParam(rawId, 'Mã công việc');
    const job = await this.jobs.getJob(id, viewer.id, viewer.isAdmin);
    if (!job) throw new NotFoundException('Không tìm thấy công việc');
    if (!(await this.jobs.cancel(id, viewer.id, viewer.isAdmin))) {
      throw new ConflictException('Công việc đã kết thúc nên không thể hủy');
    }
    return { message: 'Đã hủy công việc', data: await this.jobs.getJob(id, viewer.id, viewer.isAdmin) };
  }
}
