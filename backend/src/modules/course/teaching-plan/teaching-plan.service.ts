import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac } from 'node:crypto';
import { Prisma, type TeachingPlan } from '../../../generated/prisma/client.js';
import {
  CalendarEventScope,
  CourseStatus,
  LessonStatus,
  LessonType,
  UserRole,
} from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { assertCourseWritable } from '../../../common/utils/course-writable.js';
import { AiService } from '../../ai/ai.service.js';
import { AssignmentService } from '../../assignment/assignment.service.js';
import { QuizService } from '../../quiz/quiz.service.js';
import { LearningContentService } from '../../learning-content/learning-content.service.js';
import { CalendarService } from '../../calendar/calendar.service.js';
import { NotificationService } from '../../notification/notification.service.js';
import { NotificationMessages } from '../../notification/notification-messages.js';
import { sanitizeRichHtml } from '../../learning-content/utils/html-sanitizer.js';
import {
  addDays,
  planRecord,
  validatePlanInput,
  validatePlanWeeks,
  type TeachingPlanInput,
  type TeachingPlanWeek,
} from './teaching-plan.validation.js';
import { teachingPlanOperation } from './teaching-plan.operation.js';

interface Mapping {
  clientKey: string;
  kind: 'MODULE' | 'LESSON' | 'ASSIGNMENT' | 'QUIZ';
  id: string;
  moduleId: string;
  week: number;
  eventId?: string;
}
interface Provenance {
  requestId: string;
  proposalToken: string;
  input: TeachingPlanInput;
  proposal: TeachingPlanWeek[];
}
interface ApplyPayload {
  input: TeachingPlanInput;
  weeks: TeachingPlanWeek[];
  createCalendarEvents: boolean;
  applyKey: string;
  provenance?: Provenance;
}
const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dateOnly = (date: Date | null) =>
  date?.toISOString().slice(0, 10) ?? null;
const safeHtml = (value: string) =>
  sanitizeRichHtml(
    `<p>${value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`,
  );

@Injectable()
export class TeachingPlanService {
  private readonly logger = new Logger(TeachingPlanService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly learning: LearningContentService,
    private readonly assignments: AssignmentService,
    private readonly quizzes: QuizService,
    private readonly calendar: CalendarService,
    private readonly notifications: NotificationService,
  ) {}

  private async course(
    userId: bigint,
    courseId: bigint,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const course = await db.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (course.ownerId !== userId)
      throw new ForbiddenException('Bạn không phụ trách khóa học này');
    return course;
  }

