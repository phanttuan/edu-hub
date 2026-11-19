import { describe, expect, it } from 'vitest';
import {
  buildFinding,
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
