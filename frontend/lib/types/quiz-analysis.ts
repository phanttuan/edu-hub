import type { QuestionTypeKey } from './quiz';

/** Dấu hiệu bất thường của một câu hỏi — do công thức đánh dấu, không phải AI (CH-160) */
export type ItemFlag = 'TOO_HARD' | 'TOO_EASY' | 'NEGATIVE_DISCRIMINATION' | 'LOW_DISCRIMINATION' | 'STRONG_DISTRACTOR';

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
  choices: ItemChoiceStat[];
  topDistractorId: string | null;
  flags: ItemFlag[];
  /** Có dấu hiệu đáng xem lại (mọi nhãn trừ "quá dễ") */
  needsReview: boolean;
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
  sufficient: boolean;
  flagged: number;
  /** Số câu tối đa AI diễn giải trong một lần */
  adviceLimit: number;
  questions: ItemStat[];
  advice: ItemAdvice | null;
}
