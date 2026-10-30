import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  GradeCategory,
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
}

export interface FormattedGradeCell {
  score: string;
  scoreOn10: string;
  gradingMethod: GradingMethod;
  gradedAt: Date;
}

export interface CalculatedStudentRow {
  student: CalculatorStudent;
  grades: Record<string, FormattedGradeCell | null>;
  assignmentAvg: string | null;
  assignmentGradedCount: number;
  quizAvg: string | null;
  quizGradedCount: number;
  finalScore: string | null;
  weightNormalized: boolean;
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

export function calculateGradebookMatrix(
  input: CalculatorInput,
): CalculatedMatrix {
  const { assignmentWeight, quizWeight, items, students, grades } = input;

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

  const rows: CalculatedStudentRow[] = students.map((student) => {
    const rowGrades: Record<string, FormattedGradeCell | null> = {};
    const assignmentScores10: Prisma.Decimal[] = [];
    const quizScores10: Prisma.Decimal[] = [];
    let totalGradedForStudent = 0;

    for (const item of items) {
      const g = gradeMap.get(`${student.id}:${item.id}`);
      if (!g || !item.maxScore.greaterThan(ZERO)) {
        rowGrades[item.id] = null;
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

      if (item.category === GradeCategory.ASSIGNMENT) {
        assignmentScores10.push(scoreOn10);
      } else {
        quizScores10.push(scoreOn10);
      }
    }

    const rawAssignmentAvg = averageDecimals(assignmentScores10);
    const rawQuizAvg = averageDecimals(quizScores10);

    let rawFinalScore: Prisma.Decimal | null = null;
    let weightNormalized = false;

    const hasAssignment = rawAssignmentAvg !== null;
    const hasQuiz = rawQuizAvg !== null;

    if (hasAssignment && hasQuiz) {
      rawFinalScore = rawAssignmentAvg
        .mul(assignmentWeight)
        .plus(rawQuizAvg.mul(quizWeight))
        .div(HUNDRED);
    } else if (hasAssignment && !hasQuiz) {
      if (assignmentWeight.greaterThan(ZERO)) {
        rawFinalScore = rawAssignmentAvg;
        weightNormalized = assignmentWeight.lessThan(HUNDRED);
      }
    } else if (!hasAssignment && hasQuiz) {
      if (quizWeight.greaterThan(ZERO)) {
        rawFinalScore = rawQuizAvg;
        weightNormalized = quizWeight.lessThan(HUNDRED);
      }
    }

    if (rawAssignmentAvg !== null) classAssignmentAvgs.push(rawAssignmentAvg);
    if (rawQuizAvg !== null) classQuizAvgs.push(rawQuizAvg);
    if (rawFinalScore !== null) classFinalScores.push(rawFinalScore);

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
      assignmentAvg: rawAssignmentAvg ? formatDecimal(rawAssignmentAvg) : null,
      assignmentGradedCount: assignmentScores10.length,
      quizAvg: rawQuizAvg ? formatDecimal(rawQuizAvg) : null,
      quizGradedCount: quizScores10.length,
      finalScore: rawFinalScore ? formatDecimal(rawFinalScore) : null,
      weightNormalized,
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
      assignmentAvg: overallAssignmentAvg
        ? formatDecimal(overallAssignmentAvg)
        : null,
      quizAvg: overallQuizAvg ? formatDecimal(overallQuizAvg) : null,
      finalScore: overallFinalScore ? formatDecimal(overallFinalScore) : null,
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
