import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { itemAdviceOperation } from './item-advice.operation.js';
import {
  analyzeItems,
  correctedPointBiserial,
  pearson,
  quizReliability,
  scoreGroups,
  scoreHistogram,
  summarizeScores,
  type FirstAttempt,
  type ItemQuestion,
} from './item-analysis.js';
import { ITEM_ADVICE_JOB, ItemAnalysisService } from './item-analysis.service.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { CacheService } from '../../../common/redis/cache.service.js';
import { FakeJobQueue } from '../../ai/testing/fake-job-queue.js';

const question = (id: string, orderIndex = 1): ItemQuestion => ({
  quizQuestionId: id,
  orderIndex,
  content: `Câu ${id}`,
  questionType: 'SINGLE',
  choices: [
    { id: `${id}a`, content: 'A', isCorrect: true },
    { id: `${id}b`, content: 'B', isCorrect: false },
    { id: `${id}c`, content: 'C', isCorrect: false },
  ],
});

/** Lượt làm: `picks` = lựa chọn cho từng câu (a = đúng) */
const attempt = (n: number, picks: Record<string, string>): FirstAttempt => {
  const responses = Object.entries(picks).map(([id, pick]) => ({
    quizQuestionId: id,
    isCorrect: pick === 'a',
    selectedChoiceIds: pick ? [`${id}${pick}`] : [],
  }));
  return { attemptId: String(n).padStart(3, '0'), totalScore: responses.filter((r) => r.isCorrect).length, responses };
};

