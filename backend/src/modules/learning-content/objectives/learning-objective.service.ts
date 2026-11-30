import { BadRequestException, Inject, Injectable, NotFoundException, OnModuleInit, Optional } from '@nestjs/common';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { CourseStatus, LessonType } from '../../../generated/prisma/enums.js';
import { AiService } from '../../ai/ai.service.js';
import { LearningContentService } from '../learning-content.service.js';
import { htmlToPlainText } from '../utils/html-sanitizer.js';
import type { LearningObjectiveItemDto } from './learning-objective.dto.js';
import { objectiveKey, suggestObjectivesOperation } from './learning-objective.operation.js';
import { ACTIVE } from '../../../common/soft-delete.js';

/** Số bài học và độ dài trích đoạn mỗi bài gửi cho AI — đủ ngữ cảnh mà không vượt giới hạn đầu vào */
const LESSONS_FOR_AI = 15;
const EXCERPT_CHARS = 600;

const OBJECTIVE_SELECT = { id: true, content: true, bloomLevel: true, orderIndex: true } as const;

/** Việc nền gợi ý mục tiêu học tập bằng AI (NC-D1) */
export const SUGGEST_OBJECTIVES_JOB = 'ai.objective-suggest';
type SuggestObjectivesJobPayload = { courseId: string; moduleId: string; userId: string };

/**
 * Mục tiêu học tập của từng chủ đề (CH-166).
 * Giáo viên phụ trách lưu danh sách mục tiêu; AI chỉ gợi ý, không lưu gì cho tới khi giáo viên bấm lưu.
 * Quyền giáo viên phụ trách do CourseOwnerGuard kiểm ở controller; service kiểm thêm chủ đề thuộc khóa
 * học và khóa học chưa lưu trữ.
 */
