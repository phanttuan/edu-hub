/**
 * Phân tích câu hỏi của một đề kiểm tra theo lý thuyết trắc nghiệm cổ điển (CH-160).
 * Toàn bộ số liệu tính bằng công thức từ lượt làm ĐẦU TIÊN của mỗi học viên — không dùng AI.
 */

/** Dưới ngưỡng này thì báo "chưa đủ dữ liệu" thay vì đưa ra số liệu dễ gây hiểu lầm */
export const MIN_FIRST_ATTEMPTS = 5;
/**
 * Độ phân biệt cần hai nhóm cao/thấp đủ lớn mới có nghĩa: 20 lượt → mỗi nhóm 5 học viên.
 * Ít hơn thì một học viên đã đủ làm đảo dấu chỉ số, dễ báo "nghi sai đáp án" oan.
 */
export const MIN_ATTEMPTS_FOR_DISCRIMINATION = 20;
/** Tỉ lệ nhóm cao / nhóm thấp (quy ước 27% của Kelley) */
const GROUP_RATIO = 0.27;

export const DIFFICULTY_TOO_HARD = 0.3;
export const DIFFICULTY_TOO_EASY = 0.9;
export const DISCRIMINATION_LOW = 0.2;
/** Chỉ coi là "phân biệt ngược" khi thấp hơn hẳn mức này: với nhóm 5 học viên, −0,2 mới là chênh đúng một người */
export const DISCRIMINATION_NEGATIVE = -0.2;

export type ItemFlag =
  /** Dưới 30% học viên làm đúng */
  | 'TOO_HARD'
  /** Trên 90% học viên làm đúng — chỉ để tham khảo, không tính là câu cần xem lại */
  | 'TOO_EASY'
  /** Học viên điểm thấp làm đúng nhiều hơn học viên điểm cao — thường do sai đáp án hoặc câu gây hiểu nhầm */
  | 'NEGATIVE_DISCRIMINATION'
  /** Câu hỏi không tách được học viên khá và yếu */
  | 'LOW_DISCRIMINATION'
  /** Một phương án sai được chọn nhiều hơn đáp án đúng */
  | 'STRONG_DISTRACTOR';

export interface ItemChoice {
  id: string;
  content: string;
  isCorrect: boolean;
}

export interface ItemQuestion {
  quizQuestionId: string;
  orderIndex: number;
  content: string;
  questionType: 'SINGLE' | 'MULTIPLE';
  choices: ItemChoice[];
  /** Điểm tối đa của câu trong đề (mặc định 1); câu bị loại (0 điểm) không tính vào độ tin cậy */
  maxScore?: number;
}

/** Câu trả lời của một học viên cho một câu trong lượt làm đầu tiên */
export interface ItemResponse {
  quizQuestionId: string;
  isCorrect: boolean;
  selectedChoiceIds: string[];
  /** Điểm đạt được của câu (mặc định: đúng = điểm tối đa, sai = 0) */
  score?: number;
}

export interface FirstAttempt {
  attemptId: string;
  /** Tổng điểm của lượt — dùng để xếp nhóm cao / thấp */
  totalScore: number;
  responses: ItemResponse[];
}

export interface ItemStat {
  quizQuestionId: string;
  orderIndex: number;
  content: string;
  questionType: 'SINGLE' | 'MULTIPLE';
  /** Số lượt đầu tiên có câu này */
  answered: number;
  correct: number;
  /** Độ khó p = tỉ lệ làm đúng (0–1); null khi chưa có ai làm */
  difficulty: number | null;
  /** Độ phân biệt D = p(nhóm cao) − p(nhóm thấp), từ −1 đến 1; null khi chưa đủ dữ liệu */
  discrimination: number | null;
  /**
   * NC-B18: hệ số tương quan điểm–câu (point-biserial) đã hiệu chỉnh: tương quan giữa điểm câu và tổng điểm các câu
   * CÒN LẠI (không tính chính câu đó). null khi dưới 2 lượt hoặc điểm câu / phần còn lại không đổi.
   */
  pointBiserial: number | null;
  pointBiserialLevel: PointBiserialLevel | null;
  /** Diễn giải ngắn cho giáo viên, vd. "Câu phân biệt kém" */
  pointBiserialNote: string | null;
  choices: Array<ItemChoice & { count: number; share: number }>;
  /** Phương án sai được chọn nhiều nhất (null nếu không ai chọn sai) */
  topDistractorId: string | null;
  flags: ItemFlag[];
  /** Có dấu hiệu đáng để giáo viên xem lại (mọi nhãn trừ "quá dễ": đề kiểm tra mức đạt thì câu dễ là bình thường) */
  needsReview: boolean;
}

