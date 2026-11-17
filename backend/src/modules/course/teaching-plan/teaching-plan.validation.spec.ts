import { describe, expect, it } from 'vitest';
import {
  addDays,
  calendarDate,
  validatePlanInput,
  validatePlanWeeks,
  weekBounds,
} from './teaching-plan.validation.js';

const input = () =>
  validatePlanInput({
    subjectName: ' Toán ',
    startDate: '2028-02-26',
    weekCount: 1,
    sessionsPerWeek: 2,
  });
const lesson = () => ({
  clientKey: 'lesson-1',
  kind: 'LESSON',
  title: 'Bài học',
  summary: '',
  sessionNumber: 1,
});
const weeks = () => [
  { title: 'Tuần 1', isReviewWeek: false, items: [lesson()] },
];

describe('Teaching plan validation', () => {
  it('rejects 24:00 and caps items per week and per plan', () => {
    const quiz = {
      ...lesson(),
      kind: 'QUIZ',
      scoringEnabled: true,
      openAt: '2028-02-26T24:00:00+07:00',
      dueAt: '2028-03-03T23:59:00+07:00',
    };
    expect(() =>
      validatePlanWeeks([{ ...weeks()[0], items: [quiz] }], input(), false),
    ).toThrow();
    const many = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, i) => ({
        ...lesson(),
        clientKey: `${prefix}-${i}`,
      }));
    expect(() =>
      validatePlanWeeks(
        [{ ...weeks()[0], items: many(21, 'a') }],
        input(),
        false,
      ),
    ).toThrow();
    expect(() =>
      validatePlanWeeks(
        Array.from({ length: 11 }, (_, i) => ({
          ...weeks()[0],
          items: many(20, String(i)),
        })),
        { ...input(), weekCount: 11 },
        false,
      ),
    ).toThrow();
  });
  it('normalizes input and handles leap years with UTC+7 boundaries', () => {
    expect(input().subjectName).toBe('Toán');
    expect(addDays('2028-02-26', 6)).toBe('2028-03-03');
    expect(new Date(weekBounds('2028-02-26', 0).start).toISOString()).toBe(
      '2028-02-25T17:00:00.000Z',
    );
    expect(validatePlanWeeks(weeks(), input(), false)).toEqual(weeks());
  });
  it.each([
    '0000-01-01',
    '2027-02-29',
    '2028-02-30',
    '2028-13-01',
    '2028-2-01',
    'invalid',
  ])('rejects invalid date %s', (date) => {
    expect(() => calendarDate(date)).toThrow();
  });
  it.each([
    { weekCount: 0 },
    { weekCount: 31 },
    { sessionsPerWeek: 8 },
    { sessionsPerWeek: '2' },
    { subjectName: '' },
    { status: 'PUBLISHED' },
  ])('rejects invalid input %j', (change) => {
    expect(() => validatePlanInput({ ...input(), ...change })).toThrow();
  });
  it('rejects missing weeks, empty weeks, duplicate keys and out-of-range sessions', () => {
    expect(() => validatePlanWeeks([], input(), false)).toThrow();
    expect(() =>
      validatePlanWeeks([{ ...weeks()[0], items: [] }], input(), false),
    ).toThrow();
    expect(() =>
      validatePlanWeeks(
        [{ ...weeks()[0], items: [lesson(), lesson()] }],
        input(),
        false,
      ),
    ).toThrow();
    expect(() =>
      validatePlanWeeks(
        [{ ...weeks()[0], items: [{ ...lesson(), sessionNumber: 3 }] }],
        input(),
        false,
      ),
    ).toThrow();
  });
  it('requires explicit valid milestone times only when calendar is requested', () => {
    const quiz = {
      ...lesson(),
      kind: 'QUIZ',
      scoringEnabled: true,
      openAt: '2028-02-26T00:00:00+07:00',
      dueAt: '2028-03-03T23:59:00+07:00',
    };
    const data = [{ ...weeks()[0], items: [quiz] }];
    expect(validatePlanWeeks(data, input(), false)[0].items[0].openAt).toBe(
      '2028-02-25T17:00:00.000Z',
    );
    expect(() => validatePlanWeeks(data, input(), true)).toThrow();
    expect(() =>
      validatePlanWeeks(
        [{ ...data[0], items: [{ ...quiz, dueAt: quiz.openAt }] }],
        input(),
        false,
      ),
    ).toThrow();
    expect(() =>
      validatePlanWeeks(
        [
          {
            ...data[0],
            items: [{ ...quiz, dueAt: '2028-03-04T00:00:00+07:00' }],
          },
        ],
        input(),
        false,
      ),
    ).toThrow();
  });
  it('rejects untrusted publication fields and uses the existing maximum score', () => {
    expect(() =>
      validatePlanWeeks(
        [{ ...weeks()[0], items: [{ ...lesson(), status: 'PUBLISHED' }] }],
        input(),
        false,
      ),
    ).toThrow();
    const assignment = {
      ...lesson(),
      kind: 'ASSIGNMENT',
      maxScore: 1000,
      openAt: '2028-02-26T00:00:00+07:00',
      dueAt: '2028-03-03T23:59:00+07:00',
    };
    expect(
      validatePlanWeeks(
        [{ ...weeks()[0], items: [assignment] }],
        input(),
        false,
      )[0].items[0].maxScore,
    ).toBe(1000);
    expect(() =>
      validatePlanWeeks(
        [{ ...weeks()[0], items: [{ ...assignment, maxScore: 1.001 }] }],
        input(),
        false,
      ),
    ).toThrow();
  });
});
