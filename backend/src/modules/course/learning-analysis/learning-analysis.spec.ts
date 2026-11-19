import { describe, expect, it } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';
import {
  activityPhase,
  fingerprintReport,
  quizParticipation,
  summarizeScores,
} from './learning-analysis.js';
import { fitSentences, learningAnalysisOperation } from './learning-analysis.operation.js';
import type { LearningSnapshot } from './learning-analysis.snapshot.js';

const snapshot: LearningSnapshot = {
  totalStudents: 12,
  participated: 4,
  hasEvidence: true,
  modules: [],
};

describe('learning analysis', () => {
  it('keeps real zero scores and excludes absent or invalid scales', () => {
    const values = [0, 10, 20].map((value) => new Prisma.Decimal(value));
    expect(summarizeScores(new Prisma.Decimal(20), values)).toEqual({
      count: 3,
      averagePercent: 50,
      belowHalf: 1,
    });
    expect(summarizeScores(new Prisma.Decimal(0), values)).toBeNull();
    expect(summarizeScores(new Prisma.Decimal(20), [])).toBeNull();
  });

  it('counts quiz students once and excludes retakes from the first participation in progress', () => {
    expect(
      quizParticipation([
        { studentId: 1n, status: 'SUBMITTED' },
        { studentId: 1n, status: 'GRADED' },
        { studentId: 1n, status: 'IN_PROGRESS' },
        { studentId: 2n, status: 'IN_PROGRESS' },
      ]),
    ).toEqual({ submitted: new Set([1n]), inProgress: 1 });
  });

  it('changes the snapshot fingerprint on participation, phase and model changes', () => {
    const due = new Date('2026-11-18T12:00:00Z');
    expect(activityPhase('PUBLISHED', due, new Date(due.getTime() - 1))).toBe(
      'OPEN',
    );
    expect(activityPhase('PUBLISHED', due, due)).toBe('OVERDUE');
    const hash = fingerprintReport(snapshot, 'mock', 'model');
    expect(fingerprintReport({ ...snapshot }, 'mock', 'model')).toBe(hash);
    expect(
      fingerprintReport({ ...snapshot, participated: 5 }, 'mock', 'model'),
    ).not.toBe(hash);
    expect(fingerprintReport(snapshot, 'mock', 'other-model')).not.toBe(hash);
  });

  it('rejects unsupported evidence and unaccented advice', () => {
    const operation = learningAnalysisOperation(12_000);
    operation.render(snapshot);
    const item = {
      evidenceId: 'class',
      finding: 'Lớp ít tham gia.',
      action: 'Dành thời gian luyện tập.',
      measure: 'Đếm số học viên tham gia.',
      reason: 'Đây là nhóm cần hỗ trợ trước.',
    };
    const output = { summary: 'Tình hình lớp học', priorities: [item] };
    expect(operation.validateOutput(output)).toEqual(output);
    expect(() =>
      operation.validateOutput({
        ...output,
        priorities: [{ ...item, evidenceId: 'quiz-999' }],
      }),
    ).toThrow();
    expect(() =>
      operation.validateOutput({
        ...output,
        priorities: [{ ...item, action: 'On tap lop' }],
      }),
    ).toThrow();
  });

  it('constrains model output to ranked finding keys, rather than activity IDs', () => {
    const operation = learningAnalysisOperation(12_000);
    const priorities = [{ key: 'score-8', title: 'Kết quả thấp', evidenceIds: ['quiz-17'] }];
    const prompt = operation.render({ ...snapshot, priorities });
    // Schema đi kèm prompt của chính lần gọi này
    const schema = JSON.stringify(prompt.outputSchema);
    expect(schema).toContain('"evidenceId":{"type":"string","enum":["score-8"]}');
    expect(prompt.system).toContain('dưới 600 ký tự');
    const item = {
      evidenceId: 'score-8', finding: 'Điểm kiểm tra còn thấp.',
      reason: 'Nhiều học viên cần ôn tập.', action: 'Ôn lại phần địa chỉ mạng.',
      measure: 'Đối chiếu số học viên đạt ở bài mới.',
    };
    expect(operation.validateOutput({ summary: 'Tình hình lớp học', priorities: [item] }).priorities).toEqual([item]);
    expect(() => operation.validateOutput({ summary: 'Tình hình lớp học', priorities: [{ ...item, evidenceId: 'quiz-17' }] })).toThrow();
  });
});

describe('fitSentences', () => {
  const sentence = 'Lớp có nhiều học viên chưa đạt ở chủ đề HTML ngữ nghĩa. ';
  it('trims an over-long AI text at the last sentence that fits instead of rejecting the whole answer', () => {
    const long = sentence.repeat(15).trim();
    const fitted = fitSentences(long) as string;
    expect(fitted.length).toBeLessThanOrEqual(700);
    expect(fitted.endsWith('.')).toBe(true);
    expect(long.startsWith(fitted)).toBe(true);
  });
  it('keeps short text and leaves one unbroken over-long sentence for the validator to reject', () => {
    expect(fitSentences('  Lớp   ổn định. ')).toBe('Lớp ổn định.');
    const runOn = 'Học viên ' + 'cần ôn lại '.repeat(80);
    expect((fitSentences(runOn) as string).length).toBeGreaterThan(700);
  });
});
