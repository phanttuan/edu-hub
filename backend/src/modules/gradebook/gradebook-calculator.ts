import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  GradeCategory,
  GradeAggregation,
  GradingMethod,
} from '../../generated/prisma/enums.js';

const ZERO = new Prisma.Decimal(0);
const TEN = new Prisma.Decimal(10);
const HUNDRED = new Prisma.Decimal(100);

export function formatDecimal(val: Prisma.Decimal): string {
  return val.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}

export function validateWeightsSumTo100(
  assignmentWeight: number | string | Prisma.Decimal,
  quizWeight: number | string | Prisma.Decimal,
): boolean {
  try {
    const wA = new Prisma.Decimal(assignmentWeight);
    const wQ = new Prisma.Decimal(quizWeight);
    if (wA.lessThan(ZERO) || wQ.lessThan(ZERO)) return false;
    if (wA.greaterThan(HUNDRED) || wQ.greaterThan(HUNDRED)) return false;
    return wA.plus(wQ).equals(HUNDRED);
  } catch {
    return false;
  }
}

export interface CalculatorGradeItem {
  id: string;
  category: GradeCategory;
  sourceId: string;
  title: string;
  maxScore: Prisma.Decimal;
  status: ActivityStatus;
  dueAt: Date;
  /**
   * Không tính đầu điểm này vào điểm nhóm / tổng kết (vd. bài tập công bố điểm thủ công chưa công bố,
   * khi tính cho học viên xem — CS-05). Cột vẫn hiển thị.
   */
  excludeFromTotals?: boolean;
}

export interface CalculatorStudent {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  joinedAt: Date;
}

export interface CalculatorGrade {
  gradeItemId: string;
  studentId: string;
  score: Prisma.Decimal;
  gradingMethod: GradingMethod;
  gradedAt: Date;
}

export interface CalculatorInput {
  assignmentWeight: Prisma.Decimal;
  quizWeight: Prisma.Decimal;
  items: CalculatorGradeItem[];
  students: CalculatorStudent[];
  grades: CalculatorGrade[];
  /**
   * CS-01: hoạt động đã quá hạn (theo hạn hiệu lực của từng học viên) hoặc đã đóng mà chưa có điểm
   * được tính là 0 trong điểm chính thức. Mặc định false (chỉ tính bài đã chấm).
   */
  missingAsZero?: boolean;
  /** CS-07: cách gộp đầu điểm trong một nhóm. Mặc định trung bình cộng tỉ lệ (thang 10) */
  aggregation?: GradeAggregation;
  /** Hạn riêng của học viên (CS-15): khóa `${studentId}:${gradeItemId}` → hạn nộp hiệu lực */
  dueOverrides?: Map<string, Date>;
  /**
   * Ô học viên đã nộp bài / đã có lượt làm nhưng chưa có điểm (đang chờ chấm): khóa `${studentId}:${gradeItemId}`.
   * Không phải "thiếu bài" nên không tính 0 dù đã quá hạn — cùng tiêu chí với thao tác "Cho 0 mọi học viên chưa nộp".
   */
  worked?: Set<string>;
  /** Thời điểm tính (để kiểm thử) */
  now?: Date;
}

export interface FormattedGradeCell {
  score: string;
  scoreOn10: string;
  gradingMethod: GradingMethod;
  gradedAt: Date;
}

/** Điểm nhóm / tổng kết theo một cách tính */
export interface ScoreSet {
  assignmentAvg: string | null;
  quizAvg: string | null;
  finalScore: string | null;
}

export interface CalculatedStudentRow {
  student: CalculatorStudent;
  grades: Record<string, FormattedGradeCell | null>;
  /** Điểm chính thức: khi bật missingAsZero thì ô quá hạn chưa có điểm = 0 */
  assignmentAvg: string | null;
  assignmentGradedCount: number;
  quizAvg: string | null;
  quizGradedCount: number;
  finalScore: string | null;
  weightNormalized: boolean;
  /** CS-01: điểm tạm tính — chỉ các đầu điểm đã có điểm */
  provisional: ScoreSet;
  /** Các đầu điểm đã quá hạn / đã đóng mà chưa nộp bài, chưa có điểm (được tính 0 khi bật missingAsZero) */
  missingItemIds: string[];
}

