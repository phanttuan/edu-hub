import { Controller, Get, Header, Inject, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { AiQuotaService } from './ai-quota.service.js';

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(@Inject(AiQuotaService) private readonly quota: AiQuotaService) {}

  /** NC-D4: số lượt AI còn lại hôm nay của người dùng hiện tại (limit/remaining = null: không giới hạn) */
  @Get('quota')
  @Header('Cache-Control', 'private, no-store')
  async getQuota(@Req() req: RequestWithUser) {
    return {
      message: 'Hạn mức AI hôm nay',
      data: await this.quota.status(BigInt(req.user!.id), req.user!.role),
    };
  }
}
