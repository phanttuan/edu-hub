import { describe, expect, it } from 'vitest';
import {
  validatePlanInput,
  validateSuggestionInput,
  validatePlanModules,
} from './teaching-plan.validation.js';
const input = () =>
  validatePlanInput({
    subjectName: ' Math ',
    learningObjectives: ' Solve problems ',
    mainTopics: ' Algebra\nGeometry ',
    syllabus: ' Outline ',
    moduleCount: 1,
  });
const lesson = () => ({
  clientKey: 'one',
  kind: 'LESSON',
  title: 'Lesson',
  summary: '',
  lessonType: 'PAGE',
  content: '<p>Content</p>',
  status: 'DRAFT',
});
const modules = (item: unknown = lesson()) => [
  { title: 'Module', items: [item] },
];
describe('Module plan validation', () => {
  it('requires bounded textual objectives and topics for new plans and trims them', () => {
    expect(input()).toMatchObject({
      learningObjectives: 'Solve problems',
      mainTopics: 'Algebra\nGeometry',
    });
    for (const field of ['learningObjectives', 'mainTopics']) {
      for (const value of [
        undefined,
        null,
        '',
        ' \n ',
        123,
        ['Topic'],
        'a'.repeat(2001),
        'Bad\u0000input',
      ]) {
        expect(() =>
          validatePlanInput({ ...input(), [field]: value }),
        ).toThrow();
      }
      expect(
        validatePlanInput({ ...input(), [field]: 'a'.repeat(2000) })[
          field as 'learningObjectives' | 'mainTopics'
        ],
      ).toHaveLength(2000);
    }
  });
  it('rejects weak AI outlines and control characters while retaining educational text', () => {
    for (const syllabus of [
      'abc',
      ' '.repeat(60),
      'a'.repeat(60),
      '1234567890'.repeat(6),
    ]) {
      expect(() => validateSuggestionInput({ ...input(), syllabus })).toThrow();
    }
    const syllabus =
      'Mục tiêu: hiểu mạng máy tính.\nChủ đề: TCP/IP, định tuyến và thực hành cấu hình mạng.';
    expect(validateSuggestionInput({ ...input(), syllabus }).syllabus).toBe(
      syllabus,
    );
    expect(() =>
      validatePlanInput({ ...input(), syllabus: `${syllabus}\u0000` }),
    ).toThrow();
  });
  it('stores the same sanitized lesson fields and normalized URL as the existing editor', () => {
    const result = validatePlanModules(
      modules({ ...lesson(), content: '<p>Safe</p><script>alert(1)</script>' }),
      input(),
      true,
    );
    expect(result[0].items[0].content).toBe('<p>Safe</p>');
    expect(
      validatePlanModules(
        modules({ ...lesson(), lessonType: 'URL', externalUrl: 'example.com' }),
        input(),
        true,
      )[0].items[0].externalUrl,
    ).toBe('https://example.com/');
  });
  it('requires an outline and accepts 1–30 modules without calendar fields', () => {
    expect(input()).toMatchObject({
      subjectName: 'Math',
      syllabus: 'Outline',
      moduleCount: 1,
    });
    for (const patch of [
      { syllabus: '' },
      { syllabus: '   ' },
      { moduleCount: 0 },
      { moduleCount: 31 },
      { moduleCount: '2' },
      { startDate: '2028-01-01' },
      { weekCount: 2 },
      { sessionsPerWeek: 2 },
    ])
      expect(() => validatePlanInput({ ...input(), ...patch })).toThrow();
  });
  it('keeps suggestions incomplete but requires activity times even for drafts at apply', () => {
    const assignment = {
      clientKey: 'a',
      kind: 'ASSIGNMENT',
      title: 'Assignment',
      summary: '',
      status: 'DRAFT',
      maxScore: 10,
    };
    expect(
      validatePlanModules(modules(assignment), input(), false)[0].items[0],
    ).not.toHaveProperty('openAt');
    expect(() =>
      validatePlanModules(modules(assignment), input(), true),
    ).toThrow();
    expect(
      validatePlanModules(
        modules({
          ...assignment,
          openAt: '2028-02-26T09:00:00+07:00',
          dueAt: '2028-04-10T09:00:00+07:00',
        }),
        input(),
        true,
      )[0].items[0].openAt,
    ).toBe('2028-02-26T02:00:00.000Z');
  });
  it.each([
    '2028-02-30T09:00:00+07:00',
    '2028-02-26T24:00:00+07:00',
    '2028-02-26T10:60:00+07:00',
    '2028-02-26T09:00:00',
  ])('rejects invalid timestamp %s', (openAt) => {
    expect(() =>
      validatePlanModules(
        modules({
          clientKey: 'a',
          kind: 'ASSIGNMENT',
          title: 'Assignment',
          summary: '',
          status: 'DRAFT',
          maxScore: 10,
          openAt,
          dueAt: '2028-04-01T00:00:00Z',
        }),
        input(),
        true,
      ),
    ).toThrow();
  });
  it('rejects equal/reversed deadlines, unsafe scores and publishing an empty quiz', () => {
    const quiz = {
      clientKey: 'q',
      kind: 'QUIZ',
      title: 'Quiz',
      summary: '',
      status: 'DRAFT',
      scoringEnabled: true,
      openAt: '2028-02-26T09:00:00+07:00',
      dueAt: '2028-02-26T10:00:00+07:00',
    };
    expect(
      validatePlanModules(modules(quiz), input(), true)[0].items[0].status,
    ).toBe('DRAFT');
    expect(() =>
      validatePlanModules(
        modules({ ...quiz, status: 'PUBLISHED' }),
        input(),
        true,
      ),
    ).toThrow();
    expect(() =>
      validatePlanModules(
        modules({ ...quiz, dueAt: quiz.openAt }),
        input(),
        true,
      ),
    ).toThrow();
    const { scoringEnabled: _scoringEnabled, ...base } = quiz;
    for (const maxScore of [0, 1001, 1.001, NaN])
      expect(() =>
        validatePlanModules(
          modules({ ...base, kind: 'ASSIGNMENT', maxScore }),
          input(),
          true,
        ),
      ).toThrow();
  });
  it('CS-73: mục NHÁP được áp dụng khi chưa đủ nội dung / URL / tệp', () => {
    for (const lessonType of ['PAGE', 'URL', 'FILE', 'FOLDER'])
      expect(
        validatePlanModules(
          modules({ ...lesson(), status: 'DRAFT', lessonType, content: '', externalUrl: '' }),
          input(),
          true,
        )[0].items[0].lessonType,
      ).toBe(lessonType);
  });

  it('reuses lesson validation for PAGE/LABEL/URL and requires file selections', () => {
    for (const lessonType of ['PAGE', 'LABEL'])
      expect(() =>
        validatePlanModules(
          modules({ ...lesson(), status: 'PUBLISHED', lessonType, content: '<p></p>' }),
          input(),
          true,
        ),
      ).toThrow();
    expect(() =>
      validatePlanModules(
        modules({
          ...lesson(),
          lessonType: 'URL',
          externalUrl: 'javascript:alert(1)',
        }),
        input(),
        true,
      ),
    ).toThrow();
    expect(
      validatePlanModules(
        modules({ ...lesson(), lessonType: 'URL', externalUrl: 'example.com' }),
        input(),
        true,
      )[0].items[0].lessonType,
    ).toBe('URL');
    for (const lessonType of ['FILE', 'FOLDER']) {
      expect(() =>
        validatePlanModules(
          modules({ ...lesson(), status: 'PUBLISHED', lessonType }),
          input(),
          true,
        ),
      ).toThrow();
      expect(
        validatePlanModules(
          modules({ ...lesson(), lessonType, fileTokens: ['signed-token'] }),
          input(),
          true,
        )[0].items[0].fileTokens,
      ).toEqual(['signed-token']);
    }
    expect(() =>
      validatePlanModules(
        modules({ ...lesson(), lessonType: 'FILE', fileTokens: ['a', 'b'] }),
        input(),
        true,
      ),
    ).toThrow();
  });
  it('rejects duplicate keys, wrong counts, old fields and total/per-module limits', () => {
    expect(() => validatePlanModules([], input(), true)).toThrow();
    expect(() =>
      validatePlanModules(
        [{ title: 'Module', items: [lesson(), lesson()] }],
        input(),
        true,
      ),
    ).toThrow();
    expect(() =>
      validatePlanModules(
        modules({ ...lesson(), sessionNumber: 1 }),
        input(),
        true,
      ),
    ).toThrow();
    expect(() =>
      validatePlanModules(
        [
          {
            title: 'Module',
            items: Array.from({ length: 21 }, (_, i) => ({
              ...lesson(),
              clientKey: String(i),
            })),
          },
        ],
        input(),
        true,
      ),
    ).toThrow();
    expect(() =>
      validatePlanModules(
        Array.from({ length: 11 }, (_, m) => ({
          title: 'Module',
          items: Array.from({ length: 20 }, (_, i) => ({
            ...lesson(),
            clientKey: `${m}-${i}`,
          })),
        })),
        { ...input(), moduleCount: 11 },
        true,
      ),
    ).toThrow();
  });
});