const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

/**
 * Chia nhóm cao / thấp theo tổng điểm. Trả null khi chưa đủ lượt hoặc mọi lượt cùng điểm
 * (khi đó không có "khá" và "yếu" để so sánh).
 */
export function scoreGroups(attempts: FirstAttempt[]): { upper: Set<string>; lower: Set<string> } | null {
  if (attempts.length < MIN_ATTEMPTS_FOR_DISCRIMINATION) return null;
  const sorted = [...attempts].sort((a, b) => b.totalScore - a.totalScore);
  if (sorted[0].totalScore === sorted[sorted.length - 1].totalScore) return null;
  const size = Math.max(1, Math.round(attempts.length * GROUP_RATIO));
  // CS-19: lấy cả nhóm đồng điểm ở ranh giới 27% thay vì cắt theo mã lượt làm — ai vào nhóm cao / thấp
  // chỉ phụ thuộc điểm, không phụ thuộc thứ tự nộp bài.
  const upperCut = sorted[size - 1].totalScore;
  const lowerCut = sorted[sorted.length - size].totalScore;
  let upper: FirstAttempt[];
  let lower: FirstAttempt[];
  if (upperCut > lowerCut) {
    upper = attempts.filter((a) => a.totalScore >= upperCut);
    lower = attempts.filter((a) => a.totalScore <= lowerCut);
  } else {
    // Nhóm đồng điểm trải qua cả hai ranh giới → bỏ nhóm đó, chỉ so phần cao hơn hẳn với phần thấp hơn hẳn
    upper = attempts.filter((a) => a.totalScore > upperCut);
    lower = attempts.filter((a) => a.totalScore < upperCut);
  }
  if (!upper.length || !lower.length) return null;
  return {
    upper: new Set(upper.map((a) => a.attemptId)),
    lower: new Set(lower.map((a) => a.attemptId)),
  };
}

export interface ScoreSummary {
  /** Số lượt (mỗi học viên một lượt đầu tiên) */
  count: number;
  mean: number | null;
  median: number | null;
  /** Độ lệch chuẩn tổng thể (chia cho n) */
  stdev: number | null;
  min: number | null;
  max: number | null;
}

/** Trung bình, trung vị, độ lệch chuẩn của tổng điểm đề (CS-19) */
export function summarizeScores(scores: number[]): ScoreSummary {
  const n = scores.length;
  if (!n) return { count: 0, mean: null, median: null, stdev: null, min: null, max: null };
  const sorted = [...scores].sort((a, b) => a - b);
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const variance = sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  return {
    count: n,
    mean: round(mean, 2),
    median: round(median, 2),
    stdev: round(Math.sqrt(variance), 2),
    min: sorted[0],
    max: sorted[n - 1],
  };
}

export function analyzeItems(questions: ItemQuestion[], attempts: FirstAttempt[]): ItemStat[] {
  const groups = scoreGroups(attempts);

  return questions.map((question) => {
    const counts = new Map(question.choices.map((choice) => [choice.id, 0]));
    let answered = 0;
    let correct = 0;
    const group = { upper: { total: 0, correct: 0 }, lower: { total: 0, correct: 0 } };

    for (const attempt of attempts) {
      const response = attempt.responses.find((r) => r.quizQuestionId === question.quizQuestionId);
      if (!response) continue;
      answered++;
      if (response.isCorrect) correct++;
      for (const id of new Set(response.selectedChoiceIds)) {
        if (counts.has(id)) counts.set(id, counts.get(id)! + 1);
      }
      for (const side of ['upper', 'lower'] as const) {
        if (groups?.[side].has(attempt.attemptId)) {
          group[side].total++;
          if (response.isCorrect) group[side].correct++;
        }
      }
    }

    const difficulty = answered ? round(correct / answered) : null;
    const discrimination =
      groups && group.upper.total && group.lower.total
        ? round(group.upper.correct / group.upper.total - group.lower.correct / group.lower.total)
        : null;

    const choices = question.choices.map((choice) => {
      const count = counts.get(choice.id) ?? 0;
      return { ...choice, count, share: answered ? round(count / answered) : 0 };
    });
    const distractors = choices.filter((c) => !c.isCorrect && c.count > 0).sort((a, b) => b.count - a.count);
    const topDistractor = distractors[0] ?? null;
    const weakestKey = Math.min(...choices.filter((c) => c.isCorrect).map((c) => c.count));

    const flags: ItemFlag[] = [];
    if (difficulty !== null) {
      if (difficulty < DIFFICULTY_TOO_HARD) flags.push('TOO_HARD');
      else if (difficulty > DIFFICULTY_TOO_EASY) flags.push('TOO_EASY');
    }
    if (discrimination !== null) {
      if (discrimination < DISCRIMINATION_NEGATIVE) flags.push('NEGATIVE_DISCRIMINATION');
      // Câu quá dễ / quá khó thì độ phân biệt thấp là tất yếu — không báo trùng
      else if (discrimination < DISCRIMINATION_LOW && !flags.length) flags.push('LOW_DISCRIMINATION');
    }
    if (topDistractor && Number.isFinite(weakestKey) && topDistractor.count > weakestKey) flags.push('STRONG_DISTRACTOR');

    const pointBiserial = correctedPointBiserial(question, attempts);
    const pointBiserialLevel = levelOfPointBiserial(pointBiserial);
    return {
      quizQuestionId: question.quizQuestionId,
      orderIndex: question.orderIndex,
      content: question.content,
      questionType: question.questionType,
      answered,
      correct,
      difficulty,
      discrimination,
      pointBiserial,
      pointBiserialLevel,
      pointBiserialNote: pointBiserialLevel ? POINT_BISERIAL_NOTES[pointBiserialLevel] : null,
      choices,
      topDistractorId: topDistractor?.id ?? null,
      flags,
      needsReview: flags.some((flag) => flag !== 'TOO_EASY'),
    };
  });
}

