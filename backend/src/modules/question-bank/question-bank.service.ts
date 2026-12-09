import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  QuestionStatus,
  QuestionType,
} from '../../generated/prisma/enums.js';
import { CreateQuestionDto } from './dto/create-question.dto.js';
import { UpdateQuestionDto } from './dto/update-question.dto.js';
import { CreateQuestionSetDto } from './dto/create-question-set.dto.js';
import { UpdateQuestionSetDto } from './dto/update-question-set.dto.js';
import { resolvePage, toPaginated } from '../../common/pagination/pagination.js';
import { ACTIVE } from '../../common/soft-delete.js';

function formatScore(val: Prisma.Decimal | number | string): string {
  if (typeof val === 'object' && 'toFixed' in val) return val.toFixed(2);
  const num = Number(val);
  return Number.isNaN(num) ? '0.00' : num.toFixed(2);
}

function parsePositiveId(raw: string, label: string): bigint {
  if (!/^[1-9]\d*$/.test(raw.trim())) {
    throw new BadRequestException(`${label} không hợp lệ`);
  }
  return BigInt(raw.trim());
}

interface QuestionChoiceRecord {
  id: bigint;
  content: string;
  isCorrect: boolean;
  orderIndex: number;
}

interface QuestionRecord {
  id: bigint;
  ownerId: bigint;
  setId: bigint | null;
  questionKey: string;
  content: string;
  questionType: QuestionType;
  defaultScore: Prisma.Decimal | number | string;
  version: number;
  status: QuestionStatus;
  createdAt: Date;
  updatedAt: Date;
  choices: QuestionChoiceRecord[];
  set?: { id: bigint; name: string } | null;
  _count?: { quizQuestions: number };
  explanation?: string | null;
  sourceLessonId?: bigint | null;
  sourceLesson?: { id: bigint; title: string } | null;
  objectiveId?: bigint | null;
  objective?: { id: bigint; content: string; bloomLevel: string } | null;
}

interface ChoiceInput {
  content: string;
  isCorrect: boolean;
}

/** Kích thước trang mặc định của danh sách ngân hàng câu hỏi (CS-17); tối đa theo hợp đồng chung MAX_PAGE_LIMIT (NC-A2) */
export const QUESTION_PAGE_SIZE = 50;

export interface QuestionListOptions {
  /** ACTIVE (mặc định) hoặc HIDDEN — câu đã ẩn, chỉ phiên bản mới nhất của mỗi câu (CS-18) */
  status?: 'ACTIVE' | 'HIDDEN';
  page?: number;
  limit?: number;
}

/** So khớp nội dung lựa chọn: bỏ khoảng trắng thừa, không phân biệt hoa thường */
const normalizeChoiceText = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');

