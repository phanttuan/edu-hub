import { describe, expect, it } from 'vitest';
import {
  buildFinding,
  hasEnoughEvidence,
  isClassWide,
  rankFindings,
  skillScores,
  type Evidence,
} from './learning-findings.js';
import { reviewQuestionOperation } from './learning-follow-up.operation.js';
import {
  parseSnapshot,
  toStudentSnapshot,
} from '../../quiz-attempt/quiz-grading.js';

const low = (memberId: string, activityId: string, day: number): Evidence => ({
  memberId,
  activityId,
  at: `2026-11-${day}`,
  value: 1 / 3,
  questions: 3,
});

describe('learning findings', () => {
  it('needs at least 2 learners and 10% of the class before a result finding becomes a priority', () => {
    const score = (eligible: number) =>
      buildFinding('score-1', 'Chủ đề 1 · Kết quả dưới 50%', '1', { kind: 'score', threshold: 0.5 }, [low('a', 'quiz-1', 12)], eligible);
    // Chỉ một học viên có điểm → chưa đủ kết luận
    expect(hasEnoughEvidence(score(1), 20)).toBe(false);
    expect(hasEnoughEvidence(score(2), 20)).toBe(true);
    // Lớp 40 người cần ít nhất 4 người có điểm
    expect(hasEnoughEvidence(score(3), 40)).toBe(false);
    expect(hasEnoughEvidence(score(4), 40)).toBe(true);
    // Quá hạn chưa nộp là sự kiện cụ thể — luôn đủ căn cứ
    const overdue = buildFinding('submission-1', 'Quá hạn', '1', { kind: 'submission', threshold: 1 }, [{ ...low('a', 'assignment-1', 12), value: 0 }], 1);
    expect(hasEnoughEvidence(overdue, 40)).toBe(true);
  });

  it('asks the review question to keep the source objective and Bloom level when there is one', () => {
    const op = reviewQuestionOperation('SINGLE');
    const source = { content: 'Câu gốc về mảng?', choices: [{ content: 'A', isCorrect: true }, { content: 'B', isCorrect: false }], kind: 'SINGLE' as const, skill: 'Mảng' };
    expect(() => op.validateInput({ ...source, objective: 'Vận dụng phương thức map', bloomLevel: 'APPLY' })).not.toThrow();
    expect(() => op.validateInput({ ...source, bloomLevel: 'MASTER' })).toThrow();
    expect(op.render(source).system).toContain('bloomLevel');
    expect(JSON.parse(op.render({ ...source, bloomLevel: 'APPLY', objective: 'Vận dụng phương thức map' }).user)).toMatchObject({ bloomLevel: 'APPLY' });
  });

  it('keeps the same affected people, supersedes older results and counts repeated evidence on separate days', () => {
    const finding = buildFinding(
      'broadcast',
      'Broadcast',
      '3',
      { kind: 'skill', threshold: 2 / 3, skillId: '9' },
      [
        low('a', 'quiz-1', 12),
        low('a', 'quiz-2', 15),
        low('b', 'quiz-1', 12),
        { ...low('b', 'quiz-2', 15), value: 1 },
      ],
      2,
    );
    expect(finding.members).toEqual([{ id: 'a', value: 1 / 3 }]);
    expect(finding).toMatchObject({
      affected: 1,
      repeated: 1,
      questions: 3,
      evidenceIds: ['quiz-2', 'quiz-1'],
    });
  });

  it('ranks by affected learners and deduplicates a module finding when the skill explains the same cohort', () => {
    const evidence = [low('a', 'quiz-1', 12), low('b', 'quiz-1', 12)];
    const broad = buildFinding(
      'module',
      'Module',
      '3',
      { kind: 'score', threshold: 0.5 },
      evidence,
      4,
    );
    const specific = buildFinding(
      'skill',
      'Broadcast',
      '3',
      { kind: 'skill', threshold: 2 / 3 },
      evidence,
      4,
    );
    const larger = buildFinding(
      'missed',
      'Quá hạn',
      '3',
      { kind: 'submission', threshold: 1 },
      [...evidence, low('c', 'quiz-1', 12)],
      4,
    );
    expect(
      rankFindings([broad, specific, larger]).map(({ key }) => key),
    ).toEqual(['missed', 'skill']);
  });

  it('ignores unlabelled questions in skill statistics and strips labels from student snapshots', () => {
    const skill = { id: '8', name: 'Broadcast' };
    expect(
      skillScores([
        { questionSnapshot: { skill }, attemptAnswer: { isCorrect: true } },
        { questionSnapshot: {}, attemptAnswer: { isCorrect: true } },
        { questionSnapshot: { skill }, attemptAnswer: null },
      ]),
    ).toEqual([{ skill, correct: 1, total: 2, value: 0.5 }]);
    const snapshot = parseSnapshot({ skill, choices: [] });
    expect(snapshot.skill).toEqual(skill);
    expect(toStudentSnapshot(snapshot)).not.toHaveProperty('skill');
  });

  it('uses one ranking for all kinds, applying affected rate before recency and stable keys', () => {
    const base = buildFinding('base', 'Điểm', '3', { kind: 'score', threshold: 0.5 }, [low('a', 'quiz-1', 12)], 4);
    const rows = [
      { ...base, key: 'small-new', criterion: { kind: 'submission', threshold: 1 } as const, updatedAt: '2026-11-20' },
      { ...base, key: 'b-high-rate', eligible: 2 },
      { ...base, key: 'a-high-rate', eligible: 2 },
      { ...base, key: 'repeated', repeated: 1 },
      { ...base, key: 'most-affected', affected: 2, eligible: 10 },
    ];
    const keys = (items: typeof rows) => rankFindings(items).map(({ key }) => key);
    expect(keys(rows)).toEqual(['most-affected', 'repeated', 'a-high-rate']);
    expect(keys([...rows].reverse())).toEqual(keys(rows));
    expect(keys(rows.slice(0, 3))).toEqual(['a-high-rate', 'b-high-rate', 'small-new']);
  });

  it('rejects an AI draft with the wrong number of correct choices', () => {
    const draft = {
      content: 'Địa chỉ nào đúng?',
      explanation: 'Kiểm tra địa chỉ cuối.',
      choices: [
        { content: '.63', isCorrect: true },
        { content: '.127', isCorrect: true },
        { content: '.64', isCorrect: false },
      ],
    };
    expect(() =>
      reviewQuestionOperation('SINGLE').validateOutput(draft),
    ).toThrow();
    expect(reviewQuestionOperation('MULTIPLE').validateOutput(draft)).toEqual(
      draft,
    );
  });
});