// ===========================================================================
// NC-B18: thống kê đề đầy đủ — tương quan điểm–câu, độ tin cậy, phân bố điểm
// ===========================================================================

export type PointBiserialLevel = 'NEGATIVE' | 'POOR' | 'FAIR' | 'GOOD';
/** Ngưỡng thông dụng (Moodle / lý thuyết trắc nghiệm cổ điển): dưới 0,2 là phân biệt kém, từ 0,3 là tốt */
export const POINT_BISERIAL_POOR = 0.2;
export const POINT_BISERIAL_GOOD = 0.3;
const POINT_BISERIAL_NOTES: Record<PointBiserialLevel, string> = {
  NEGATIVE: 'Câu phân biệt ngược — học viên điểm cao lại hay làm sai, nên kiểm tra đáp án',
  POOR: 'Câu phân biệt kém',
  FAIR: 'Câu phân biệt tạm được',
  GOOD: 'Câu phân biệt tốt',
};

export type ReliabilityLevel = 'GOOD' | 'ACCEPTABLE' | 'LOW' | 'VERY_LOW';
const RELIABILITY_NOTES: Record<ReliabilityLevel, string> = {
  GOOD: 'Độ tin cậy tốt',
  ACCEPTABLE: 'Độ tin cậy chấp nhận được',
  LOW: 'Độ tin cậy thấp — nên rà soát các câu phân biệt kém',
  VERY_LOW: 'Độ tin cậy rất thấp — kết quả đề chưa đo ổn định năng lực học viên',
};

export interface ReliabilityResult {
  /**
   * KR20: mọi câu chấm đúng/sai (điểm 0 hoặc điểm tối đa) — tính trên số câu đúng.
   * CRONBACH_ALPHA: có câu được điểm từng phần — tính trên điểm đạt được. Với câu đúng/sai hai công thức trùng nhau.
   */
  method: 'KR20' | 'CRONBACH_ALPHA';
  /** null khi dưới 2 lượt, dưới 2 câu có điểm hoặc mọi lượt cùng tổng điểm */
  value: number | null;
  /** Số câu có điểm đưa vào tính */
  itemCount: number;
  level: ReliabilityLevel | null;
  note: string | null;
}

export interface ScoreBin {
  /** Khoảng theo % điểm tối đa: [fromPercent, toPercent), khoảng cuối gồm cả 100% */
  fromPercent: number;
  toPercent: number;
  /** Khoảng theo điểm */
  from: number;
  to: number;
  count: number;
}

const itemMax = (q: ItemQuestion) => q.maxScore ?? 1;
const responseScore = (q: ItemQuestion, r: ItemResponse) => r.score ?? (r.isCorrect ? itemMax(q) : 0);
/** Sai số dấu phẩy động: coi như bằng 0 */
const EPS = 1e-12;

function populationVariance(values: number[]): number {
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
}

