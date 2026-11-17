import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { CourseOwnerGuard } from '../../../common/guards/course-owner.guard.js';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { UserRole } from '../../../generated/prisma/enums.js';
import type { RequestWithCourseContext } from '../../../common/interfaces/request-with-user.interface.js';
import { TeachingPlanService } from './teaching-plan.service.js';

@Controller('courses/:courseId/teaching-plan')
@UseGuards(JwtAuthGuard, RolesGuard, CourseOwnerGuard)
@Roles(UserRole.TEACHER)
export class TeachingPlanController {
  constructor(
    @Inject(TeachingPlanService) private readonly plans: TeachingPlanService,
  ) {}

  @Get()
  async get(@Req() req: RequestWithCourseContext) {
    return { data: await this.plans.get(BigInt(req.user!.id), req.course!.id) };
  }

  @Post('suggest')
  @HttpCode(200)
  async suggest(@Req() req: RequestWithCourseContext, @Body() body: unknown) {
    return {
      data: await this.plans.suggest(
        BigInt(req.user!.id),
        req.course!.id,
        body,
      ),
    };
  }

  @Post('apply')
  async apply(
    @Req() req: RequestWithCourseContext,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.plans.apply(
      BigInt(req.user!.id),
      req.course!.id,
      body,
    );
    response.status(result.replayed ? 200 : 201);
    return { data: result };
  }
}