@Injectable()
export class QuestionBankService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Danh sách câu hỏi trong ngân hàng của chính giáo viên (CH-105), phân trang phía máy chủ kèm tổng số (CS-17).
   * `status: 'HIDDEN'` → câu đã ẩn (bản mới nhất, chưa có bản ACTIVE thay thế) để xem lại / khôi phục (CS-18).
   */
  async findAll(
    ownerId: bigint,
    search?: string,
    questionType?: string,
    setId?: string,
    unfiled?: boolean,
    options: QuestionListOptions = {},
  ) {
    if (setId?.trim() && unfiled === true) {
      throw new BadRequestException(
        'Không thể lọc đồng thời theo bộ câu hỏi và câu hỏi chưa phân bộ',
      );
    }

    const where: Prisma.QuestionBankWhereInput = {
      ownerId,
      status: QuestionStatus.ACTIVE,
    };
    if (options.status === 'HIDDEN') {
      where.status = QuestionStatus.RETIRED;
      where.id = { in: await this.hiddenLatestIds(ownerId) };
    }

    if (search?.trim()) {
      where.content = { contains: search.trim(), mode: 'insensitive' };
    }

    if (questionType?.trim()) {
      const upper = questionType.trim().toUpperCase();
      if (!Object.values(QuestionType).includes(upper as QuestionType)) {
        throw new BadRequestException('Loại câu hỏi không hợp lệ');
      }
      where.questionType = upper as QuestionType;
    }

    if (setId?.trim()) {
      where.setId = parsePositiveId(setId, 'Mã bộ câu hỏi');
    } else if (unfiled === true) {
      where.setId = null;
    }

    // NC-A2: hợp đồng phân trang chung { items, meta } (limit tối đa 100)
    const pageInfo = resolvePage(options, QUESTION_PAGE_SIZE);
    const [total, questions] = await Promise.all([
      this.prisma.questionBank.count({ where }),
      this.prisma.questionBank.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: this.questionInclude(),
        skip: pageInfo.skip,
        take: pageInfo.take,
      }),
    ]);

    return toPaginated(
      questions.map((question) => this.formatQuestion(question)),
      total,
      pageInfo,
    );
  }

  /** Mã các câu đã ẩn mà là phiên bản mới nhất và chưa có phiên bản ACTIVE cùng questionKey */
  private async hiddenLatestIds(ownerId: bigint): Promise<bigint[]> {
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT q.id FROM question_bank q
      WHERE q.owner_id = ${ownerId} AND q.status = 'RETIRED'
        AND NOT EXISTS (
          SELECT 1 FROM question_bank o
          WHERE o.question_key = q.question_key AND (o.status = 'ACTIVE' OR o.version > q.version)
        )`;
    return rows.map((row) => BigInt(row.id));
  }

  /** Lịch sử phiên bản của một câu hỏi (mọi bản cùng questionKey, mới nhất trước) — CS-18 */
  async findVersions(ownerId: bigint, id: bigint) {
    const question = await this.prisma.questionBank.findFirst({ where: { id, ownerId }, select: { questionKey: true } });
    if (!question) throw new NotFoundException('Không tìm thấy câu hỏi trong ngân hàng');
    const versions = await this.prisma.questionBank.findMany({
      where: { ownerId, questionKey: question.questionKey },
      orderBy: { version: 'desc' },
      include: this.questionInclude(),
    });
    return versions.map((version) => this.formatQuestion(version));
  }

  /**
   * Khôi phục câu đã ẩn (CS-18): chỉ bản mới nhất của câu, và khi chưa có bản ACTIVE nào cùng questionKey
   * (tránh hai bản cùng hiện trong ngân hàng).
   */
  async restore(ownerId: bigint, id: bigint) {
    const question = await this.prisma.questionBank.findFirst({
      where: { id, ownerId },
      select: { id: true, status: true, questionKey: true, version: true },
    });
    if (!question) throw new NotFoundException('Không tìm thấy câu hỏi trong ngân hàng');
    if (question.status === QuestionStatus.ACTIVE) throw new ConflictException('Câu hỏi đang hiển thị, không cần khôi phục');
    const newer = await this.prisma.questionBank.findFirst({
      where: {
        ownerId,
        questionKey: question.questionKey,
        OR: [{ status: QuestionStatus.ACTIVE }, { version: { gt: question.version } }],
      },
      select: { version: true, status: true },
    });
    if (newer) {
      throw new ConflictException(
        newer.status === QuestionStatus.ACTIVE
          ? `Câu hỏi này đang có phiên bản ${newer.version} hiển thị — đây là phiên bản cũ, không khôi phục được`
          : `Chỉ khôi phục được phiên bản mới nhất của câu hỏi (phiên bản ${newer.version})`,
      );
    }
    const restored = await this.prisma.questionBank.update({
      where: { id: question.id },
      data: { status: QuestionStatus.ACTIVE },
      include: this.questionInclude(),
    });
    return this.formatQuestion(restored);
  }

  /** Chi tiết một câu hỏi — chỉ chủ sở hữu mới đọc được (chống IDOR) */
  async findOne(ownerId: bigint, id: bigint) {
    const question = await this.prisma.questionBank.findFirst({
      where: { id, ownerId },
      include: this.questionInclude(),
    });

    if (!question) {
      throw new NotFoundException('Không tìm thấy câu hỏi trong ngân hàng');
    }

    return this.formatQuestion(question);
  }

  /** Tạo câu hỏi mới trong ngân hàng của giáo viên */
  async create(
    ownerId: bigint,
    dto: CreateQuestionDto,
    extra: { sourceLessonId?: bigint; objectiveId?: bigint | null } = {},
    db: Prisma.TransactionClient = this.prisma,
  ) {
    let setId: bigint | null = null;
    if (dto.setId !== undefined) {
      setId = parsePositiveId(dto.setId, 'Mã bộ câu hỏi');
      await this.assertSetOwned(ownerId, setId, db);
    }

    const choices = this.validateChoices(dto.questionType, dto.choices);

    let objectiveId = extra.objectiveId ?? null;
    if (extra.objectiveId === undefined && dto.objectiveId) {
      objectiveId = parsePositiveId(dto.objectiveId, 'Mã mục tiêu học tập');
      await this.assertObjectiveOwned(ownerId, objectiveId, db);
    }

    const explanation = dto.explanation?.trim() || null;
    const question = await db.questionBank.create({
      data: {
        ownerId,
        setId,
        content: dto.content.trim(),
        questionType: dto.questionType,
        explanation,
        sourceLessonId: extra.sourceLessonId ?? null,
        objectiveId,
        defaultScore: new Prisma.Decimal(dto.defaultScore ?? 1),
        choices: {
          create: choices.map((choice, index) => ({
            content: choice.content,
            isCorrect: choice.isCorrect,
            orderIndex: index + 1,
          })),
        },
      },
      include: this.questionInclude(),
    });

    return this.formatQuestion(question);
  }

  /**
   * Cập nhật câu hỏi.
   * - Chỉ đổi bộ/điểm: cập nhật trực tiếp.
   * - Đổi nội dung khi câu hỏi chưa được dùng: cập nhật trực tiếp.
   * - Đổi nội dung khi câu hỏi đã được dùng: tạo phiên bản mới, bản cũ chuyển RETIRED;
   *   đề DRAFT đang dùng bản cũ được chuyển sang bản mới (làm mới snapshot) vì chưa chốt gì.
   * Câu RETIRED (đã ẩn / phiên bản cũ) không sửa được — tránh "hồi sinh" câu đã ẩn qua nhánh versioning.
   */
  async update(ownerId: bigint, id: bigint, dto: UpdateQuestionDto) {
    const existing = await this.prisma.questionBank.findFirst({
      where: { id, ownerId, status: QuestionStatus.ACTIVE },
      include: this.questionInclude(),
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy câu hỏi trong ngân hàng');
    }

    let nextSetId = existing.setId;
    let setChanged = false;
    if (dto.setId !== undefined) {
      setChanged = true;
      if (dto.setId === null) {
        nextSetId = null;
      } else {
        nextSetId = parsePositiveId(dto.setId, 'Mã bộ câu hỏi');
        await this.assertSetOwned(ownerId, nextSetId);
      }
    }

    const nextContent =
      dto.content !== undefined ? dto.content.trim() : existing.content;
    if (!nextContent) {
      throw new BadRequestException('Nội dung câu hỏi không được để trống');
    }

    const nextType = dto.questionType ?? existing.questionType;
    const nextChoices = this.validateChoices(
      nextType,
      dto.choices ??
        existing.choices.map((choice) => ({
          content: choice.content,
          isCorrect: choice.isCorrect,
        })),
    );

    // So sánh giá trị thật, không chỉ sự có mặt của field: frontend luôn gửi đủ
    // nội dung/đáp án khi sửa, nên chỉ đổi bộ câu hỏi vẫn phải là update in-place.
    const contentChanged =
      nextContent !== existing.content ||
      nextType !== existing.questionType ||
      !this.choicesEqual(nextChoices, existing.choices);

    const nextExplanation =
      dto.explanation !== undefined ? dto.explanation.trim() || null : (existing.explanation ?? null);
    const explanationChanged = nextExplanation !== (existing.explanation ?? null);

    // Mục tiêu học tập: không gửi = giữ nguyên, null = bỏ gắn, có mã = gắn (phải thuộc khóa học của chính giáo viên)
    let nextObjectiveId = existing.objectiveId ?? null;
    if (dto.objectiveId !== undefined) {
      nextObjectiveId = dto.objectiveId === null ? null : parsePositiveId(dto.objectiveId, 'Mã mục tiêu học tập');
      if (nextObjectiveId !== null && nextObjectiveId !== (existing.objectiveId ?? null)) {
        await this.assertObjectiveOwned(ownerId, nextObjectiveId);
      }
    }
    const objectiveChanged = nextObjectiveId !== (existing.objectiveId ?? null);

    // Chỉ đổi bộ câu hỏi / điểm mặc định / lời giải thích / mục tiêu: không tạo phiên bản mới
    // (không làm đổi câu hỏi và đáp án mà học viên đã làm).
    if (!contentChanged) {
      if (!setChanged && dto.defaultScore === undefined && !explanationChanged && !objectiveChanged) {
        return this.formatQuestion(existing);
      }

      // Một giao dịch: câu hỏi trong ngân hàng và lời giải thích trong các đề nháp luôn khớp nhau
      const updated = await this.prisma.$transaction(async (tx) => {
      // Đề còn ở dạng nháp chưa chốt gì → cập nhật luôn lời giải thích trong đề để học viên đọc bản mới nhất
      if (explanationChanged) {
        const draftUses = await tx.quizQuestion.findMany({
          where: { questionId: existing.id, quiz: { status: 'DRAFT' } },
          select: { id: true, questionSnapshot: true },
        });
        for (const row of draftUses) {
          const { explanation: _old, ...snapshot } = (row.questionSnapshot ?? {}) as Record<string, Prisma.JsonValue>;
          await tx.quizQuestion.update({
            where: { id: row.id },
            data: { questionSnapshot: { ...snapshot, ...(nextExplanation ? { explanation: nextExplanation } : {}) } as Prisma.InputJsonObject },
          });
        }
      }

      return tx.questionBank.update({
        where: { id: existing.id },
        data: {
          ...(setChanged
            ? {
                set:
                  nextSetId === null
                    ? { disconnect: true }
                    : { connect: { id: nextSetId } },
              }
            : {}),
          ...(dto.defaultScore !== undefined
            ? { defaultScore: new Prisma.Decimal(dto.defaultScore) }
            : {}),
          ...(explanationChanged ? { explanation: nextExplanation } : {}),
          ...(objectiveChanged
            ? { objective: nextObjectiveId === null ? { disconnect: true } : { connect: { id: nextObjectiveId } } }
            : {}),
        },
        include: this.questionInclude(),
      });
      });

      return this.formatQuestion(updated);
    }

    const usedByQuiz = (existing._count?.quizQuestions ?? 0) > 0;
    // CS-19: chỉ nằm trong đề nháp (chưa ai làm, chưa chốt gì) → sửa tại chỗ và làm mới bản chụp trong các đề đó,
    // không sinh phiên bản mới (tránh bản ẩn mồ côi)
    const usedOutsideDraft = usedByQuiz
      ? (await this.prisma.quizQuestion.count({
          where: { questionId: existing.id, quiz: { status: { not: ActivityStatus.DRAFT } } },
        })) > 0
      : false;

    if (usedByQuiz && !usedOutsideDraft) {
      const updated = await this.prisma.$transaction(async (tx) => {
        const next = await tx.questionBank.update({
          where: { id: existing.id },
          data: {
            content: nextContent,
            questionType: nextType,
            explanation: nextExplanation,
            ...(objectiveChanged
              ? { objective: nextObjectiveId === null ? { disconnect: true } : { connect: { id: nextObjectiveId } } }
              : {}),
            ...(setChanged
              ? { set: nextSetId === null ? { disconnect: true } : { connect: { id: nextSetId } } }
              : {}),
            ...(dto.defaultScore !== undefined ? { defaultScore: new Prisma.Decimal(dto.defaultScore) } : {}),
            choices: {
              deleteMany: {},
              create: nextChoices.map((choice, index) => ({
                content: choice.content,
                isCorrect: choice.isCorrect,
                orderIndex: index + 1,
              })),
            },
          },
          include: this.questionInclude(),
        });
        const drafts = await tx.quizQuestion.findMany({
          where: { questionId: existing.id },
          select: { id: true, questionSnapshot: true, quiz: { select: { status: true } } },
        });
        const snapshot = this.buildSnapshot(next) as Prisma.InputJsonObject;
        for (const row of drafts) {
          // Đề vừa được xuất bản song song → hủy cả giao dịch, không sửa bản chụp của đề đã công bố
          if (row.quiz.status !== ActivityStatus.DRAFT) {
            throw new ConflictException('Đề dùng câu hỏi này vừa được xuất bản, vui lòng thử lại');
          }
          const skill = (row.questionSnapshot as { skill?: Prisma.JsonValue } | null)?.skill;
          await tx.quizQuestion.update({
            where: { id: row.id },
            data: { questionSnapshot: skill ? { ...snapshot, skill } : snapshot },
          });
        }
        return next;
      });
      return this.formatQuestion(updated);
    }

    if (!usedByQuiz) {
      const updated = await this.prisma.questionBank.update({
        where: { id: existing.id },
        data: {
          content: nextContent,
          questionType: nextType,
          explanation: nextExplanation,
          ...(objectiveChanged
            ? { objective: nextObjectiveId === null ? { disconnect: true } : { connect: { id: nextObjectiveId } } }
            : {}),
          ...(setChanged
            ? {
                set:
                  nextSetId === null
                    ? { disconnect: true }
                    : { connect: { id: nextSetId } },
              }
            : {}),
          ...(dto.defaultScore !== undefined
            ? { defaultScore: new Prisma.Decimal(dto.defaultScore) }
            : {}),
          choices: {
            deleteMany: {},
            create: nextChoices.map((choice, index) => ({
              content: choice.content,
              isCorrect: choice.isCorrect,
              orderIndex: index + 1,
            })),
          },
        },
        include: this.questionInclude(),
      });

      return this.formatQuestion(updated);
    }

    // Câu hỏi đã nằm trong ít nhất một quiz: giữ nguyên bản cũ cho snapshot,
    // tạo bản mới cùng questionKey để các quiz đã tạo không bị đổi nội dung.
    const created = await this.prisma.$transaction(async (tx) => {
      const latest = await tx.questionBank.aggregate({
        where: { questionKey: existing.questionKey, ownerId },
        _max: { version: true },
      });

      await tx.questionBank.update({
        where: { id: existing.id },
        data: { status: QuestionStatus.RETIRED },
      });

      const next = await tx.questionBank.create({
        data: {
          ownerId,
          questionKey: existing.questionKey,
          setId: nextSetId,
          content: nextContent,
          questionType: nextType,
          explanation: nextExplanation,
          sourceLessonId: existing.sourceLessonId,
          objectiveId: nextObjectiveId,
          defaultScore:
            dto.defaultScore !== undefined
              ? new Prisma.Decimal(dto.defaultScore)
              : existing.defaultScore,
          version: (latest._max.version ?? existing.version) + 1,
          status: QuestionStatus.ACTIVE,
          choices: {
            create: nextChoices.map((choice, index) => ({
              content: choice.content,
              isCorrect: choice.isCorrect,
              orderIndex: index + 1,
            })),
          },
        },
        include: this.questionInclude(),
      });

      // Đề DRAFT chưa xuất bản (chưa có lượt làm, điểm chưa chốt) → chuyển sang bản mới và làm mới snapshot,
      // để giáo viên đang soạn đề thấy đúng nội dung vừa sửa. Đề PUBLISHED/CLOSED giữ nguyên bản cũ.
      const draftUses = await tx.quizQuestion.findMany({
        where: { questionId: existing.id, quiz: { status: ActivityStatus.DRAFT } },
        select: { id: true, questionSnapshot: true },
      });
      if (draftUses.length) {
        const snapshot = this.buildSnapshot(next) as Prisma.InputJsonObject;
        for (const row of draftUses) {
          // Nhãn kỹ năng thuộc về câu trong đề (giáo viên duyệt ở từng đề), không thuộc câu trong ngân hàng
          const skill = (row.questionSnapshot as { skill?: Prisma.JsonValue } | null)?.skill;
          await tx.quizQuestion.update({
            where: { id: row.id },
            data: { questionId: next.id, questionSnapshot: skill ? { ...snapshot, skill } : snapshot },
          });
        }
      }

      return { ...next, _count: { quizQuestions: draftUses.length } };
    });

    return this.formatQuestion(created);
  }

  /** Snapshot câu hỏi cho QuizQuestion (cùng định dạng với QuizService.addQuestion) */
  private buildSnapshot(question: QuestionRecord): Prisma.InputJsonValue {
    return {
      questionId: question.id.toString(),
      questionKey: question.questionKey,
      version: question.version,
      content: question.content,
      questionType: question.questionType,
      defaultScore: formatScore(question.defaultScore),
      ...(question.explanation?.trim() ? { explanation: question.explanation.trim() } : {}),
      choices: question.choices.map((choice) => ({
        id: choice.id.toString(),
        content: choice.content,
        isCorrect: choice.isCorrect,
        orderIndex: choice.orderIndex,
      })),
    };
  }

  /**
   * Xóa mềm: câu hỏi chuyển RETIRED để không làm hỏng quiz đã dùng nó (khôi phục được — CS-18).
   * Câu đang nằm trong đề nháp → 409 kèm mã QUESTION_IN_DRAFT_QUIZ và tên các đề, trừ khi `force`
   * (giáo viên đã xác nhận; câu vẫn ở trong đề nháp với nội dung đã chụp).
   */
  async remove(ownerId: bigint, id: bigint, force = false) {
    const existing = await this.prisma.questionBank.findFirst({
      where: { id, ownerId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy câu hỏi trong ngân hàng');
    }

    if (!force) {
      const drafts = await this.prisma.quizQuestion.findMany({
        // NC-A5: đề nháp trong thùng rác không cần cảnh báo (vẫn giữ bản chụp riêng khi được khôi phục)
        where: { questionId: existing.id, quiz: { status: ActivityStatus.DRAFT, ...ACTIVE } },
        select: { quiz: { select: { title: true } } },
        take: 5,
      });
      if (drafts.length) {
        const titles = drafts.map((d) => `"${d.quiz.title}"`).join(', ');
        throw new ConflictException({
          message: `Câu hỏi đang nằm trong đề nháp ${titles}. Ẩn câu hỏi không xóa câu khỏi các đề này — hãy xác nhận nếu vẫn muốn ẩn.`,
          code: 'QUESTION_IN_DRAFT_QUIZ',
          errors: { code: 'QUESTION_IN_DRAFT_QUIZ', quizzes: titles },
        });
      }
    }

    const removed = await this.prisma.questionBank.update({
      where: { id: existing.id },
      data: { status: QuestionStatus.RETIRED },
      select: { id: true },
    });

    return { id: removed.id.toString() };
  }

  /** Danh sách bộ câu hỏi kèm số câu hỏi ACTIVE */
  async findSets(ownerId: bigint) {
    // CS-17: đếm bằng _count có điều kiện thay vì tải mọi dòng câu hỏi
    const sets = await this.prisma.questionSet.findMany({
      where: { ownerId },
      orderBy: { createdAt: 'asc' },
      include: { _count: { select: { questions: { where: { status: QuestionStatus.ACTIVE } } } } },
    });

    return sets.map((set) => this.formatSet(set));
  }

  async createSet(ownerId: bigint, dto: CreateQuestionSetDto) {
    const name = dto.name.trim();
    await this.assertSetNameAvailable(ownerId, name);

    try {
      const set = await this.prisma.questionSet.create({
        data: { ownerId, name },
        include: { _count: { select: { questions: { where: { status: QuestionStatus.ACTIVE } } } } },
      });
      return this.formatSet(set);
    } catch (error) {
      this.rethrowDuplicateSetName(error);
      throw error;
    }
  }

  async updateSet(
    ownerId: bigint,
    setId: bigint,
    dto: UpdateQuestionSetDto,
  ) {
    const existing = await this.prisma.questionSet.findFirst({
      where: { id: setId, ownerId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy bộ câu hỏi');
    }

    const name = dto.name.trim();
    await this.assertSetNameAvailable(ownerId, name, setId);

    try {
      const set = await this.prisma.questionSet.update({
        where: { id: existing.id },
        data: { name },
        include: { _count: { select: { questions: { where: { status: QuestionStatus.ACTIVE } } } } },
      });
      return this.formatSet(set);
    } catch (error) {
      this.rethrowDuplicateSetName(error);
      throw error;
    }
  }

  /** Xóa bộ câu hỏi; câu hỏi bên trong tự chuyển về "Chưa phân bộ" nhờ onDelete: SetNull */
  async removeSet(ownerId: bigint, setId: bigint) {
    const existing = await this.prisma.questionSet.findFirst({
      where: { id: setId, ownerId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException('Không tìm thấy bộ câu hỏi');
    }

    await this.prisma.questionSet.delete({ where: { id: existing.id } });
    return { id: existing.id.toString() };
  }

  private questionInclude() {
    return {
      choices: { orderBy: { orderIndex: 'asc' as const } },
      set: { select: { id: true, name: true } },
      sourceLesson: { select: { id: true, title: true } },
      objective: { select: { id: true, content: true, bloomLevel: true } },
      _count: { select: { quizQuestions: true } },
    };
  }

  private formatQuestion(question: QuestionRecord) {
    return {
      id: question.id.toString(),
      ownerId: question.ownerId.toString(),
      setId: question.setId?.toString() ?? null,
      setName: question.set?.name ?? null,
      questionKey: question.questionKey,
      content: question.content,
      questionType: question.questionType,
      defaultScore: formatScore(question.defaultScore),
      version: question.version,
      status: question.status,
      usageCount: question._count?.quizQuestions ?? 0,
      explanation: question.explanation ?? null,
      sourceLesson: question.sourceLesson
        ? { id: question.sourceLesson.id.toString(), title: question.sourceLesson.title }
        : null,
      objective: question.objective
        ? { id: question.objective.id.toString(), content: question.objective.content, bloomLevel: question.objective.bloomLevel }
        : null,
      createdAt: question.createdAt,
      updatedAt: question.updatedAt,
      choices: question.choices.map((choice) => ({
        id: choice.id.toString(),
        content: choice.content,
        isCorrect: choice.isCorrect,
        orderIndex: choice.orderIndex,
      })),
    };
  }

  private formatSet(set: {
    id: bigint;
    ownerId: bigint;
    name: string;
    createdAt: Date;
    updatedAt: Date;
    _count: { questions: number };
  }) {
    return {
      id: set.id.toString(),
      ownerId: set.ownerId.toString(),
      name: set.name,
      questionCount: set._count.questions,
      createdAt: set.createdAt,
      updatedAt: set.updatedAt,
    };
  }

  private choicesEqual(
    nextChoices: ChoiceInput[],
    existingChoices: QuestionChoiceRecord[],
  ): boolean {
    if (nextChoices.length !== existingChoices.length) return false;
    return nextChoices.every(
      (choice, index) =>
        choice.content === existingChoices[index].content &&
        choice.isCorrect === existingChoices[index].isCorrect,
    );
  }

  private validateChoices(
    questionType: QuestionType,
    choices: ChoiceInput[],
  ): ChoiceInput[] {
    const normalized = choices.map((choice) => ({
      content: choice.content.trim(),
      isCorrect: choice.isCorrect,
    }));

    if (normalized.some((choice) => !choice.content)) {
      throw new BadRequestException(
        'Nội dung lựa chọn không được để trống',
      );
    }

    const correctCount = normalized.filter((choice) => choice.isCorrect).length;
    if (correctCount === 0) {
      throw new BadRequestException(
        'Câu hỏi phải có ít nhất một lựa chọn đúng',
      );
    }
    if (questionType === QuestionType.SINGLE && correctCount !== 1) {
      throw new BadRequestException(
        'Câu hỏi một đáp án chỉ được có đúng một lựa chọn đúng',
      );
    }
    if (questionType === QuestionType.MULTIPLE && correctCount < 2) {
      throw new BadRequestException(
        'Câu hỏi nhiều đáp án phải có ít nhất hai lựa chọn đúng',
      );
    }
    // CS-19: mọi lựa chọn đều đúng → học viên chọn hết là đúng, câu hỏi không còn đo được gì
    if (questionType === QuestionType.MULTIPLE && correctCount === normalized.length) {
      throw new BadRequestException(
        'Câu hỏi nhiều đáp án phải có ít nhất một lựa chọn sai',
      );
    }
    // CS-19: hai lựa chọn trùng nội dung (không phân biệt hoa thường / khoảng trắng)
    const seen = new Map<string, number>();
    normalized.forEach((choice, index) => {
      const key = normalizeChoiceText(choice.content);
      const first = seen.get(key);
      if (first !== undefined) {
        throw new BadRequestException(
          `Lựa chọn ${index + 1} trùng nội dung với lựa chọn ${first + 1}`,
        );
      }
      seen.set(key, index);
    });

    return normalized;
  }

  /** Mục tiêu học tập phải thuộc một khóa học do chính giáo viên phụ trách (chống gắn mục tiêu của người khác) */
  private async assertObjectiveOwned(ownerId: bigint, objectiveId: bigint, db: Prisma.TransactionClient = this.prisma) {
    const objective = await db.learningObjective.findFirst({
      where: { id: objectiveId, module: { course: { ownerId } } },
      select: { id: true },
    });
    if (!objective) throw new BadRequestException('Mục tiêu học tập không tồn tại hoặc không thuộc khóa học của bạn');
  }

  /** Mục tiêu học tập trong các khóa học đang dạy — để chọn mục tiêu mà một câu hỏi đo lường */
  async listObjectives(ownerId: bigint) {
    const rows = await this.prisma.learningObjective.findMany({
      where: { module: { course: { ownerId, status: { not: 'ARCHIVED' } } } },
      orderBy: [{ module: { courseId: 'asc' } }, { module: { orderIndex: 'asc' } }, { orderIndex: 'asc' }],
      take: 500,
      select: {
        id: true,
        content: true,
        bloomLevel: true,
        module: { select: { id: true, title: true, course: { select: { id: true, courseCode: true } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id.toString(),
      content: row.content,
      bloomLevel: row.bloomLevel,
      moduleId: row.module.id.toString(),
      moduleTitle: row.module.title,
      courseId: row.module.course.id.toString(),
      courseCode: row.module.course.courseCode,
    }));
  }

  private async assertSetOwned(ownerId: bigint, setId: bigint, db: Prisma.TransactionClient = this.prisma) {
    const set = await db.questionSet.findFirst({
      where: { id: setId, ownerId },
      select: { id: true },
    });

    if (!set) {
      throw new BadRequestException(
        'Bộ câu hỏi không tồn tại hoặc không thuộc về bạn',
      );
    }
  }

  private async assertSetNameAvailable(
    ownerId: bigint,
    name: string,
    exceptSetId?: bigint,
  ) {
    const duplicate = await this.prisma.questionSet.findFirst({
      where: {
        ownerId,
        name,
        ...(exceptSetId !== undefined
          ? { NOT: { id: exceptSetId } }
          : {}),
      },
      select: { id: true },
    });

    if (duplicate) {
      throw new BadRequestException('Tên bộ câu hỏi đã tồn tại');
    }
  }

  private rethrowDuplicateSetName(error: unknown) {
    if (
      error !== null &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002'
    ) {
      throw new BadRequestException('Tên bộ câu hỏi đã tồn tại');
    }
  }
}
