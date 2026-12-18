import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { AiJobRunner, type AiJobEnqueued } from '../../ai/ai-job.helper.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AiService } from '../../ai/ai.service.js';
import { ACTIVE } from '../../../common/soft-delete.js';
import { assertCourseWritable } from '../../../common/utils/course-writable.js';
import { parseBigIntParam } from '../../../common/utils/parse-bigint-param.js';
import { parseSnapshot } from '../../quiz-attempt/quiz-grading.js';
import {
  readSkill,
  skillScores,
  type Criterion,
  type FindingMember,
} from './learning-findings.js';
import { readLearningSnapshot } from './learning-analysis.snapshot.js';
import type { CreateLearningFollowUpDto } from './learning-follow-up.dto.js';
import { suggestSkillOperation } from './learning-follow-up.operation.js';

/** NC-D1: loại việc nền gợi ý nhãn kỹ năng cho câu hỏi trên hàng đợi `ai` */
export const SUGGEST_SKILL_JOB = 'ai.learning-skill-suggest';
type SuggestSkillJobPayload = { userId: string; courseId: string; questionId: string };

@Injectable()
export class LearningFollowUpService implements OnModuleInit {
  private readonly aiJobs: AiJobRunner;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Optional() @Inject(AiJobRunner) aiJobs?: AiJobRunner,
  ) {
    this.aiJobs = aiJobs ?? new AiJobRunner();
  }

  onModuleInit() {
    this.aiJobs.register<SuggestSkillJobPayload>(SUGGEST_SKILL_JOB, (payload) =>
      this.suggestSkill(BigInt(payload.courseId), BigInt(payload.userId), BigInt(payload.questionId)),
    );
  }

  async create(courseId: bigint, dto: CreateLearningFollowUpDto) {
    return this.db.$transaction(
      async (tx) => {
        // Khóa đã đóng / lưu trữ không còn dạy nên không lập nhóm theo dõi mới
        await assertCourseWritable(tx, courseId, { creating: true });
        const now = new Date();
        const { findings } = await readLearningSnapshot(tx, courseId, now);
        const finding = findings.find(
          (item) => item.key === dto.key && item.revision === dto.revision,
        );
        if (!finding)
          throw new ConflictException(
            'Phát hiện đã thay đổi. Hãy tải lại phân tích.',
          );
        return tx.learningFollowUp.create({
          data: {
            courseId,
            findingKey: finding.key,
            title: finding.title,
            action: dto.action.trim(),
            createdAt: now,
            members: finding.members,
            criterion: {
              ...finding.criterion,
              evidenceIds: finding.evidenceIds,
              moduleId: finding.moduleId,
            },
          },
          select: { id: true },
        });
      },
      { isolationLevel: 'RepeatableRead', timeout: 20_000 },
    );
  }

  async list(courseId: bigint) {
    const [groups, quizzes] = await Promise.all([
      this.db.learningFollowUp.findMany({
        where: { courseId },
        orderBy: { id: 'desc' },
      }),
      this.db.quiz.findMany({
        // NC-A5: đề trong thùng rác không được chọn làm đề kiểm tra lại
        where: { courseId, ...ACTIVE },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          title: true,
          status: true,
          scoringEnabled: true,
          moduleId: true,
          openAt: true,
          quizQuestions: {
            orderBy: { orderIndex: 'asc' },
            select: { id: true, questionSnapshot: true },
          },
        },
      }),
    ]);
    const ids = [
      ...new Set(
        groups.flatMap((group) =>
          (group.members as FindingMember[]).map(({ id }) => BigInt(id)),
        ),
      ),
    ];
    const users = await this.db.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, fullName: true },
    });
    const names = new Map(
      users.map((user) => [user.id.toString(), user.fullName]),
    );
    const results = await Promise.all(
      groups.map(async (group) => {
        const members = group.members as FindingMember[];
        const criterion = group.criterion as Criterion & {
          evidenceIds: string[];
          moduleId: string;
        };
        const attempts =
          group.quizId === null
            ? []
            : await this.db.quizAttempt.findMany({
                where: {
                  quizId: group.quizId,
                  quiz: { courseId, ...ACTIVE },
                  studentId: { in: members.map(({ id }) => BigInt(id)) },
                  submittedAt: { gte: group.createdAt },
                  status: { in: ['SUBMITTED', 'GRADED'] },
                },
                orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
                distinct: ['studentId'],
                select: {
                  studentId: true,
                  status: true,
                  totalScore: true,
                  attemptQuestions: {
                    select: {
                      maxScore: true,
                      questionSnapshot: true,
                      attemptAnswer: { select: { isCorrect: true } },
                    },
                  },
                },
              });
        const attemptsByStudent = new Map(
          attempts.map((attempt) => [attempt.studentId.toString(), attempt]),
        );
        return {
          id: group.id.toString(),
          title: group.title,
          action: group.action,
          createdAt: group.createdAt,
          quizId: group.quizId?.toString() ?? null,
          criterion,
          members: members.map((member) => {
            const attempt = attemptsByStudent.get(member.id);
            let value: number | null = null;
            if (attempt && criterion.kind === 'submission') value = 1;
            if (attempt?.status === 'GRADED' && criterion.kind === 'skill') {
              const score = skillScores(attempt.attemptQuestions).find(
                (row) => row.skill.id === criterion.skillId,
              );
              if (score && score.total >= 2) value = score.value;
            }
            if (attempt?.status === 'GRADED' && criterion.kind === 'score') {
              const max = attempt.attemptQuestions.reduce(
                (sum, row) => sum.plus(row.maxScore),
                new Prisma.Decimal(0),
              );
              if (attempt.totalScore !== null && max.gt(0))
                value = attempt.totalScore.div(max).toNumber();
            }
            return {
              ...member,
              name: names.get(member.id) ?? 'Học viên đã rời hệ thống',
              result: value,
              status: !attempt
                ? 'MISSING'
                : value === null
                  ? 'PENDING'
                  : value >= criterion.threshold
                    ? 'MET'
                    : 'BELOW',
            };
          }),
        };
      }),
    );
    return {
      groups: results,
      quizzes: quizzes.map(({ quizQuestions, ...quiz }) => ({
        ...quiz,
        id: quiz.id.toString(),
        moduleId: quiz.moduleId.toString(),
        questions: quizQuestions.map(({ id, questionSnapshot }) => ({
          id: id.toString(),
          content: parseSnapshot(questionSnapshot).content,
          skill: readSkill(questionSnapshot)?.name,
        })),
      })),
    };
  }

  async link(courseId: bigint, groupId: bigint, quizIdText: string) {
    const quizId = parseBigIntParam(quizIdText, 'Mã đề kiểm tra');
    await assertCourseWritable(this.db, courseId);
    const group = await this.db.learningFollowUp.findFirst({
      where: { id: groupId, courseId },
    });
    if (!group) throw new NotFoundException('Không tìm thấy nhóm theo dõi');
    const criterion = group.criterion as Criterion & {
      evidenceIds: string[];
      moduleId: string;
    };
    const quiz = await this.db.quiz.findFirst({
      where: { id: quizId, courseId, ...ACTIVE },
      select: {
        scoringEnabled: true,
        openAt: true,
        moduleId: true,
        quizQuestions: { select: { questionSnapshot: true } },
      },
    });
    if (
      !quiz ||
      quiz.moduleId.toString() !== criterion.moduleId ||
      criterion.evidenceIds.includes(`quiz-${quizId}`) ||
      quiz.openAt < group.createdAt ||
      (criterion.kind !== 'submission' && !quiz.scoringEnabled)
    ) {
      throw new BadRequestException(
        'Chọn một đề kiểm tra khác trong cùng chủ đề, mở sau khi lưu nhóm và phù hợp tiêu chí đo.',
      );
    }
    if (
      criterion.kind === 'skill' &&
      quiz.quizQuestions.filter(
        (question) =>
          readSkill(question.questionSnapshot)?.id === criterion.skillId,
      ).length < 2
    ) {
      throw new BadRequestException(
        'Đề kiểm tra lại cần tối thiểu hai câu đã duyệt nhãn cùng kỹ năng.',
      );
    }
    if (group.quizId === quizId) return;
    // Chu trình hỗ trợ phải "đóng băng" sau khi đo: đã có học viên trong nhóm nộp đề đo lại thì không đổi đề nữa
    // (đổi đề sẽ âm thầm thay kết quả trước–sau). Muốn đo bằng đề khác → tạo nhóm theo dõi mới.
    if (group.quizId !== null && (await this.hasRetestResults(group))) {
      throw new ConflictException(
        'Nhóm đã có kết quả ở đề kiểm tra lại hiện tại nên không thể đổi đề. Hãy tạo nhóm theo dõi mới nếu cần đo bằng đề khác.',
      );
    }
    // Điều kiện quizId cũ: hai yêu cầu đổi đề đồng thời thì chỉ một yêu cầu thành công
    const updated = await this.db.learningFollowUp.updateMany({
      where: { id: groupId, courseId, quizId: group.quizId },
      data: { quizId },
    });
    if (updated.count !== 1) {
      throw new ConflictException('Nhóm theo dõi vừa thay đổi. Vui lòng tải lại.');
    }
  }

  /** Có học viên nào trong nhóm đã nộp đề đo lại (sau khi lập nhóm) chưa — cùng điều kiện với kết quả ở `list` */
  private async hasRetestResults(group: { quizId: bigint | null; members: unknown; createdAt: Date }) {
    if (group.quizId === null) return false;
    const memberIds = (group.members as FindingMember[]).map(({ id }) => BigInt(id));
    if (!memberIds.length) return false;
    const submitted = await this.db.quizAttempt.count({
      where: {
        quizId: group.quizId,
        studentId: { in: memberIds },
        submittedAt: { gte: group.createdAt },
        status: { in: ['SUBMITTED', 'GRADED'] },
      },
    });
    return submitted > 0;
  }

  async catalog(courseId: bigint) {
    const skills = await this.db.learningSkill.findMany({
      where: { courseId },
      orderBy: { name: 'asc' },
    });
    return skills.map((skill) => skill.name);
  }

  private async question(courseId: bigint, questionId: bigint) {
    const question = await this.db.quizQuestion.findFirst({
      where: { id: questionId, quiz: { courseId, ...ACTIVE } },
      select: {
        questionSnapshot: true,
        quizId: true,
        quiz: { select: { status: true } },
      },
    });
    if (!question)
      throw new NotFoundException('Không tìm thấy câu hỏi trong khóa học');
    return question;
  }

  async approveSkill(courseId: bigint, questionId: bigint, name: string) {
    await assertCourseWritable(this.db, courseId);
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.approveSkillOnce(courseId, questionId, name);
      } catch (error) {
        // Hai lần duyệt cùng lúc trong cùng khóa (giao dịch Serializable) → thử lại, quá số lần thì báo xung đột
        const conflict = error instanceof Prisma.PrismaClientKnownRequestError && ['P2034', 'P2002'].includes(error.code);
        if (!conflict) throw error;
        if (attempt >= 2) throw new ConflictException('Dữ liệu vừa thay đổi. Vui lòng thử lại.');
      }
    }
  }

  private async approveSkillOnce(courseId: bigint, questionId: bigint, name: string) {
    const cleaned = name.trim().replace(/\s+/g, ' ').normalize('NFC');
    await this.db.$transaction(
      async (tx) => {
        const question = await tx.quizQuestion.findFirst({
          where: {
            id: questionId,
            quiz: { courseId, status: 'DRAFT', attempts: { none: {} }, ...ACTIVE },
          },
          select: { questionSnapshot: true },
        });
        if (!question)
          throw new ConflictException(
            'Chỉ duyệt nhãn câu hỏi trong đề nháp chưa có lượt làm.',
          );
        const key = cleaned.toLocaleLowerCase('vi');
        const skill = await tx.learningSkill.upsert({
          where: { courseId_key: { courseId, key } },
          create: { courseId, key, name: cleaned },
          update: {},
        });
        const snapshot = parseSnapshot(question.questionSnapshot);
        const changed = await tx.quizQuestion.updateMany({
          where: {
            id: questionId,
            quiz: { courseId, status: 'DRAFT', attempts: { none: {} }, ...ACTIVE },
          },
          data: {
            questionSnapshot: {
              ...snapshot,
              choices: snapshot.choices.map((choice) => ({ ...choice })),
              skill: { id: skill.id.toString(), name: skill.name },
            },
          },
        });
        if (!changed.count)
          throw new ConflictException('Đề đã thay đổi. Hãy tải lại.');
      },
      { isolationLevel: 'Serializable' },
    );
  }

  /** Đầu vào gửi AI: câu hỏi phải thuộc đề nháp của khóa học (kiểm tra cả trước khi xếp hàng lẫn trong việc nền) */
  private async skillRequest(courseId: bigint, userId: bigint, questionId: bigint) {
    await assertCourseWritable(this.db, courseId);
    const question = await this.question(courseId, questionId);
    if (question.quiz.status !== 'DRAFT')
      throw new ConflictException('Chọn câu hỏi trong đề nháp.');
    return {
      userId,
      source: {
        courseId: courseId.toString(),
        quizQuestionId: questionId.toString(),
      },
      input: {
        content: parseSnapshot(question.questionSnapshot).content.slice(
          0,
          1500,
        ),
        catalog: (await this.catalog(courseId)).slice(0, 20),
      },
      operation: suggestSkillOperation,
    };
  }

  /**
   * NC-D1: kiểm tra câu hỏi, đầu vào, AI đang bật và hạn mức rồi xếp gợi ý nhãn vào hàng đợi `ai` → `{ jobId }`.
   * Bấm lại cho cùng câu hỏi khi việc trước còn chạy → nhận lại mã việc đó.
   */
  async requestSuggestSkill(courseId: bigint, userId: bigint, questionId: bigint): Promise<AiJobEnqueued> {
    await this.ai.preflight(await this.skillRequest(courseId, userId, questionId));
    return this.aiJobs.enqueue<SuggestSkillJobPayload>({
      type: SUGGEST_SKILL_JOB,
      userId,
      payload: { userId: userId.toString(), courseId: courseId.toString(), questionId: questionId.toString() },
      lock: {
        key: `learning-skill-suggest:${userId}:${questionId}`,
        mode: 'join',
        busyMessage: 'AI đang gợi ý nhãn cho câu hỏi này. Vui lòng chờ hoàn tất.',
      },
    });
  }

  /** Thân việc nền gợi ý nhãn — kết quả `{ name }` đúng như phản hồi đồng bộ trước đây */
  async suggestSkill(courseId: bigint, userId: bigint, questionId: bigint) {
    const { data } = await this.ai.generateStructured(await this.skillRequest(courseId, userId, questionId));
    return data;
  }
}