/** Hệ số tương quan Pearson; null khi dưới 2 cặp hoặc một biến không đổi (tránh chia cho 0 → NaN) */
export function pearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  const mx = xs.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const my = ys.slice(0, n).reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx < EPS || syy < EPS) return null;
  const r = sxy / Math.sqrt(sxx * syy);
  return Number.isFinite(r) ? r : null;
}

/** Tương quan điểm câu với tổng điểm trừ chính câu đó (corrected item–total), trên các lượt có câu này */
export function correctedPointBiserial(question: ItemQuestion, attempts: FirstAttempt[]): number | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const attempt of attempts) {
    const response = attempt.responses.find((r) => r.quizQuestionId === question.quizQuestionId);
    if (!response) continue;
    const x = responseScore(question, response);
    xs.push(x);
    ys.push(attempt.totalScore - x);
  }
  const r = pearson(xs, ys);
  return r === null ? null : round(r);
}

function levelOfPointBiserial(r: number | null): PointBiserialLevel | null {
  if (r === null) return null;
  if (r < 0) return 'NEGATIVE';
  if (r < POINT_BISERIAL_POOR) return 'POOR';
  if (r < POINT_BISERIAL_GOOD) return 'FAIR';
  return 'GOOD';
}

/**
 * Độ tin cậy nội tại của toàn đề: KR-20 khi mọi câu chấm đúng/sai, ngược lại Cronbach's alpha.
 * α = k/(k−1) · (1 − Σ phương sai câu / phương sai tổng); KR-20 là trường hợp riêng với phương sai câu = p(1−p).
 * Dùng phương sai tổng thể (chia n) cho cả tử và mẫu. Câu bỏ trống / không có trong lượt tính 0 điểm.
 */
export function quizReliability(questions: ItemQuestion[], attempts: FirstAttempt[]): ReliabilityResult {
  const scored = questions.filter((q) => itemMax(q) > 0);
  const k = scored.length;
  const matrix = attempts.map((attempt) =>
    scored.map((q) => {
      const response = attempt.responses.find((r) => r.quizQuestionId === q.quizQuestionId);
      return response ? responseScore(q, response) : 0;
    }),
  );
  const isZero = (x: number) => Math.abs(x) < EPS;
  const dichotomous = matrix.every((row) => row.every((x, i) => isZero(x) || isZero(x - itemMax(scored[i]))));
  const method: ReliabilityResult['method'] = dichotomous ? 'KR20' : 'CRONBACH_ALPHA';
  const empty: ReliabilityResult = { method, value: null, itemCount: k, level: null, note: null };
  if (k < 2 || attempts.length < 2) return empty;

  // KR-20 tính trên 0/1 (số câu đúng); alpha tính trên điểm đạt được
  const data = dichotomous ? matrix.map((row) => row.map((x) => (isZero(x) ? 0 : 1))) : matrix;
  const totalVariance = populationVariance(data.map((row) => row.reduce((s, v) => s + v, 0)));
  if (totalVariance < EPS) return empty;
  const itemVariance = scored.reduce((sum, _q, i) => sum + populationVariance(data.map((row) => row[i])), 0);
  const value = (k / (k - 1)) * (1 - itemVariance / totalVariance);
  if (!Number.isFinite(value)) return empty;
  const level: ReliabilityLevel = value >= 0.8 ? 'GOOD' : value >= 0.7 ? 'ACCEPTABLE' : value >= 0.5 ? 'LOW' : 'VERY_LOW';
  return { method, value: round(value), itemCount: k, level, note: RELIABILITY_NOTES[level] };
}

/** Phân bố tổng điểm theo 10 khoảng, mỗi khoảng 10% điểm tối đa. Điểm tối đa ≤ 0 → không có khoảng nào */
export function scoreHistogram(scores: number[], maxScore: number): ScoreBin[] {
  if (!(maxScore > 0)) return [];
  const bins: ScoreBin[] = Array.from({ length: 10 }, (_, i) => ({
    fromPercent: i * 10,
    toPercent: (i + 1) * 10,
    from: round((maxScore * i) / 10, 2),
    to: round((maxScore * (i + 1)) / 10, 2),
    count: 0,
  }));
  for (const score of scores) {
    if (!Number.isFinite(score)) continue;
    // Bù sai số dấu phẩy động (vd. 0,3 / 1 · 10 = 2,999…) rồi kẹp vào [0, 9]: đạt 100% nằm ở khoảng cuối
    const index = Math.min(9, Math.max(0, Math.floor((score / maxScore) * 10 + 1e-9)));
    bins[index].count++;
  }
  return bins;
}
