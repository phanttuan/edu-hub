import type { QuestionTypeKey } from './quiz';

/** Dấu hiệu bất thường của một câu hỏi — do công thức đánh dấu, không phải AI (CH-160) */
export type ItemFlag = 'TOO_HARD' | 'TOO_EASY' | 'NEGATIVE_DISCRIMINATION' | 'LOW_DISCRIMINATION' | 'STRONG_DISTRACTOR';

/** NC-B18: mức tương quan điểm–câu (point-biserial đã hiệu chỉnh) — ngưỡng 0,2 / 0,3 */
export type PointBiserialLevel = 'NEGATIVE' | 'POOR' | 'FAIR' | 'GOOD';

/** NC-B18: mức độ tin cậy của đề */
export type ReliabilityLevel = 'GOOD' | 'ACCEPTABLE' | 'LOW' | 'VERY_LOW';

export interface ItemChoiceStat {
  id: string;
  content: string;
  isCorrect: boolean;
  /** Số học viên chọn phương án này trong lượt làm đầu tiên */
  count: number;
  /** Tỉ lệ chọn (0–1) */
  share: number;
}

export interface ItemStat {
  quizQuestionId: string;
  orderIndex: number;
  content: string;
  questionType: QuestionTypeKey;
  answered: number;
  correct: number;
  /** Tỉ lệ làm đúng (0–1) */
  difficulty: number | null;
  /** Độ phân biệt (−1…1); null khi chưa đủ học viên để tính */
  discrimination: number | null;
  /** NC-B18: tương quan điểm câu với tổng điểm các câu còn lại (−1…1); null khi chưa tính được */
  pointBiserial?: number | null;
  pointBiserialLevel?: PointBiserialLevel | null;
  /** Diễn giải tiếng Việt của máy chủ */
  pointBiserialNote?: string | null;
  choices: ItemChoiceStat[];
  topDistractorId: string | null;
  flags: ItemFlag[];
  /** Có dấu hiệu đáng xem lại (mọi nhãn trừ "quá dễ") */
  needsReview: boolean;
}

/** NC-B18: độ tin cậy toàn đề — KR-20 (câu đúng/sai) hoặc Cronbach's alpha (có điểm từng phần) */
export interface QuizReliability {
  method: 'KR20' | 'CRONBACH_ALPHA';
  /** null khi dưới 2 lượt, dưới 2 câu có điểm hoặc mọi lượt cùng tổng điểm */
  value: number | null;
  itemCount: number;
  level: ReliabilityLevel | null;
  note: string | null;
}

/** NC-B18: một cột của biểu đồ phân bố điểm — khoảng [from, to), cột cuối gồm cả điểm tối đa */
export interface ScoreBin {
  fromPercent: number;
  toPercent: number;
  from: number;
  to: number;
  count: number;
}

export interface ItemAdvice {
  items: Array<{ questionId: string; advice: string }>;
  createdAt: string;
  /** Đã có thêm lượt làm / đề đổi câu sau lần xin lời khuyên này */
  stale: boolean;
}

export interface QuizAnalysisDto {
  quiz: { id: string; title: string };
  /** Số học viên đã nộp bài (mỗi người tính lượt đầu tiên) */
  attempts: number;
  minAttempts: number;
  minAttemptsForDiscrimination: number;
  questionCount: number;
  /** Thống kê tổng điểm đề theo lượt đầu tiên của mỗi học viên (CS-19) */
  scoreSummary?: {
    count: number;
    mean: number | null;
    median: number | null;
    stdev: number | null;
    min: number | null;
    max: number | null;
    maxScore: number;
  };
  /** NC-B18: phân bố tổng điểm theo khoảng % điểm tối đa */
  scoreDistribution?: ScoreBin[];
  /** NC-B18: null khi chưa đủ số lượt tối thiểu */
  reliability?: QuizReliability | null;
  sufficient: boolean;
  flagged: number;
  /** Số câu tối đa AI diễn giải trong một lần */
  adviceLimit: number;
  questions: ItemStat[];
  advice: ItemAdvice | null;
}