  private proposalSecret() {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret) throw new Error('JWT_SECRET is required');
    return createHmac('sha256', secret)
      .update('teaching-plan-proposal:v1')
      .digest('hex');
  }

  async suggest(userId: bigint, courseId: bigint, raw: unknown) {
    const input = validatePlanInput(raw);
    const course = await this.course(userId, courseId);
    if (course.status !== CourseStatus.ACTIVE)
      throw new BadRequestException(
        'Chỉ lập lộ trình mới cho khóa đang hoạt động',
      );
    if (await this.prisma.teachingPlan.findUnique({ where: { courseId } }))
      throw new ConflictException('Khóa học đã có lộ trình gốc');
    const result = await this.ai.generateStructured({
      userId,
      input,
      operation: teachingPlanOperation(input),
      source: { courseId: String(courseId) },
    });
    const proposalToken = await this.jwt.signAsync(
      {
        purpose: 'teaching-plan-proposal:v1',
        userId: String(userId),
        courseId: String(courseId),
        requestId: result.requestId,
        hash: hash({ input, proposal: result.data }),
      },
      { secret: this.proposalSecret(), algorithm: 'HS256', expiresIn: '24h' },
    );
    return {
      input,
      proposal: result.data,
      requestId: result.requestId,
      proposalToken,
    };
  }

  private payload(raw: unknown): ApplyPayload {
    const data = planRecord(
      raw,
      ['input', 'weeks', 'createCalendarEvents', 'applyKey', 'provenance'],
      'yêu cầu áp dụng',
    );
    if (typeof data.createCalendarEvents !== 'boolean')
      throw new BadRequestException('Tùy chọn tạo lịch không hợp lệ');
    if (
      typeof data.applyKey !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        data.applyKey,
      )
    )
      throw new BadRequestException('Mã áp dụng không hợp lệ');
    const input = validatePlanInput(data.input);
    const weeks = validatePlanWeeks(
      data.weeks,
      input,
      data.createCalendarEvents,
    );
    let provenance: Provenance | undefined;
    if (data.provenance !== undefined) {
      const source = planRecord(
        data.provenance,
        ['requestId', 'proposalToken', 'input', 'proposal'],
        'nguồn AI',
      );
      if (
        typeof source.requestId !== 'string' ||
        !/^[1-9]\d{0,18}$/.test(source.requestId) ||
        BigInt(source.requestId) > 9_223_372_036_854_775_807n ||
        typeof source.proposalToken !== 'string' ||
        source.proposalToken.length > 4096
      )
        throw new BadRequestException('Nguồn AI không hợp lệ');
      const sourceInput = validatePlanInput(source.input);
      provenance = {
        requestId: source.requestId,
        proposalToken: source.proposalToken,
        input: sourceInput,
        proposal: validatePlanWeeks(source.proposal, sourceInput, false),
      };
    }
    return {
      input,
      weeks,
      createCalendarEvents: data.createCalendarEvents,
      applyKey: data.applyKey.toLowerCase(),
      provenance,
    };
  }

  private async verifyProvenance(
    provenance: Provenance,
    userId: bigint,
    courseId: bigint,
    tx: Prisma.TransactionClient,
  ) {
    try {
      const claims = await this.jwt.verifyAsync(provenance.proposalToken, {
        secret: this.proposalSecret(),
        algorithms: ['HS256'],
      });
      if (
        claims.purpose !== 'teaching-plan-proposal:v1' ||
        claims.userId !== String(userId) ||
        claims.courseId !== String(courseId) ||
        claims.requestId !== provenance.requestId ||
        claims.hash !==
          hash({ input: provenance.input, proposal: provenance.proposal })
      )
        throw new Error();
      const log = await tx.aiRequestLog.findFirst({
        where: {
          id: BigInt(provenance.requestId),
          userId,
          feature: 'GV_1',
          status: 'SUCCESS',
        },
        select: { id: true },
      });
      if (!log) throw new Error();
    } catch {
      throw new BadRequestException(
        'Nguồn AI không hợp lệ hoặc đã hết hạn. Có thể áp dụng như lộ trình thủ công.',
      );
    }
  }

  async apply(userId: bigint, courseId: bigint, raw: unknown) {
    const payload = this.payload(raw);
    const { input, weeks, createCalendarEvents, provenance } = payload;
    const payloadHash = hash({
      input,
      weeks,
      createCalendarEvents,
      provenance: provenance
        ? {
            requestId: provenance.requestId,
            input: provenance.input,
            proposal: provenance.proposal,
          }
        : null,
    });
    await this.course(userId, courseId);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM courses WHERE id = ${courseId} FOR UPDATE`;
            const course = await this.course(userId, courseId, tx);
            const existing = await tx.teachingPlan.findUnique({
              where: { courseId },
            });
            if (existing) {
              if (
                existing.applyKey === payload.applyKey &&
                existing.payloadHash === payloadHash
              )
                return { plan: existing, replayed: true };
              throw new ConflictException(
                'Khóa học đã có lộ trình gốc hoặc mã áp dụng không khớp. Hãy tải lại lộ trình.',
              );
            }
            await assertCourseWritable(tx, courseId, { creating: true });
            if (provenance)
              await this.verifyProvenance(provenance, userId, courseId, tx);
            const endDate = addDays(input.startDate, input.weekCount * 7 - 1);
            if (
              (course.startDate &&
                dateOnly(course.startDate) !== input.startDate) ||
              (course.endDate && dateOnly(course.endDate) !== endDate) ||
              (course.weekCount !== null &&
                course.weekCount !== input.weekCount)
            )
              throw new ConflictException(
                'Ngày học đã thay đổi. Hãy tải lại thông tin khóa học.',
              );
            const mappings: Mapping[] = [];
            for (const [index, week] of weeks.entries()) {
              const module = await this.learning.createModule(
                userId,
                UserRole.TEACHER,
                courseId,
                { title: week.title },
                tx,
              );
              await tx.module.update({
                where: { id: module.id },
                data: { plannedWeek: index + 1 },
              });
              mappings.push({
                clientKey: `week-${index + 1}`,
                kind: 'MODULE',
                id: String(module.id),
                moduleId: String(module.id),
                week: index + 1,
              });
              // Đề có nhóm hiển thị riêng; giữ thứ tự lesson/assignment như preview.
              for (const item of week.items) {
                let id: string;
                if (item.kind === 'LESSON') {
                  const lesson = await this.learning.createLesson(
                    userId,
                    UserRole.TEACHER,
                    module.id,
                    {
                      type: LessonType.PAGE,
                      title: item.title,
                      content: safeHtml(item.summary || item.title),
                      status: LessonStatus.DRAFT,
                    },
                    tx,
                  );
                  id = String(lesson.id);
                } else if (item.kind === 'ASSIGNMENT') {
                  const assignment = await this.assignments.create(
                    userId,
                    courseId,
                    {
                      moduleId: String(module.id),
                      title: item.title,
                      description: safeHtml(item.summary),
                      maxScore: item.maxScore!,
                      openAt: item.openAt!,
                      dueAt: item.dueAt!,
                    },
                    tx,
                  );
                  id = String(assignment.id);
                } else {
                  const quiz = await this.quizzes.create(
                    userId,
                    courseId,
                    {
                      moduleId: String(module.id),
                      title: item.title,
                      instructions: safeHtml(item.summary),
                      openAt: item.openAt!,
                      dueAt: item.dueAt!,
                      scoringEnabled: item.scoringEnabled,
                    },
                    tx,
                  );
                  id = String(quiz.id);
                }
                const mapping: Mapping = {
                  clientKey: item.clientKey,
                  kind: item.kind,
                  id,
                  moduleId: String(module.id),
                  week: index + 1,
                };
                if (createCalendarEvents && item.kind === 'QUIZ') {
                  const event = await this.calendar.createEvent(
                    { id: userId, role: UserRole.TEACHER },
                    {
                      title: item.title,
                      scope: CalendarEventScope.COURSE,
                      courseId: String(courseId),
                      startAt: item.milestoneStartAt!,
                      endAt: item.milestoneEndAt!,
                      linkedType: 'QUIZ',
                      linkedId: id,
                    },
                    tx,
                  );
                  mapping.eventId = String(event.id);
                }
                mappings.push(mapping);
              }
            }
            await tx.course.update({
              where: { id: courseId },
              data: {
                startDate: new Date(`${input.startDate}T00:00:00Z`),
                endDate: new Date(`${endDate}T00:00:00Z`),
                weekCount: input.weekCount,
              },
            });
            const plan = await tx.teachingPlan.create({
              data: {
                courseId,
                createdBy: userId,
                startDate: new Date(`${input.startDate}T00:00:00Z`),
                endDate: new Date(`${endDate}T00:00:00Z`),
                weekCount: input.weekCount,
                sessionsPerWeek: input.sessionsPerWeek,
                inputSnapshot: json(input),
                appliedSnapshot: json({
                  version: 1,
                  weeks,
                  createCalendarEvents,
                }),
                proposedSnapshot: provenance
                  ? json({
                      input: provenance.input,
                      weeks: provenance.proposal,
                    })
                  : Prisma.DbNull,
                origin: provenance ? 'AI' : 'MANUAL',
                aiRequestId: provenance ? BigInt(provenance.requestId) : null,
                applyKey: payload.applyKey,
                payloadHash,
                createdMappings: json(mappings),
              },
            });
            return { plan, replayed: false };
          },
          { timeout: 60_000 },
        );
        await this.afterCommit(result.plan);
        return { replayed: result.replayed, plan: this.format(result.plan) };
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2002', 'P2034'].includes(error.code)
        ) {
          if (attempt < 2) continue;
          throw new ConflictException(
            'Nội dung khóa học vừa thay đổi hoặc mã áp dụng đã được dùng. Hãy tải lại.',
          );
        }
        throw error;
      }
    }
    throw new ConflictException('Không thể áp dụng lộ trình');
  }

  private async afterCommit(plan: TeachingPlan) {
    try {
      await this.learning.invalidateCourseCache(plan.courseId);
    } catch {
      this.logger.warn(`TEACHING_PLAN_CACHE_FAILED planId=${plan.id}`);
    }
    try {
      const mappings = plan.createdMappings as unknown as Mapping[];
      const ids = mappings.flatMap((m) =>
        m.eventId ? [BigInt(m.eventId)] : [],
      );
      if (ids.length) {
        const events = await this.prisma.calendarEvent.findMany({
          where: { id: { in: ids }, courseId: plan.courseId },
        });
        for (const event of events)
          await this.notifications.notifyCourseStudents(
            plan.courseId,
            NotificationMessages.courseEventCreated(event),
          );
      }
    } catch {
      this.logger.warn(`TEACHING_PLAN_NOTIFICATION_FAILED planId=${plan.id}`);
    }
  }

  private format(plan: TeachingPlan) {
    return {
      id: String(plan.id),
      courseId: String(plan.courseId),
      applyKey: plan.applyKey,
      createdAt: plan.createdAt.toISOString(),
      startDate: dateOnly(plan.startDate),
      endDate: dateOnly(plan.endDate),
      weekCount: plan.weekCount,
      sessionsPerWeek: plan.sessionsPerWeek,
      input: plan.inputSnapshot,
      snapshot: plan.appliedSnapshot,
      origin: plan.origin,
      mappings: plan.createdMappings,
    };
  }

  async get(userId: bigint, courseId: bigint) {
    const course = await this.course(userId, courseId);
    const plan = await this.prisma.teachingPlan.findUnique({
      where: { courseId },
    });
    const context = {
      id: String(course.id),
      name: course.name,
      status: course.status,
      startDate: dateOnly(course.startDate),
      endDate: dateOnly(course.endDate),
      weekCount: course.weekCount,
    };
    if (!plan) return { course: context, plan: null };
    const mappings = plan.createdMappings as unknown as Mapping[];
    const ids = (kind: Mapping['kind']) =>
      mappings.filter((m) => m.kind === kind).map((m) => BigInt(m.id));
    const [modules, lessons, assignments, quizzes, events] = await Promise.all([
      this.prisma.module.findMany({
        where: { courseId, id: { in: ids('MODULE') } },
        select: { id: true },
      }),
      this.prisma.lesson.findMany({
        where: { module: { courseId }, id: { in: ids('LESSON') } },
        select: { id: true },
      }),
      this.prisma.assignment.findMany({
        where: { courseId, id: { in: ids('ASSIGNMENT') } },
        select: { id: true },
      }),
      this.prisma.quiz.findMany({
        where: { courseId, id: { in: ids('QUIZ') } },
        select: { id: true },
      }),
      this.prisma.calendarEvent.findMany({
        where: {
          courseId,
          id: {
            in: mappings.flatMap((m) => (m.eventId ? [BigInt(m.eventId)] : [])),
          },
        },
        select: { id: true },
      }),
    ]);
    const present = {
      MODULE: new Set(modules.map((m) => String(m.id))),
      LESSON: new Set(lessons.map((m) => String(m.id))),
      ASSIGNMENT: new Set(assignments.map((m) => String(m.id))),
      QUIZ: new Set(quizzes.map((m) => String(m.id))),
    };
    const eventIds = new Set(events.map((event) => String(event.id)));
    return {
      course: context,
      plan: {
        ...this.format(plan),
        mappings: mappings.map((m) => ({
          ...m,
          exists: present[m.kind].has(m.id),
          eventExists: m.eventId ? eventIds.has(m.eventId) : undefined,
        })),
      },
    };
  }
}
