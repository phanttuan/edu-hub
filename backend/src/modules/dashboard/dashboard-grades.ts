import { Prisma } from '../../generated/prisma/client.js';
import { ActivityStatus, GradeCategory, type GradeAggregation, type GradingMethod } from '../../generated/prisma/enums.js';
import {
  calculateGradebookMatrix,
  formatDecimal,
  type CalculatorGradeItem,
  type CalculatorInput,
} from '../gradebook/gradebook-calculator.js';

const DEFAULT_WEIGHT = new Prisma.Decimal(50);
const ZERO = new Prisma.Decimal(0);
const TEN = new Prisma.Decimal(10);
const VISIBLE_STATUSES = new Set<ActivityStatus>([ActivityStatus.PUBLISHED, ActivityStatus.CLOSED]);

/** Đầu điểm của một khóa học kèm hoạt động nguồn (đúng các cột sổ điểm cần) */
export interface LearnerGradeItemRow {
  id: bigint;
  courseId: bigint;
  category: GradeCategory;
  maxScore: Prisma.Decimal;
  assignment: {
    id: bigint;
    title: string;
    status: ActivityStatus;
    dueAt: Date;
    manualGradeRelease: boolean;
    gradesReleasedAt: Date | null;
  } | null;
  quiz: { id: bigint; title: string; status: ActivityStatus; dueAt: Date } | null;
}

export interface LearnerGradeRow {
  id: bigint;
  gradeItemId: bigint;
  score: Prisma.Decimal;
  gradingMethod: GradingMethod;
  gradedAt: Date;
}

export interface LearnerGradeConfig {
  courseId: bigint;
  assignmentWeight: Prisma.Decimal;
  quizWeight: Prisma.Decimal;
  missingAsZero?: boolean;
  aggregation?: GradeAggregation;
}

/** Điểm của bài tập công bố thủ công mà giáo viên chưa công bố → học viên chưa được thấy (CS-05) */
export const isPendingRelease = (a: LearnerGradeItemRow['assignment']) =>
  !!a && a.manualGradeRelease && a.gradesReleasedAt === null;

export interface LearnerCourseItem {
  gradeItemId: string;
  kind: 'ASSIGNMENT' | 'QUIZ';
  activityId: string;
  title: string;
  dueAt: Date;
  maxScore: string;
  /** null: chưa có điểm hoặc điểm chưa được công bố */
  score: string | null;
  scoreOn10: string | null;
  gradedAt: Date | null;
  /** Giáo viên đã chấm nhưng chưa công bố điểm (không lộ có điểm hay chưa) */
  pendingRelease: boolean;
}

export interface LearnerCourseGrades {
  courseId: bigint;
  assignmentWeight: string;
  quizWeight: string;
  assignmentAvg: string | null;
  quizAvg: string | null;
  finalScore: string | null;
  weightNormalized: boolean;
  gradedCount: number;
  itemCount: number;
  items: LearnerCourseItem[];
}

/**
 * Điểm của MỘT học viên trong một khóa học, tính bằng đúng hàm của sổ điểm (CS-35) — cùng tập đầu điểm
 * (hoạt động PUBLISHED / CLOSED, thang điểm > 0), cùng trọng số, cùng cách gộp.
 * Đầu điểm bài tập chưa công bố điểm bị loại khỏi phép tính của học viên (không tính, không lộ).
 */
export function computeLearnerCourseGrades(
  studentId: bigint,
  courseId: bigint,
  config: LearnerGradeConfig | undefined,
  gradeItems: LearnerGradeItemRow[],
  grades: LearnerGradeRow[],
  /** Hạn riêng của học viên theo hoạt động: khóa `ASSIGNMENT:<id>` / `QUIZ:<id>` (CS-15, dùng khi bài thiếu tính 0) */
  dueOverrides: Map<string, Date> = new Map(),
): LearnerCourseGrades {
  const items: (CalculatorGradeItem & { pendingRelease: boolean; kind: 'ASSIGNMENT' | 'QUIZ' })[] = [];
  for (const gi of gradeItems) {
    if (!gi.maxScore.greaterThan(ZERO)) continue;
    const src = gi.assignment ?? gi.quiz;
    if (!src || !VISIBLE_STATUSES.has(src.status)) continue;
    items.push({
      id: gi.id.toString(),
      category: gi.category,
      sourceId: src.id.toString(),
      title: src.title,
      maxScore: gi.maxScore,
      status: src.status,
      dueAt: dueOverrides.get(`${gi.category}:${src.id}`) ?? src.dueAt,
      pendingRelease: isPendingRelease(gi.assignment),
      kind: gi.assignment ? 'ASSIGNMENT' : 'QUIZ',
    });
  }
  const released = items.filter((i) => !i.pendingRelease);
  const releasedIds = new Set(released.map((i) => i.id));
  const myGrades = grades.filter((g) => releasedIds.has(g.gradeItemId.toString()));
  const sid = studentId.toString();

  const assignmentWeight = config?.assignmentWeight ?? DEFAULT_WEIGHT;
  const quizWeight = config?.quizWeight ?? DEFAULT_WEIGHT;
  // Cấu hình gộp điểm mới của sổ điểm (bỏ điểm thiếu = 0, cách gộp) truyền nguyên cho hàm tính
  const extras = {
    ...(config?.missingAsZero !== undefined && { missingAsZero: config.missingAsZero }),
    ...(config?.aggregation !== undefined && { aggregation: config.aggregation }),
  };
  const input: CalculatorInput = {
    ...extras,
    assignmentWeight,
    quizWeight,
    items: released.map(({ pendingRelease: _p, kind: _k, ...item }) => item),
    // Chỉ một hàng (chính học viên): phép tính từng hàng độc lập nên kết quả trùng với sổ điểm của lớp
    students: [{ id: sid, fullName: '', email: '', avatarUrl: null, joinedAt: new Date(0) }],
    grades: myGrades.map((g) => ({
      gradeItemId: g.gradeItemId.toString(),
      studentId: sid,
      score: g.score,
      gradingMethod: g.gradingMethod,
      gradedAt: g.gradedAt,
    })),
  };
  const row = calculateGradebookMatrix(input).rows[0];
  const gradeByItem = new Map(myGrades.map((g) => [g.gradeItemId.toString(), g]));

  return {
    courseId,
    assignmentWeight: formatDecimal(assignmentWeight),
    quizWeight: formatDecimal(quizWeight),
    assignmentAvg: row?.assignmentAvg ?? null,
    quizAvg: row?.quizAvg ?? null,
    finalScore: row?.finalScore ?? null,
    weightNormalized: row?.weightNormalized ?? false,
    gradedCount: myGrades.length,
    itemCount: items.length,
    items: items
      .map((item) => {
        const g = item.pendingRelease ? undefined : gradeByItem.get(item.id);
        return {
          gradeItemId: item.id,
          kind: item.kind,
          activityId: item.sourceId,
          title: item.title,
          dueAt: item.dueAt,
          maxScore: formatDecimal(item.maxScore),
          score: g ? formatDecimal(g.score) : null,
          scoreOn10: g ? formatDecimal(g.score.div(item.maxScore).mul(TEN)) : null,
          gradedAt: g?.gradedAt ?? null,
          pendingRelease: item.pendingRelease,
        };
      })
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime()),
  };
}
