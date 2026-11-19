import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { CourseOwnerGuard } from '../../../common/guards/course-owner.guard.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import type { RequestWithCourseContext } from '../../../common/interfaces/request-with-user.interface.js';
import { LearningAnalysisService } from './learning-analysis.service.js';
import { LearningFollowUpService } from './learning-follow-up.service.js';
import {
  ApproveLearningSkillDto,
  CreateLearningFollowUpDto,
  LinkLearningQuizDto,
} from './learning-follow-up.dto.js';
import { parseBigIntParam } from '../../../common/utils/parse-bigint-param.js';

@Controller('courses/:courseId/learning-analysis')
@UseGuards(JwtAuthGuard, RolesGuard, CourseOwnerGuard)
@Roles('TEACHER')
export class LearningAnalysisController {
  constructor(
    @Inject(LearningAnalysisService)
    private readonly analysis: LearningAnalysisService,
    @Inject(LearningFollowUpService)
    private readonly followUps: LearningFollowUpService,
  ) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async get(@Req() req: RequestWithCourseContext) {
    return {
      message: 'Tình hình học tập của lớp',
      data: await this.analysis.get(req.course!.id),
    };
  }

  @Post('interpret')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  async interpret(@Req() req: RequestWithCourseContext) {
    return {
      message: 'Phân tích tình hình học tập của lớp',
      data: await this.analysis.interpret(req.course!.id, BigInt(req.user!.id)),
    };
  }

  @Get('follow-ups')
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: RequestWithCourseContext) {
    return this.followUps.list(req.course!.id);
  }

  @Post('follow-ups')
  create(
    @Req() req: RequestWithCourseContext,
    @Body() dto: CreateLearningFollowUpDto,
  ) {
    return this.followUps.create(req.course!.id, dto);
  }

  @Put('follow-ups/:id/quiz')
  async link(
    @Req() req: RequestWithCourseContext,
    @Param('id') id: string,
    @Body() dto: LinkLearningQuizDto,
  ) {
    await this.followUps.link(
      req.course!.id,
      parseBigIntParam(id, 'groupId'),
      dto.quizId,
    );
    return { linked: true };
  }

  @Get('skills')
  @Header('Cache-Control', 'private, no-store')
  catalog(@Req() req: RequestWithCourseContext) {
    return this.followUps.catalog(req.course!.id);
  }

  @Put('questions/:id/skill')
  async approve(
    @Req() req: RequestWithCourseContext,
    @Param('id') id: string,
    @Body() dto: ApproveLearningSkillDto,
  ) {
    await this.followUps.approveSkill(
      req.course!.id,
      parseBigIntParam(id, 'questionId'),
      dto.name,
    );
    return { approved: true };
  }

  @Post('questions/:id/suggest-skill')
  suggest(@Req() req: RequestWithCourseContext, @Param('id') id: string) {
    return this.followUps.suggestSkill(
      req.course!.id,
      BigInt(req.user!.id),
      parseBigIntParam(id, 'questionId'),
    );
  }

  @Post('questions/:id/measurement-draft')
  draft(@Req() req: RequestWithCourseContext, @Param('id') id: string) {
    return this.followUps.draftQuestion(
      req.course!.id,
      BigInt(req.user!.id),
      parseBigIntParam(id, 'questionId'),
    );
  }
}