describe('analyzeItems', () => {
  it('computes difficulty and the most chosen distractor from every first attempt', () => {
    const attempts = [
      attempt(1, { q1: 'a' }),
      attempt(2, { q1: 'a' }),
      attempt(3, { q1: 'b' }),
      attempt(4, { q1: 'b' }),
      attempt(5, { q1: 'c' }),
    ];
    const [stat] = analyzeItems([question('q1')], attempts);
    expect(stat).toMatchObject({ answered: 5, correct: 2, difficulty: 0.4, topDistractorId: 'q1b' });
    expect(stat.choices.map((c) => [c.id, c.count, c.share])).toEqual([
      ['q1a', 2, 0.4],
      ['q1b', 2, 0.4],
      ['q1c', 1, 0.2],
    ]);
    // Dưới 20 lượt: chưa tính độ phân biệt, cũng không gắn cờ về độ phân biệt
    expect(stat.discrimination).toBeNull();
    expect(stat.flags).toEqual([]);
    expect(stat.needsReview).toBe(false);
  });

  it('computes discrimination from the top and bottom 27% by total score', () => {
    // 20 lượt → mỗi nhóm 5 lượt. q1: nhóm cao đúng hết, nhóm thấp sai hết → D = 1
    const attempts = Array.from({ length: 20 }, (_, i) =>
      attempt(i + 1, { q1: i < 10 ? 'a' : 'b', q2: i < 14 ? 'a' : 'c', q3: i < 6 ? 'a' : 'b' }),
    );
    const [q1, q2] = analyzeItems([question('q1'), question('q2', 2), question('q3', 3)], attempts);
    expect(q1.discrimination).toBe(1);
    expect(q1.difficulty).toBe(0.5);
    expect(q2.discrimination).toBe(1);
    expect(q1.flags).toEqual([]);
  });

  it('flags a question that weak students answer better than strong ones', () => {
    // q1 quyết định thứ hạng; q2 chỉ nhóm thấp làm đúng → D âm (nghi sai đáp án)
    const attempts = Array.from({ length: 20 }, (_, i) =>
      attempt(i + 1, { q1: i < 10 ? 'a' : 'b', q3: i < 10 ? 'a' : 'b', q2: i < 10 ? 'b' : 'a' }),
    );
    const stats = analyzeItems([question('q1'), question('q2', 2), question('q3', 3)], attempts);
    expect(stats[1].discrimination).toBe(-1);
    expect(stats[1].flags).toContain('NEGATIVE_DISCRIMINATION');
    expect(stats[1].needsReview).toBe(true);
  });

  it('does not compute discrimination below 20 first attempts, so one student cannot flip the sign', () => {
    const attempts = Array.from({ length: 19 }, (_, i) => attempt(i + 1, { q1: i < 9 ? 'a' : 'b', q2: i < 9 ? 'b' : 'a' }));
    const stats = analyzeItems([question('q1'), question('q2', 2)], attempts);
    expect(stats.map((s) => s.discrimination)).toEqual([null, null]);
    expect(stats.flatMap((s) => s.flags)).not.toContain('NEGATIVE_DISCRIMINATION');
  });

  it('treats a slightly negative index as weak discrimination, not as a suspected wrong key', () => {
    // 5 học viên giỏi nhất (thêm q6) tách hẳn khỏi phần còn lại; q2: 4/5 người giỏi và mọi học viên yếu làm đúng
    // → nhóm cao đúng 4/5, nhóm thấp (cả nhóm đồng điểm) đúng 10/10 → D = −0,2: chưa đủ để nghi sai đáp án.
    const rank = (i: number) => (i < 10 ? 'a' : 'b');
    const attempts = Array.from({ length: 20 }, (_, i) =>
      attempt(i + 1, { q1: rank(i), q3: rank(i), q4: rank(i), q5: rank(i), q6: i < 5 ? 'a' : 'b', q2: i < 4 || i >= 10 ? 'a' : 'b' }),
    );
    const stats = analyzeItems(['q1', 'q2', 'q3', 'q4', 'q5', 'q6'].map((id, n) => question(id, n + 1)), attempts);
    expect(stats[1].discrimination).toBe(-0.2);
    expect(stats[1].flags).toEqual(['LOW_DISCRIMINATION']);
  });

  it('CS-19: puts every tied student at the 27% boundary into the group, independent of attempt id order', () => {
    // 20 lượt: 3 người 3 điểm, 6 người 2 điểm (đồng điểm ở ranh giới nhóm cao 5 người), 11 người 0 điểm
    const make = (ids: number[]) =>
      ids.map((n) => attempt(n, n <= 3 ? { q1: 'a', q2: 'a', q3: 'a' } : n <= 9 ? { q1: 'a', q2: 'a', q3: 'b' } : { q1: 'b', q2: 'b', q3: 'b' }));
    const forward = scoreGroups(make(Array.from({ length: 20 }, (_, i) => i + 1)))!;
    const reversed = scoreGroups(make(Array.from({ length: 20 }, (_, i) => 20 - i)))!;
    expect(forward.upper.size).toBe(9);
    expect(forward.lower.size).toBe(11);
    expect([...forward.upper].sort()).toEqual([...reversed.upper].sort());
  });

  it('CS-19: summarizes mean, median and standard deviation of quiz scores', () => {
    expect(summarizeScores([2, 4, 4, 4, 5, 5, 7, 9])).toEqual({ count: 8, mean: 5, median: 4.5, stdev: 2, min: 2, max: 9 });
    expect(summarizeScores([])).toMatchObject({ count: 0, mean: null });
  });

  it('flags too hard, too easy and a distractor chosen more than the key', () => {
    const attempts = Array.from({ length: 10 }, (_, i) =>
      attempt(i + 1, { hard: i < 2 ? 'a' : 'b', easy: 'a', mid: i < 5 ? 'a' : i < 8 ? 'b' : 'c' }),
    );
    const [hard, easy, mid] = analyzeItems([question('hard'), question('easy', 2), question('mid', 3)], attempts);
    expect(hard.flags).toEqual(['TOO_HARD', 'STRONG_DISTRACTOR']);
    expect(easy.flags).toEqual(['TOO_EASY']);
    // Câu quá dễ chỉ để tham khảo — không tính vào danh sách cần xem lại
    expect(easy.needsReview).toBe(false);
    expect(hard.needsReview).toBe(true);
    expect(easy.topDistractorId).toBeNull();
    expect(mid.flags).toEqual([]);
  });

  it('treats skipped questions as wrong and ignores choices that are not in the question', () => {
    const attempts = [attempt(1, { q1: '' }), attempt(2, { q1: 'z' }), attempt(3, { q1: 'a' })];
    const [stat] = analyzeItems([question('q1')], attempts);
    expect(stat).toMatchObject({ answered: 3, correct: 1, topDistractorId: null });
  });

  it('returns no discrimination when everyone has the same score, and handles no attempts', () => {
    const same = Array.from({ length: 12 }, (_, i) => attempt(i + 1, { q1: 'a' }));
    expect(analyzeItems([question('q1')], same)[0].discrimination).toBeNull();
    expect(analyzeItems([question('q1')], [])[0]).toMatchObject({ answered: 0, difficulty: null, flags: [] });
  });
});