describe('isClassWide', () => {
  const rows = (values: number[]) =>
    values.map((value, i) => ({ memberId: String(i + 1), activityId: 'quiz-1', at: '2026-11-10T00:00:00.000Z', value, questions: 2 }));
  const skill = { kind: 'skill' as const, threshold: 2 / 3, skillId: '9' };

  it('treats a gap shared by most learners as a class-level issue, not individual support', () => {
    // 8/10 học viên cùng hụt → xử lý cho cả lớp
    const shared = buildFinding('skill-1-9', 'HTML ngữ nghĩa', '1', skill, rows([0, 0.5, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 1, 1]), 10);
    expect(isClassWide(shared)).toBe(true);
    // 3/10 học viên hụt → hỗ trợ riêng từng người
    const some = buildFinding('skill-1-9', 'HTML ngữ nghĩa', '1', skill, rows([0, 0.5, 0.5, 1, 1, 1, 1, 1, 1, 1]), 10);
    expect(isClassWide(some)).toBe(false);
  });

  it('never treats overdue work as class-wide: each learner still has to submit', () => {
    const overdue = buildFinding('submission-1', 'Quá hạn', '1', { kind: 'submission', threshold: 1 }, rows([0, 0, 0]), 3);
    expect(isClassWide(overdue)).toBe(false);
  });
});