@Injectable()
export class LearningObjectiveService implements OnModuleInit {
  private readonly aiJobs: AiJobRunner;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(LearningContentService) private readonly content: LearningContentService,
    // Hàng đợi việc nền AI (NC-D1) — AiModule cung cấp; tùy chọn để unit test cũ không phải truyền
    @Optional() @Inject(AiJobRunner) aiJobs?: AiJobRunner,
  ) {
    this.aiJobs = aiJobs ?? new AiJobRunner();
  }

  onModuleInit() {
    this.aiJobs.register<SuggestObjectivesJobPayload>(SUGGEST_OBJECTIVES_JOB, (payload) =>
      this.suggestNow(BigInt(payload.courseId), BigInt(payload.moduleId), BigInt(payload.userId)),
    );
  }

  private async editableModule(courseId: bigint, moduleId: bigint) {
    const module = await this.prisma.module.findFirst({
      where: { id: moduleId, courseId, ...ACTIVE },
      select: { id: true, title: true, course: { select: { name: true, status: true } } },
    });
    if (!module) throw new NotFoundException('Chủ đề không tồn tại trong khóa học này');
    if (module.course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ nên không thể sửa mục tiêu học tập');
    }
    return module;
  }

  async save(courseId: bigint, moduleId: bigint, userId: bigint, items: LearningObjectiveItemDto[]) {
    await this.editableModule(courseId, moduleId);

    const keys = items.map((item) => objectiveKey(item.content));
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('Có mục tiêu bị trùng nội dung. Hãy gộp hoặc xóa bớt.');
    }

    // Mã gợi ý AI chỉ được nhận khi đúng là lần gợi ý mục tiêu thành công của chính giáo viên này
    const aiRequestIds = [...new Set(items.flatMap((item) => (item.aiRequestId ? [BigInt(item.aiRequestId)] : [])))];
    if (aiRequestIds.length) {
      // Mã gợi ý phải là lần gợi ý cho đúng chủ đề này
      const found = await this.prisma.aiRequestLog.count({
        where: { id: { in: aiRequestIds }, userId, feature: 'GV_2', status: 'SUCCESS', source: { path: ['moduleId'], equals: moduleId.toString() } },
      });
      if (found !== aiRequestIds.length) throw new BadRequestException('Mã gợi ý AI không hợp lệ');
    }

    const keptIds = items.flatMap((item) => (item.id ? [BigInt(item.id)] : []));
    if (new Set(keptIds).size !== keptIds.length) throw new BadRequestException('Danh sách mục tiêu bị lặp mã');

    const saved = await this.prisma.$transaction(async (tx) => {
      // Khóa hàng chủ đề: hai lần lưu cùng lúc chạy lần lượt, không sinh mục tiêu trùng / vượt giới hạn
      await tx.$queryRaw`SELECT id FROM modules WHERE id = ${moduleId} FOR UPDATE`;
      // Mục tiêu đang có được cập nhật tại chỗ (giữ mã → câu hỏi đã gắn vẫn còn liên kết);
      // mục không còn trong danh sách bị xóa, câu hỏi gắn với nó trở về "chưa gắn mục tiêu".
      const current = await tx.learningObjective.findMany({ where: { moduleId }, select: { id: true } });
      const currentIds = new Set(current.map((row) => row.id));
      if (keptIds.some((id) => !currentIds.has(id))) {
        throw new BadRequestException('Danh sách mục tiêu đã thay đổi. Hãy tải lại trang rồi thử lại.');
      }
      await tx.learningObjective.deleteMany({ where: { moduleId, id: { notIn: keptIds } } });
      for (const [index, item] of items.entries()) {
        if (item.id) {
          await tx.learningObjective.update({
            where: { id: BigInt(item.id) },
            data: { content: item.content, bloomLevel: item.bloomLevel, orderIndex: index },
          });
        } else {
          await tx.learningObjective.create({
            data: {
              moduleId,
              content: item.content,
              bloomLevel: item.bloomLevel,
              orderIndex: index,
              aiRequestId: item.aiRequestId ? BigInt(item.aiRequestId) : null,
              createdBy: userId,
            },
          });
        }
      }
      return tx.learningObjective.findMany({ where: { moduleId }, orderBy: { orderIndex: 'asc' }, select: OBJECTIVE_SELECT });
    });
    // Mục tiêu hiển thị trong cây nội dung khóa học → bỏ cache để học viên thấy ngay
    await this.content.invalidateCourseCache(courseId);
    return saved;
  }

  /**
   * Gợi ý mục tiêu bằng AI chạy nền (NC-D1): kiểm tra quyền / đầu vào và hạn mức AI ngay (lỗi → 4xx), rồi xếp
   * việc vào hàng đợi `ai`. Bấm lại khi việc cũ chưa xong → trả lại đúng mã việc đó (không gọi AI lần nữa).
   * Kết quả việc (`job.result`) có dạng `{ suggestions, requestId }` như phản hồi đồng bộ trước đây.
   */
  async requestSuggest(courseId: bigint, moduleId: bigint, userId: bigint) {
    const { request } = await this.buildSuggestRequest(courseId, moduleId, userId);
    await this.ai.preflight(request);
    const { jobId } = await this.aiJobs.enqueue<SuggestObjectivesJobPayload>({
      type: SUGGEST_OBJECTIVES_JOB,
      userId,
      payload: { courseId: courseId.toString(), moduleId: moduleId.toString(), userId: userId.toString() },
      lock: {
        key: `objective-suggest:${userId}:${moduleId}`,
        mode: 'join',
        busyMessage: 'AI đang gợi ý mục tiêu cho chủ đề này. Vui lòng chờ kết quả.',
      },
    });
    return { jobId };
  }

  /** Thân việc nền: dựng lại yêu cầu (dữ liệu mới nhất, kiểm tra quyền lần nữa) rồi gọi AI */
  async suggestNow(courseId: bigint, moduleId: bigint, userId: bigint) {
    const { request, existing } = await this.buildSuggestRequest(courseId, moduleId, userId);
    const { data, requestId } = await this.ai.generateStructured(request);

    // Bỏ gợi ý trùng mục tiêu đã có (AI đôi khi lặp lại dù đã được dặn)
    const taken = new Set(existing.map((content) => objectiveKey(content)));
    const suggestions = data.filter((item) => !taken.has(objectiveKey(item.content)));
    return { suggestions, requestId };
  }

  private async buildSuggestRequest(courseId: bigint, moduleId: bigint, userId: bigint) {
    const module = await this.editableModule(courseId, moduleId);
    const [lessons, existing] = await Promise.all([
      this.prisma.lesson.findMany({
        where: { moduleId, type: { not: LessonType.LABEL }, ...ACTIVE },
        orderBy: { orderIndex: 'asc' },
        take: LESSONS_FOR_AI,
        select: { title: true, type: true, description: true, content: true },
      }),
      this.prisma.learningObjective.findMany({ where: { moduleId }, orderBy: { orderIndex: 'asc' }, select: { content: true } }),
    ]);
    if (!lessons.length) {
      throw new BadRequestException('Chủ đề chưa có bài học nào. Hãy thêm bài học trước khi nhờ AI gợi ý mục tiêu.');
    }

    const request = {
      userId,
      operation: suggestObjectivesOperation,
      source: { courseId: courseId.toString(), moduleId: moduleId.toString() },
      input: {
        courseName: module.course.name,
        moduleTitle: module.title,
        lessons: lessons.map((lesson) => ({
          title: lesson.title,
          // Chỉ bài dạng trang có nội dung văn bản; bài tệp / liên kết chỉ dùng tiêu đề và mô tả
          excerpt: htmlToPlainText(lesson.type === LessonType.PAGE ? lesson.content || lesson.description : lesson.description)
            .slice(0, EXCERPT_CHARS),
        })),
        existing: existing.map((item) => item.content).slice(0, 10),
      },
    };
    return { request, existing: existing.map((item) => item.content) };
  }
}