export interface CalculatedMatrix {
  items: Array<{
    id: string;
    category: GradeCategory;
    sourceId: string;
    title: string;
    maxScore: string;
    status: ActivityStatus;
    dueAt: Date;
  }>;
  rows: CalculatedStudentRow[];
  averages: {
    items: Record<string, string | null>;
    assignmentAvg: string | null;
    quizAvg: string | null;
    finalScore: string | null;
  };
  summary: {
    studentCount: number;
    assignmentItemCount: number;
    quizItemCount: number;
    fullyGradedStudentCount: number;
    partiallyGradedStudentCount: number;
    ungradedStudentCount: number;
  };
}

function averageDecimals(values: Prisma.Decimal[]): Prisma.Decimal | null {
  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc.plus(v), ZERO);
  return sum.div(values.length);
}

interface Entry {
  score: Prisma.Decimal;
  max: Prisma.Decimal;
}

/**
 * Điểm một nhóm trên thang 10 (CS-07):
 * - MEAN_OF_PERCENT: trung bình cộng tỉ lệ từng bài (bài 5 điểm nặng như đồ án 100 điểm)
 * - TOTAL_POINTS: tổng điểm đạt / tổng điểm tối đa (bài nhiều điểm nặng hơn)
 */
function groupScore(entries: Entry[], aggregation: GradeAggregation): Prisma.Decimal | null {
  if (entries.length === 0) return null;
  if (aggregation === GradeAggregation.TOTAL_POINTS) {
    const total = entries.reduce((acc, e) => acc.plus(e.max), ZERO);
    if (!total.greaterThan(ZERO)) return null;
    return entries.reduce((acc, e) => acc.plus(e.score), ZERO).div(total).mul(TEN);
  }
  return averageDecimals(entries.map((e) => e.score.div(e.max).mul(TEN)));
}

/** Điểm tổng kết từ hai nhóm; nhóm trống thì nhóm còn lại chiếm 100% (trừ khi cấu hình 0%) */
function combine(
  assignmentAvg: Prisma.Decimal | null,
  quizAvg: Prisma.Decimal | null,
  assignmentWeight: Prisma.Decimal,
  quizWeight: Prisma.Decimal,
): { final: Prisma.Decimal | null; normalized: boolean } {
  if (assignmentAvg !== null && quizAvg !== null) {
    return {
      final: assignmentAvg.mul(assignmentWeight).plus(quizAvg.mul(quizWeight)).div(HUNDRED),
      normalized: false,
    };
  }
  if (assignmentAvg !== null && assignmentWeight.greaterThan(ZERO)) {
    return { final: assignmentAvg, normalized: assignmentWeight.lessThan(HUNDRED) };
  }
  if (quizAvg !== null && quizWeight.greaterThan(ZERO)) {
    return { final: quizAvg, normalized: quizWeight.lessThan(HUNDRED) };
  }
  return { final: null, normalized: false };
}

const fmt = (v: Prisma.Decimal | null) => (v ? formatDecimal(v) : null);

