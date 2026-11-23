import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AI_CONFIG, type AiConfig } from '../../../config/ai.config.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AiService, aiRequestCeilingMs } from '../../ai/ai.service.js';
import { assertCourseWritable } from '../../../common/utils/course-writable.js';
import {
  learningAnalysisOperation,
  type LearningInterpretation,
} from './learning-analysis.operation.js';
import { readLearningSnapshot } from './learning-analysis.snapshot.js';
import { fingerprintReport } from './learning-analysis.js';

@Injectable()
export class LearningAnalysisService {
  private readonly logger = new Logger(LearningAnalysisService.name);

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
  ) {}

  async get(courseId: bigint) {
    const { members, findings, limitedFindings, health, ...report } =
      await this.db.$transaction(
        (tx) => readLearningSnapshot(tx, courseId, new Date()),
        // Lớp đông / nhiều đề: đọc toàn bộ lượt làm có thể vượt 5 giây mặc định của giao dịch
        { isolationLevel: 'RepeatableRead', timeout: 20_000 },
      );
    const snapshot = {
      ...report,
      priorities: findings.map(
        ({
          key,
          title,
          affected,
          eligible,
          assessments,
          repeated,
          severity,
          questions,
          evidenceIds,
        }) => ({
          key,
          title,
          affected,
          eligible,
          assessments,
          repeated,
          severity,
          questions,
          evidenceIds,
        }),
      ),
    };
    const fingerprint = fingerprintReport(
      snapshot,
      this.config.provider,
      this.config.model,
    );
    const cached = snapshot.hasEvidence
      ? await this.db.courseLearningAnalysis.findUnique({
          where: { courseId_fingerprint: { courseId, fingerprint } },
        })
      : null;
    const result = cached?.result as LearningInterpretation | null | undefined;
    return {
      snapshot,
      members,
      findings,
      limitedFindings,
      health,
      fingerprint,
      interpretation: result ?? null,
      completedAt: cached?.completedAt ?? null,
      processing: Boolean(
        !result && cached?.claimUntil && cached.claimUntil > new Date(),
      ),
    };
  }

  async interpret(courseId: bigint, userId: bigint) {
    // Khóa đã lưu trữ: vẫn xem được số liệu nhưng không gọi AI diễn giải mới
    await assertCourseWritable(this.db, courseId);
    const current = await this.get(courseId);
    if (
      !current.snapshot.hasEvidence ||
      current.interpretation ||
      current.processing
    )
      return current;

    const { fingerprint } = current;
    const now = new Date();
    const claimToken = randomUUID();
    const claimUntil = new Date(now.getTime() + aiRequestCeilingMs(this.config) + 60_000);
    const claimed = await this.db.$transaction(async (tx) => {
      await tx.courseLearningAnalysis.createMany({
        data: { courseId, fingerprint },
        skipDuplicates: true,
      });
      const where = {
        courseId,
        fingerprint,
        completedAt: null,
        OR: [{ claimUntil: null }, { claimUntil: { lte: now } }],
      };
      return tx.courseLearningAnalysis.updateMany({
        where,
        data: { claimToken, claimUntil },
      });
    });
    if (claimed.count !== 1) return this.get(courseId);

    const owned = { courseId, fingerprint, claimToken };
    try {
      const { data } = await this.ai.generateStructured({
        userId,
        source: { courseId: courseId.toString() },
        input: current.snapshot,
        operation: learningAnalysisOperation(this.config.maxInputChars),
      });
      await this.db.courseLearningAnalysis.updateMany({
        where: owned,
        data: {
          result: { ...data },
          completedAt: new Date(),
          claimToken: null,
          claimUntil: null,
        },
      });
    } catch (error) {
      await this.db.courseLearningAnalysis
        .deleteMany({ where: owned })
        .catch(() => {
          this.logger.warn('Không giải phóng được yêu cầu phân tích lớp');
        });
      throw error;
    }

    const latest = await this.get(courseId);
    if (latest.fingerprint === fingerprint && latest.interpretation) {
      await this.prune(courseId, fingerprint).catch(() => {
        this.logger.warn('Không dọn được kết quả phân tích lớp cũ');
      });
    }
    return latest;
  }

  private async prune(courseId: bigint, fingerprint: string) {
    const saved = await this.db.courseLearningAnalysis.findUnique({
      where: { courseId_fingerprint: { courseId, fingerprint } },
      select: { id: true },
    });
    if (!saved) return;
    await this.db.courseLearningAnalysis.deleteMany({
      where: {
        courseId,
        id: { lt: saved.id },
        OR: [
          { completedAt: { not: null } },
          { claimUntil: { lte: new Date() } },
        ],
      },
    });
  }
}
