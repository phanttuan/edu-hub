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
}

/** Câu trả lời của một học viên cho một câu trong lượt làm đầu tiên */
export interface ItemResponse {
  quizQuestionId: string;
  isCorrect: boolean;
  selectedChoiceIds: string[];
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

    return {
      quizQuestionId: question.quizQuestionId,
      orderIndex: question.orderIndex,
      content: question.content,
      questionType: question.questionType,
      answered,
      correct,
      difficulty,
      discrimination,
      choices,
      topDistractorId: topDistractor?.id ?? null,
      flags,
      needsReview: flags.some((flag) => flag !== 'TOO_EASY'),
    };
  });
}