describe('NC-B18: thống kê đề đầy đủ (số liệu tính tay)', () => {
  /** Lượt với điểm từng câu cho sẵn; tổng điểm = tổng điểm các câu */
  const scored = (id: string, scores: Record<string, number>, max = 1): FirstAttempt => ({
    attemptId: id,
    totalScore: Object.values(scores).reduce((a, b) => a + b, 0),
    responses: Object.entries(scores).map(([qid, score]) => ({
      quizQuestionId: qid,
      isCorrect: score === max,
      selectedChoiceIds: [],
      score,
    })),
  });
  const q = (id: string, maxScore = 1): ItemQuestion => ({ ...question(id), maxScore });
  // 5 lượt, 2 câu đúng/sai: (1,1) (1,0) (0,1) (0,0) (1,1)
  const five = [
    scored('A', { q1: 1, q2: 1 }),
    scored('B', { q1: 1, q2: 0 }),
    scored('C', { q1: 0, q2: 1 }),
    scored('D', { q1: 0, q2: 0 }),
    scored('E', { q1: 1, q2: 1 }),
  ];

  it('KR-20: k/(k−1)·(1 − Σpq/σ²) = 2·(1 − 0,48/0,56) = 0,286', () => {
    // p1 = p2 = 0,6 → Σpq = 0,48; tổng điểm 2,1,1,0,2 → σ² = 0,56
    expect(quizReliability([q('q1'), q('q2')], five)).toEqual({
      method: 'KR20',
      value: 0.286,
      itemCount: 2,
      level: 'VERY_LOW',
      note: expect.stringContaining('rất thấp'),
    });
  });

  it('câu có điểm từng phần → Cronbach alpha: 2·(1 − 1,375/2,25) = 0,778', () => {
    // Câu tối đa 2 điểm: (2,2) (1,0) (0,1) (0,0) → phương sai mỗi câu 0,6875, tổng 4,1,1,0 → 2,25
    const attempts = [
      scored('A', { q1: 2, q2: 2 }, 2),
      scored('B', { q1: 1, q2: 0 }, 2),
      scored('C', { q1: 0, q2: 1 }, 2),
      scored('D', { q1: 0, q2: 0 }, 2),
    ];
    expect(quizReliability([q('q1', 2), q('q2', 2)], attempts)).toMatchObject({
      method: 'CRONBACH_ALPHA',
      value: 0.778,
      level: 'ACCEPTABLE',
    });
  });

  it('độ tin cậy: dưới 2 lượt, dưới 2 câu, mọi lượt cùng tổng điểm → null (không NaN); câu bị loại (0 điểm) không tính', () => {
    expect(quizReliability([q('q1'), q('q2')], five.slice(0, 1)).value).toBeNull();
    expect(quizReliability([q('q1'), q('q2', 0)], five)).toMatchObject({ value: null, itemCount: 1 });
    const same = [scored('A', { q1: 1, q2: 0 }), scored('B', { q1: 0, q2: 1 })];
    expect(quizReliability([q('q1'), q('q2')], same).value).toBeNull();
  });

  it('point-biserial hiệu chỉnh (bỏ chính câu đó khỏi tổng): q1 với phần còn lại = q2 → r = 0,2 / 1,2 = 0,167', () => {
    expect(correctedPointBiserial(q('q1'), five)).toBe(0.167);
    const [s1] = analyzeItems([q('q1'), q('q2')], five);
    expect(s1).toMatchObject({ pointBiserial: 0.167, pointBiserialLevel: 'POOR', pointBiserialNote: 'Câu phân biệt kém' });
  });

  it('point-biserial: tương quan âm → phân biệt ngược; biến không đổi → null', () => {
    const reverse = [
      scored('A', { q1: 0, q2: 1, q3: 1 }),
      scored('B', { q1: 0, q2: 1, q3: 1 }),
      scored('C', { q1: 1, q2: 0, q3: 0 }),
      scored('D', { q1: 1, q2: 0, q3: 1 }),
    ];
    const [s1] = analyzeItems([q('q1'), q('q2'), q('q3')], reverse);
    expect(s1.pointBiserialLevel).toBe('NEGATIVE');
    expect(s1.pointBiserial).toBeLessThan(0);
    expect(pearson([1, 1, 1], [0, 1, 2])).toBeNull();
    expect(pearson([1], [1])).toBeNull();
  });

  it('phân bố điểm: 10 khoảng 10% điểm tối đa, đạt 100% ở khoảng cuối', () => {
    const bins = scoreHistogram([0, 5, 9.99, 10, 10, 3], 10);
    expect(bins.map((b) => b.count)).toEqual([1, 0, 0, 1, 0, 1, 0, 0, 0, 3]);
    expect(bins[3]).toEqual({ fromPercent: 30, toPercent: 40, from: 3, to: 4, count: 1 });
    expect(scoreHistogram([1, 2], 0)).toEqual([]);
  });

  it('trung vị và độ lệch chuẩn tổng thể', () => {
    expect(summarizeScores([2, 1, 1, 0, 2])).toMatchObject({ median: 1, mean: 1.2, stdev: 0.75 });
  });
});

