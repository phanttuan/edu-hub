import { describe, expect, it } from 'vitest';
import {
  compareCohort,
  summarizeMember,
  summarizeRetake,
} from './member-analysis.js';

describe('member learning analysis', () => {
  it('keeps zero scores and locates the weakest module and first low score', () => {
    const row = { moduleId: '2', moduleTitle: 'Mạng', title: 'Kiểm tra' };
    const report = summarizeMember([
      { ...row, at: '2026-11-18', percent: 25 },
      {
        ...row,
        moduleId: '1',
        moduleTitle: 'Nhập môn',
        at: '2026-11-14',
        percent: 80,
      },
      { ...row, at: '2026-11-17', percent: 0 },
    ]);
    expect(report.average).toBe(35);
    expect(report.weakest).toEqual({ title: 'Mạng', average: 12.5, count: 2 });
    expect(report.firstLowAt).toBe('2026-11-17');
    expect(report.change).toBe(25);
    expect(summarizeMember([])).toMatchObject({
      average: null,
      weakest: null,
      change: null,
    });
  });

  it('compares the first and latest graded attempt in attempt order', () => {
    const first = { number: 1, at: '2026-11-16', percent: 25 };
    const latest = { number: 3, at: '2026-11-18', percent: 60 };
    expect(summarizeRetake([latest, first])).toEqual({ first, latest });
    expect(summarizeRetake([first])).toBeNull();
  });

  it('intersects the actual groups and keeps unavailable signals separate from zero', () => {
    const scores = [
      { studentId: 1n, percent: 40 },
      { studentId: 2n, percent: 50 },
    ];
    expect(compareCohort(scores, new Set([1n]), new Set([2n]))).toEqual({
      low: 1,
      other: 1,
      lowWithoutCompletion: 0,
      otherWithoutCompletion: 1,
      lowMissingAssignment: 0,
      otherMissingAssignment: 1,
    });
    expect(compareCohort(scores, null, null)).toMatchObject({
      lowWithoutCompletion: null,
      lowMissingAssignment: null,
    });
  });
});
