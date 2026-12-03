import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional, type OnModuleInit } from '@nestjs/common';
import type { JobContext } from '../../../common/jobs/job-queue.js';
import { AiJobRunner, reportAiProgress, type AiJobEnqueued } from '../../ai/ai-job.helper.js';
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

/** NC-D1: loại việc nền diễn giải tình hình học tập trên hàng đợi `ai` */
export const LEARNING_ANALYSIS_JOB = 'ai.learning-analysis';
type InterpretJobPayload = { userId: string; courseId: string };

@Injectable()
export class LearningAnalysisService implements OnModuleInit {
  private readonly logger = new Logger(LearningAnalysisService.name);
  private readonly aiJobs: AiJobRunner;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(AI_CONFIG) private readonly config: AiConfig,
    @Optional() @Inject(AiJobRunner) aiJobs?: AiJobRunner,
  ) {
    this.aiJobs = aiJobs ?? new AiJobRunner();
  }

  onModuleInit() {
    this.aiJobs.register<InterpretJobPayload>(LEARNING_ANALYSIS_JOB, (payload, ctx) =>
      this.interpret(BigInt(payload.courseId), BigInt(payload.userId), ctx),
    );
  }

  /**
   * NC-D1: kiểm tra khóa học còn ghi được, AI đang bật và hạn mức rồi xếp phần diễn giải vào hàng đợi `ai` → `{ jobId }`.
   * Việc nền trả về đúng `data` của phản hồi đồng bộ trước đây (trạng thái phân tích, kèm `interpretation` khi xong).
   * Bấm lại khi việc của cùng khóa học còn chạy → nhận lại mã việc đó; nhiều máy chủ vẫn chỉ một lần gọi AI nhờ
   * cột giữ chỗ `claimUntil` trong bảng kết quả.
   */
  async requestInterpret(courseId: bigint, userId: bigint): Promise<AiJobEnqueued> {
    await assertCourseWritable(this.db, courseId);
    // Ảnh chụp số liệu chỉ dựng trong việc nền (đọc nặng) → ở đây chỉ kiểm tra AI đang bật và còn lượt trong ngày
    await this.ai.preflight(
      {
        userId,
        source: { courseId: courseId.toString() },
        input: undefined as never,
        operation: learningAnalysisOperation(this.config.maxInputChars),
      },
      { validateInput: false },
    );
    return this.aiJobs.enqueue<InterpretJobPayload>({
      type: LEARNING_ANALYSIS_JOB,
      userId,
      payload: { userId: userId.toString(), courseId: courseId.toString() },
      lock: {
        key: `learning-analysis:${courseId}:${userId}`,
        mode: 'join',
        busyMessage: 'AI đang phân tích tình hình học tập của lớp. Vui lòng chờ hoàn tất.',
      },
    });
  }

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

  /** Thân việc nền diễn giải (chạy trong hàng đợi; kiểm thử gọi trực tiếp) */
  async interpret(courseId: bigint, userId: bigint, ctx?: JobContext) {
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
    await reportAiProgress(ctx, 20);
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
