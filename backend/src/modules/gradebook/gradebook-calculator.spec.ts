import { describe, it, expect } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import {
  ActivityStatus,
  GradeCategory,
  GradingMethod,
} from '../../generated/prisma/enums.js';
import {
  calculateGradebookMatrix,
  formatDecimal,
} from './gradebook-calculator.js';

describe('gradebook-calculator (Decimal arithmetic)', () => {
  it('formats Prisma.Decimal to 2 decimal places with ROUND_HALF_UP', () => {
    expect(formatDecimal(new Prisma.Decimal('8.555'))).toBe('8.56');
    expect(formatDecimal(new Prisma.Decimal('8.554'))).toBe('8.55');
    expect(formatDecimal(new Prisma.Decimal(10))).toBe('10.00');
  });

  it('normalizes different maxScores to a 10-point scale and computes weighted final score', () => {
    // Assignment 1: 8 / 10 -> 8.00 on scale 10
    // Assignment 2: 85 / 100 -> 8.50 on scale 10
    // Assignment Avg = (8.00 + 8.50) / 2 = 8.25
    // Quiz 1: 18 / 20 -> 9.00 on scale 10
    // Weights: Assignment 40%, Quiz 60%
    // Final = 8.25 * 0.40 + 9.00 * 0.60 = 3.30 + 5.40 = 8.70
    const result = calculateGradebookMatrix({
      assignmentWeight: new Prisma.Decimal('40.00'),
      quizWeight: new Prisma.Decimal('60.00'),
      items: [
        {
          id: '10',
          category: GradeCategory.ASSIGNMENT,
          sourceId: '100',
          title: 'BT 1',
          maxScore: new Prisma.Decimal('10.00'),
          status: ActivityStatus.PUBLISHED,
          dueAt: new Date('2026-10-20T00:00:00Z'),
        },
        {
          id: '11',
          category: GradeCategory.ASSIGNMENT,
          sourceId: '101',
          title: 'BT 2',
          maxScore: new Prisma.Decimal('100.00'),
          status: ActivityStatus.PUBLISHED,
          dueAt: new Date('2026-10-21T00:00:00Z'),
        },
        {
          id: '12',
          category: GradeCategory.QUIZ,
          sourceId: '200',
          title: 'Quiz 1',
          maxScore: new Prisma.Decimal('20.00'),
          status: ActivityStatus.CLOSED,
          dueAt: new Date('2026-10-22T00:00:00Z'),
        },
      ],
      students: [
        {
          id: '1',
          fullName: 'Nguyen Van A',
          email: 'a@example.com',
          avatarUrl: null,
          joinedAt: new Date('2026-10-01T00:00:00Z'),
        },
      ],
      grades: [
        {
          gradeItemId: '10',
          studentId: '1',
          score: new Prisma.Decimal('8.00'),
          gradingMethod: GradingMethod.MANUAL,
          gradedAt: new Date('2026-10-20T10:00:00Z'),
        },
        {
          gradeItemId: '11',
          studentId: '1',
          score: new Prisma.Decimal('85.00'),
          gradingMethod: GradingMethod.MANUAL,
          gradedAt: new Date('2026-10-21T10:00:00Z'),
        },
        {
          gradeItemId: '12',
          studentId: '1',
          score: new Prisma.Decimal('18.00'),
          gradingMethod: GradingMethod.AUTO,
          gradedAt: new Date('2026-10-22T10:00:00Z'),
        },
      ],
    });

    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    expect(row.grades['10']?.score).toBe('8.00');
    expect(row.grades['10']?.scoreOn10).toBe('8.00');
    expect(row.grades['11']?.score).toBe('85.00');
    expect(row.grades['11']?.scoreOn10).toBe('8.50');
    expect(row.grades['12']?.score).toBe('18.00');
    expect(row.grades['12']?.scoreOn10).toBe('9.00');
    expect(row.assignmentAvg).toBe('8.25');
    expect(row.quizAvg).toBe('9.00');
    expect(row.finalScore).toBe('8.70');
    expect(row.weightNormalized).toBe(false);
    expect(result.summary.fullyGradedStudentCount).toBe(1);
  });

  it('normalizes remaining weight to 100% when one category has no graded items', () => {
    const result = calculateGradebookMatrix({
      assignmentWeight: new Prisma.Decimal('40.00'),
      quizWeight: new Prisma.Decimal('60.00'),
      items: [
        {
          id: '10',
          category: GradeCategory.ASSIGNMENT,
          sourceId: '100',
          title: 'BT 1',
          maxScore: new Prisma.Decimal('10.00'),
          status: ActivityStatus.PUBLISHED,
          dueAt: new Date('2026-10-20T00:00:00Z'),
        },
        {
          id: '12',
          category: GradeCategory.QUIZ,
          sourceId: '200',
          title: 'Quiz 1',
          maxScore: new Prisma.Decimal('10.00'),
          status: ActivityStatus.PUBLISHED,
          dueAt: new Date('2026-10-22T00:00:00Z'),
        },
      ],
      students: [
        {
          id: '1',
          fullName: 'Only Assignment Student',
          email: 's1@example.com',
          avatarUrl: null,
          joinedAt: new Date('2026-10-01T00:00:00Z'),
        },
        {
          id: '2',
          fullName: 'Ungraded Student',
          email: 's2@example.com',
          avatarUrl: null,
          joinedAt: new Date('2026-10-01T00:00:00Z'),
        },
      ],
      grades: [
        {
          gradeItemId: '10',
          studentId: '1',
          score: new Prisma.Decimal('7.50'),
          gradingMethod: GradingMethod.MANUAL,
          gradedAt: new Date('2026-10-20T10:00:00Z'),
        },
      ],
    });

    const s1 = result.rows[0];
    expect(s1.assignmentAvg).toBe('7.50');
    expect(s1.quizAvg).toBeNull();
    // Quiz has no grades -> Assignment weight (40%) normalized to 100% -> finalScore = 7.50
    expect(s1.finalScore).toBe('7.50');
    expect(s1.weightNormalized).toBe(true);

    const s2 = result.rows[1];
    expect(s2.assignmentAvg).toBeNull();
    expect(s2.quizAvg).toBeNull();
    expect(s2.finalScore).toBeNull();
    expect(s2.weightNormalized).toBe(false);

    expect(result.averages.items['10']).toBe('7.50');
    expect(result.averages.items['12']).toBeNull();
    expect(result.averages.assignmentAvg).toBe('7.50');
    expect(result.averages.quizAvg).toBeNull();
    expect(result.averages.finalScore).toBe('7.50');
  });

  it('returns null finalScore when only graded category has 0% configured weight', () => {
    const result = calculateGradebookMatrix({
      assignmentWeight: new Prisma.Decimal('0.00'),
      quizWeight: new Prisma.Decimal('100.00'),
      items: [
        {
          id: '10',
          category: GradeCategory.ASSIGNMENT,
          sourceId: '100',
          title: 'BT 1',
          maxScore: new Prisma.Decimal('10.00'),
          status: ActivityStatus.PUBLISHED,
          dueAt: new Date('2026-10-20T00:00:00Z'),
        },
      ],
      students: [
        {
          id: '1',
          fullName: 'Student 1',
          email: 's1@example.com',
          avatarUrl: null,
          joinedAt: new Date('2026-10-01T00:00:00Z'),
        },
      ],
      grades: [
        {
          gradeItemId: '10',
          studentId: '1',
          score: new Prisma.Decimal('9.00'),
          gradingMethod: GradingMethod.MANUAL,
          gradedAt: new Date('2026-10-20T10:00:00Z'),
        },
      ],
    });

    expect(result.rows[0].assignmentAvg).toBe('9.00');
    expect(result.rows[0].finalScore).toBeNull();
  });

  describe('CS-01 / CS-07', () => {
    const items = [
      { id: '1', category: GradeCategory.ASSIGNMENT, sourceId: '1', title: 'BT nhỏ', maxScore: new Prisma.Decimal(5), status: ActivityStatus.PUBLISHED, dueAt: new Date('2026-10-01T00:00:00Z') },
      { id: '2', category: GradeCategory.ASSIGNMENT, sourceId: '2', title: 'Đồ án', maxScore: new Prisma.Decimal(100), status: ActivityStatus.PUBLISHED, dueAt: new Date('2026-10-02T00:00:00Z') },
      { id: '3', category: GradeCategory.ASSIGNMENT, sourceId: '3', title: 'BT chưa tới hạn', maxScore: new Prisma.Decimal(10), status: ActivityStatus.PUBLISHED, dueAt: new Date('2026-12-01T00:00:00Z') },
    ];
    const students = [{ id: 's', fullName: 'A', email: 'a@x', avatarUrl: null, joinedAt: new Date() }];
    const base = {
      assignmentWeight: new Prisma.Decimal(100),
      quizWeight: new Prisma.Decimal(0),
      items,
      students,
      now: new Date('2026-11-01T00:00:00Z'),
    };

    it('TOTAL_POINTS: tổng điểm đạt / tổng điểm tối đa', () => {
      const r = calculateGradebookMatrix({
        ...base,
        aggregation: 'TOTAL_POINTS',
        grades: [
          { gradeItemId: '1', studentId: 's', score: new Prisma.Decimal(5), gradingMethod: GradingMethod.MANUAL, gradedAt: new Date() },
          { gradeItemId: '2', studentId: 's', score: new Prisma.Decimal(50), gradingMethod: GradingMethod.MANUAL, gradedAt: new Date() },
        ],
      });
      // (5 + 50) / (5 + 100) × 10 = 5.24; trung bình tỉ lệ sẽ là (10 + 5) / 2 = 7.5
      expect(r.rows[0].assignmentAvg).toBe('5.24');
    });

    it('missingAsZero: bài quá hạn chưa có điểm = 0 trong điểm chính thức; tạm tính chỉ gồm bài đã chấm; bài chưa tới hạn không tính', () => {
      const grades = [{ gradeItemId: '1', studentId: 's', score: new Prisma.Decimal(5), gradingMethod: GradingMethod.MANUAL, gradedAt: new Date() }];
      const off = calculateGradebookMatrix({ ...base, grades });
      expect(off.rows[0].finalScore).toBe('10.00');
      expect(off.rows[0].missingItemIds).toEqual(['2']);
      const on = calculateGradebookMatrix({ ...base, grades, missingAsZero: true });
      expect(on.rows[0].finalScore).toBe('5.00');
      expect(on.rows[0].provisional.finalScore).toBe('10.00');
    });

    it('hạn riêng còn hiệu lực → chưa tính là thiếu', () => {
      const r = calculateGradebookMatrix({
        ...base,
        grades: [],
        missingAsZero: true,
        dueOverrides: new Map([['s:2', new Date('2026-12-31T00:00:00Z')]]),
      });
      expect(r.rows[0].missingItemIds).toEqual(['1']);
    });

    it('đã nộp / đã làm nhưng chưa có điểm (chờ chấm) → không phải thiếu bài, không tính 0', () => {
      const grades = [{ gradeItemId: '1', studentId: 's', score: new Prisma.Decimal(5), gradingMethod: GradingMethod.MANUAL, gradedAt: new Date() }];
      const r = calculateGradebookMatrix({ ...base, grades, missingAsZero: true, worked: new Set(['s:2']) });
      expect(r.rows[0].missingItemIds).toEqual([]);
      // Điểm chính thức chỉ gồm bài đã chấm, bằng điểm tạm tính — đồ án chờ chấm không kéo điểm về 5.00
      expect(r.rows[0].finalScore).toBe('10.00');
      expect(r.rows[0].provisional.finalScore).toBe('10.00');
    });
  });
});