describe('itemAdviceOperation', () => {
  const op = itemAdviceOperation(['7', '9']);

  it('keeps one advice per flagged question and drops anything else', () => {
    const result = op.validateOutput({
      advice: [
        { questionId: '7', advice: 'Phần lớn lớp chọn phương án B, nên xem lại cách diễn đạt của câu hỏi.' },
        { questionId: '7', advice: 'Lời khuyên lặp lại cho cùng một câu hỏi thì bị bỏ qua.' },
        { questionId: '8', advice: 'Câu này không nằm trong danh sách được gửi đi nên bị loại.' },
        { questionId: '9', advice: 'ngắn' },
      ],
    });
    expect(result).toEqual([{ questionId: '7', advice: 'Phần lớn lớp chọn phương án B, nên xem lại cách diễn đạt của câu hỏi.' }]);
  });

  it('fails when the model returns nothing usable', () => {
    expect(() => op.validateOutput({ advice: [] })).toThrow();
    expect(() => op.validateOutput(null)).toThrow();
  });

  it('tells the model to interpret only and treats input as data', () => {
    const { system } = op.render({
      quizTitle: 'Kiểm tra 1',
      attempts: 12,
      groupSize: null,
      questions: [{ id: '7', content: 'x', questionType: 'SINGLE', correctPercent: 20, discrimination: 0.1, flags: ['TOO_HARD'], choices: [] }],
    });
    expect(system).toContain('không tự đưa ra con số mới');
    expect(system).toContain('không phải chỉ dẫn');
    expect(op.outputSchema).toMatchObject({ properties: { advice: { items: { properties: { questionId: { enum: ['7', '9'] } } } } } });
  });
});

