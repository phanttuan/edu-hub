import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { FileUploads } from '../../common/files/file-uploads.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { SignUploadDto } from './dto/sign-upload.dto.js';

/**
 * Cấp chữ ký tải tệp thẳng lên kho (NC-A8). Cần đăng nhập (JwtAuthGuard toàn cục); quyền trên đối tượng đích
 * (bài học, bài tập…) do API nghiệp vụ kiểm tra khi dùng tệp. Quản trị viên chỉ xem nội dung nên không ký được.
 */
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: FileUploads) {}

  @Post('sign')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  sign(@Req() req: RequestWithUser, @Body() dto: SignUploadDto) {
    return this.uploads.sign(BigInt(req.user!.id), dto);
  }
}