export function calculateGradebookMatrix(
  input: CalculatorInput,
): CalculatedMatrix {
  const { assignmentWeight, quizWeight, items, students, grades } = input;
  const aggregation = input.aggregation ?? GradeAggregation.MEAN_OF_PERCENT;
  const missingAsZero = input.missingAsZero ?? false;
  const now = input.now ?? new Date();

  // Map grade by `${studentId}:${gradeItemId}`
  const gradeMap = new Map<string, CalculatorGrade>();
  for (const g of grades) {
    gradeMap.set(`${g.studentId}:${g.gradeItemId}`, g);
  }

  const assignmentItems = items.filter(
    (i) => i.category === GradeCategory.ASSIGNMENT && i.maxScore.greaterThan(ZERO),
  );
  const quizItems = items.filter(
    (i) => i.category === GradeCategory.QUIZ && i.maxScore.greaterThan(ZERO),
  );

  const itemColumnScores = new Map<string, Prisma.Decimal[]>();
  for (const item of items) {
    itemColumnScores.set(item.id, []);
  }

  const classAssignmentAvgs: Prisma.Decimal[] = [];
  const classQuizAvgs: Prisma.Decimal[] = [];
  const classFinalScores: Prisma.Decimal[] = [];

  let fullyGradedStudentCount = 0;
  let partiallyGradedStudentCount = 0;
  let ungradedStudentCount = 0;

  /** Hoạt động đã quá hạn (theo hạn riêng nếu có) hoặc đã đóng */
  const isOverdue = (studentId: string, item: CalculatorGradeItem) =>
    item.status === ActivityStatus.CLOSED ||
    (input.dueOverrides?.get(`${studentId}:${item.id}`) ?? item.dueAt) < now;

  const rows: CalculatedStudentRow[] = students.map((student) => {
    const rowGrades: Record<string, FormattedGradeCell | null> = {};
    const graded = { assignment: [] as Entry[], quiz: [] as Entry[] };
    const official = { assignment: [] as Entry[], quiz: [] as Entry[] };
    const missingItemIds: string[] = [];
    let totalGradedForStudent = 0;

    for (const item of items) {
      const g = gradeMap.get(`${student.id}:${item.id}`);
      if (!item.maxScore.greaterThan(ZERO)) {
        rowGrades[item.id] = null;
        continue;
      }
      const bucket = item.category === GradeCategory.ASSIGNMENT ? 'assignment' : 'quiz';
      if (!g) {
        rowGrades[item.id] = null;
        if (!item.excludeFromTotals && isOverdue(student.id, item) && !input.worked?.has(`${student.id}:${item.id}`)) {
          missingItemIds.push(item.id);
          if (missingAsZero) official[bucket].push({ score: ZERO, max: item.maxScore });
        }
        continue;
      }

      totalGradedForStudent++;
      const scoreOn10 = g.score.div(item.maxScore).mul(TEN);
      rowGrades[item.id] = {
        score: formatDecimal(g.score),
        scoreOn10: formatDecimal(scoreOn10),
        gradingMethod: g.gradingMethod,
        gradedAt: g.gradedAt,
      };

      itemColumnScores.get(item.id)?.push(g.score);
      if (item.excludeFromTotals) continue;
      graded[bucket].push({ score: g.score, max: item.maxScore });
      official[bucket].push({ score: g.score, max: item.maxScore });
    }

    const provAssignment = groupScore(graded.assignment, aggregation);
    const provQuiz = groupScore(graded.quiz, aggregation);
    const prov = combine(provAssignment, provQuiz, assignmentWeight, quizWeight);

    const offAssignment = groupScore(official.assignment, aggregation);
    const offQuiz = groupScore(official.quiz, aggregation);
    const off = combine(offAssignment, offQuiz, assignmentWeight, quizWeight);

    if (offAssignment !== null) classAssignmentAvgs.push(offAssignment);
    if (offQuiz !== null) classQuizAvgs.push(offQuiz);
    if (off.final !== null) classFinalScores.push(off.final);

    if (items.length > 0 && totalGradedForStudent === items.length) {
      fullyGradedStudentCount++;
    } else if (totalGradedForStudent > 0) {
      partiallyGradedStudentCount++;
    } else {
      ungradedStudentCount++;
    }

    return {
      student,
      grades: rowGrades,
      assignmentAvg: fmt(offAssignment),
      assignmentGradedCount: graded.assignment.length,
      quizAvg: fmt(offQuiz),
      quizGradedCount: graded.quiz.length,
      finalScore: fmt(off.final),
      weightNormalized: off.normalized,
      provisional: {
        assignmentAvg: fmt(provAssignment),
        quizAvg: fmt(provQuiz),
        finalScore: fmt(prov.final),
      },
      missingItemIds,
    };
  });

  const itemAverages: Record<string, string | null> = {};
  for (const item of items) {
    const colAvg = averageDecimals(itemColumnScores.get(item.id) ?? []);
    itemAverages[item.id] = colAvg ? formatDecimal(colAvg) : null;
  }

  const overallAssignmentAvg = averageDecimals(classAssignmentAvgs);
  const overallQuizAvg = averageDecimals(classQuizAvgs);
  const overallFinalScore = averageDecimals(classFinalScores);

  return {
    items: items.map((i) => ({
      id: i.id,
      category: i.category,
      sourceId: i.sourceId,
      title: i.title,
      maxScore: formatDecimal(i.maxScore),
      status: i.status,
      dueAt: i.dueAt,
    })),
    rows,
    averages: {
      items: itemAverages,
      assignmentAvg: fmt(overallAssignmentAvg),
      quizAvg: fmt(overallQuizAvg),
      finalScore: fmt(overallFinalScore),
    },
    summary: {
      studentCount: students.length,
      assignmentItemCount: assignmentItems.length,
      quizItemCount: quizItems.length,
      fullyGradedStudentCount,
      partiallyGradedStudentCount,
      ungradedStudentCount,
    },
  };
}