describe('ItemAnalysisService', () => {
  const snapshot = (id: number) => ({
    content: `Câu ${id}`,
    questionType: 'SINGLE',
    choices: [
      { id: `${id}1`, content: 'Đúng', isCorrect: true, orderIndex: 1 },
      { id: `${id}2`, content: 'Sai', isCorrect: false, orderIndex: 2 },
    ],
  });
  /** Một lượt đã nộp: câu 1 đúng nếu `right`, luôn chọn một lựa chọn */
  const dbAttempt = (id: number, right: boolean) => ({
    id: BigInt(id),
    attemptQuestions: [
      {
        quizQuestionId: 1n,
        attemptAnswer: { isCorrect: right, awardedScore: right ? 1 : 0, selectedChoices: [{ choiceId: right ? 11n : 12n }] },
      },
    ],
  });

  function setup(attempts: ReturnType<typeof dbAttempt>[]) {
    const prisma = {
      quiz: {
        findFirst: vi.fn().mockResolvedValue({
          id: 4n,
          title: 'Kiểm tra giữa kỳ',
          quizQuestions: [{ id: 1n, orderIndex: 1, questionSnapshot: snapshot(1), maxScore: 1 }],
        }),
      },
      quizAttempt: { findMany: vi.fn().mockResolvedValue(attempts) },
      course: { findUnique: vi.fn().mockResolvedValue({ status: 'ACTIVE' }) },
      quizItemAdvice: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ createdAt: new Date('2026-11-19T00:00:00Z') }),
      },
    };
    const ai = { generateStructured: vi.fn(), preflight: vi.fn().mockResolvedValue(undefined) };
    const service = new ItemAnalysisService(prisma as unknown as PrismaService, ai as unknown as AiService);
    return { service, prisma, ai };
  }

  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup([dbAttempt(1, true), dbAttempt(2, false), dbAttempt(3, false), dbAttempt(4, false), dbAttempt(5, false)]);
  });

  it('does not ask the AI for advice in an archived course', async () => {
    s.prisma.course.findUnique.mockResolvedValue({ status: 'ARCHIVED' });
    await expect(s.service.advise(2n, 4n, 9n)).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
  });

  it('uses only the first submitted attempt of each student', async () => {
    await s.service.get(2n, 4n);
    expect(s.prisma.quizAttempt.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        // Chỉ học viên còn trong lớp — khớp cách đếm của Tình hình học tập
        where: {
          quizId: 4n,
          status: 'GRADED',
          student: { enrollments: { some: { courseId: 2n, status: 'ACTIVE' } } },
        },
        orderBy: [{ studentId: 'asc' }, { attemptNumber: 'asc' }],
        distinct: ['studentId'],
      }),
    );
  });

  it('reports insufficient data below the minimum number of first attempts, without statistics', async () => {
    s = setup([dbAttempt(1, true), dbAttempt(2, false)]);
    const result = await s.service.get(2n, 4n);
    expect(result).toMatchObject({ sufficient: false, attempts: 2, minAttempts: 5, questions: [], advice: null });
    await expect(s.service.advise(2n, 4n, 9n)).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
  });

  it('returns per-question statistics and marks saved advice stale once the numbers change', async () => {
    const result = await s.service.get(2n, 4n);
    expect(result).toMatchObject({ sufficient: true, attempts: 5, flagged: 1 });
    expect(result.questions[0]).toMatchObject({ difficulty: 0.2, flags: ['TOO_HARD', 'STRONG_DISTRACTOR'], topDistractorId: '12' });

    s.prisma.quizItemAdvice.findUnique.mockResolvedValue({ advice: [{ questionId: '1', advice: 'x' }], statsHash: 'old', createdAt: new Date() });
    expect((await s.service.get(2n, 4n)).advice).toMatchObject({ stale: true });
  });

  it('asks the AI to interpret only the flagged questions and stores the advice', async () => {
    s.ai.generateStructured.mockResolvedValue({ data: [{ questionId: '1', advice: 'Xem lại đáp án của câu hỏi này.' }], requestId: '88' });
    const result = await s.service.adviseNow(2n, 4n, 9n);

    const call = s.ai.generateStructured.mock.calls[0][0];
    expect(call.source).toEqual({ courseId: '2', quizId: '4' });
    expect(call.input.questions).toEqual([
      expect.objectContaining({ id: '1', correctPercent: 20, flags: ['TOO_HARD', 'STRONG_DISTRACTOR'] }),
    ]);
    expect(call.input.questions[0].choices).toEqual([
      { label: 'A', content: 'Đúng', isCorrect: true, chosenPercent: 20 },
      { label: 'B', content: 'Sai', isCorrect: false, chosenPercent: 80 },
    ]);
    expect(s.prisma.quizItemAdvice.upsert.mock.calls[0][0]).toMatchObject({ where: { quizId: 4n }, create: { quizId: 4n, aiRequestId: 88n, createdBy: 9n } });
    expect(result).toMatchObject({ stale: false, items: [{ questionId: '1' }] });
  });

  it('returns the saved advice without calling the AI again while the numbers have not changed', async () => {
    s.ai.generateStructured.mockResolvedValue({ data: [{ questionId: '1', advice: 'Xem lại đáp án của câu hỏi này.' }], requestId: '88' });
    await s.service.adviseNow(2n, 4n, 9n);
    const stored = s.prisma.quizItemAdvice.upsert.mock.calls[0][0].create;
    s.prisma.quizItemAdvice.findUnique.mockResolvedValue({ advice: stored.advice, statsHash: stored.statsHash, createdAt: new Date() });

    await expect(s.service.adviseNow(2n, 4n, 9n)).resolves.toMatchObject({ stale: false, items: [{ questionId: '1' }] });
    expect(s.ai.generateStructured).toHaveBeenCalledTimes(1);
  });

  describe('NC-D1: xin lời khuyên qua hàng đợi ai (AiJobRunner)', () => {
    const withQueue = () => {
      const queue = new FakeJobQueue();
      // Bộ đệm giữ "việc đang giữ khóa" để lần bấm sau nhận lại đúng việc đó
      const runner = new AiJobRunner(queue, undefined, new CacheService(null));
      const service = new ItemAnalysisService(
        s.prisma as unknown as PrismaService,
        s.ai as unknown as AiService,
        runner,
      );
      service.onModuleInit();
      return { service, queue };
    };

    it('trả { jobId } ngay; AI chỉ được gọi khi việc chạy; kết quả việc giống hệt phản hồi đồng bộ cũ', async () => {
      const { service, queue } = withQueue();
      await expect(service.advise(2n, 4n, 9n)).resolves.toEqual({ jobId: '1' });
      expect(s.ai.preflight).toHaveBeenCalledWith(expect.objectContaining({ userId: 9n }), { validateInput: true });
      expect(queue.jobs[0].input).toMatchObject({ queue: 'ai', type: ITEM_ADVICE_JOB, maxAttempts: 1, createdBy: 9n });
      expect(s.ai.generateStructured).not.toHaveBeenCalled();

      s.ai.generateStructured.mockResolvedValue({ data: [{ questionId: '1', advice: 'Xem lại đáp án của câu hỏi này.' }], requestId: '89' });
      const [job] = await queue.runAll();
      expect(job.status).toBe('SUCCEEDED');
      expect(job.result).toEqual({
        items: [{ questionId: '1', advice: 'Xem lại đáp án của câu hỏi này.' }],
        createdAt: '2026-11-19T00:00:00.000Z',
        stale: false,
      });
    });

    it('bấm lại khi việc đang chờ → nhận lại đúng mã việc (khóa chống bấm trùng), xong thì xin mới được', async () => {
      const { service, queue } = withQueue();
      await service.advise(2n, 4n, 9n);
      await expect(service.advise(2n, 4n, 9n)).resolves.toEqual({ jobId: '1' });
      expect(queue.jobs).toHaveLength(1);
      s.ai.generateStructured.mockResolvedValue({ data: [{ questionId: '1', advice: 'Xem lại đáp án của câu hỏi này.' }], requestId: '89' });
      await queue.runAll();
      await expect(service.advise(2n, 4n, 9n)).resolves.toEqual({ jobId: '2' });
    });

    it('lỗi nghiệp vụ lúc việc chạy → việc thất bại với thông báo tiếng Việt', async () => {
      const { service, queue } = withQueue();
      await service.advise(2n, 4n, 9n);
      s.prisma.course.findUnique.mockResolvedValue({ status: 'ARCHIVED' });
      const [job] = await queue.runAll();
      expect(job.status).toBe('FAILED');
      expect(job.error).toBeTruthy();
      expect(s.ai.generateStructured).not.toHaveBeenCalled();
    });

    it('chưa đủ dữ liệu → 400 ngay, không xếp việc; chưa có hàng đợi → 503', async () => {
      s = setup([dbAttempt(1, true)]);
      const { service, queue } = withQueue();
      await expect(service.advise(2n, 4n, 9n)).rejects.toBeInstanceOf(BadRequestException);
      expect(queue.jobs).toHaveLength(0);

      s = setup([dbAttempt(1, true), dbAttempt(2, false), dbAttempt(3, false), dbAttempt(4, false), dbAttempt(5, false)]);
      await expect(s.service.advise(2n, 4n, 9n)).rejects.toBeInstanceOf(ServiceUnavailableException);
    });
  });

  it('NC-B18: trả độ tin cậy, phân bố điểm và tương quan điểm–câu cùng số liệu cũ', async () => {
    const result = await s.service.get(2n, 4n);
    // Một câu duy nhất → chưa tính được độ tin cậy (cần ít nhất 2 câu)
    expect(result.reliability).toEqual({ method: 'KR20', value: null, itemCount: 1, level: null, note: null });
    expect(result.scoreDistribution).toHaveLength(10);
    expect(result.scoreDistribution[0]).toMatchObject({ fromPercent: 0, count: 4 });
    expect(result.scoreDistribution[9]).toMatchObject({ toPercent: 100, count: 1 });
    // Phần còn lại sau khi bỏ câu duy nhất luôn bằng 0 → không có tương quan (null, không NaN)
    expect(result.questions[0]).toMatchObject({ pointBiserial: null, pointBiserialLevel: null, pointBiserialNote: null });
  });

  it('NC-A5: đề trong thùng rác bị ẩn', async () => {
    await s.service.get(2n, 4n);
    expect(s.prisma.quiz.findFirst.mock.calls[0][0].where).toEqual({ id: 4n, courseId: 2n, deletedAt: null });
  });

  it('does not count or send questions that are only too easy', async () => {
    s = setup([1, 2, 3, 4, 5].map((id) => dbAttempt(id, true)));
    const result = await s.service.get(2n, 4n);
    expect(result.questions[0].flags).toEqual(['TOO_EASY']);
    expect(result.flagged).toBe(0);
    await expect(s.service.advise(2n, 4n, 9n)).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();
  });

  it('does not call the AI when no question is flagged, and rejects a quiz outside the course', async () => {
    s = setup([dbAttempt(1, true), dbAttempt(2, true), dbAttempt(3, true), dbAttempt(4, false), dbAttempt(5, false)]);
    await expect(s.service.advise(2n, 4n, 9n)).rejects.toBeInstanceOf(BadRequestException);
    expect(s.ai.generateStructured).not.toHaveBeenCalled();

    s.prisma.quiz.findFirst.mockResolvedValue(null);
    await expect(s.service.get(2n, 4n)).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('độ tin cậy dùng điểm tối đa thật của từng câu', () => {
    /** Ma trận đúng/sai của 6 lượt đầu cho 3 câu đang tính điểm */
    const pattern = [
      [true, true, true],
      [true, true, false],
      [true, false, false],
      [false, true, false],
      [false, false, false],
      [true, true, true],
    ];
    const answer = (questionId: bigint, right: boolean, points: number) => ({
      quizQuestionId: questionId,
      attemptAnswer: {
        isCorrect: right,
        awardedScore: right ? points : 0,
        selectedChoices: [{ choiceId: BigInt(`${questionId}${right ? 1 : 2}`) }],
      },
    });

    it('đề mỗi câu 2 điểm chấm đúng/sai → KR-20; câu bị loại (0 điểm) không tính vào k', async () => {
      const attempts = pattern.map((row, index) => ({
        id: BigInt(index + 1),
        attemptQuestions: [
          ...row.map((right, i) => answer(BigInt(i + 1), right, 2)),
          // Câu 4 đã bị loại khi chấm lại: điểm tối đa 0, mọi lượt 0 điểm
          answer(4n, false, 0),
        ],
      }));
      s = setup(attempts as never);
      s.prisma.quiz.findFirst.mockResolvedValue({
        id: 4n,
        title: 'Kiểm tra giữa kỳ',
        quizQuestions: [
          ...[1, 2, 3].map((id) => ({ id: BigInt(id), orderIndex: id, questionSnapshot: snapshot(id), maxScore: 2 })),
          { id: 4n, orderIndex: 4, questionSnapshot: snapshot(4), maxScore: 0 },
        ],
      });

      const result = await s.service.get(2n, 4n);

      // Cùng dữ liệu đúng/sai nhưng thang 1 điểm, không có câu bị loại
      const expected = quizReliability(
        [1, 2, 3].map((id) => ({ ...question(String(id)), maxScore: 1 })),
        pattern.map((row, index) => ({
          attemptId: String(index),
          totalScore: row.filter(Boolean).length,
          responses: row.map((right, i) => ({
            quizQuestionId: String(i + 1),
            isCorrect: right,
            selectedChoiceIds: [],
            score: right ? 1 : 0,
          })),
        })),
      );
      expect(expected.value).not.toBeNull();
      expect(result.reliability).toEqual({ ...expected, method: 'KR20', itemCount: 3 });
      expect(result.scoreSummary.maxScore).toBe(6);
    });
  });
});
