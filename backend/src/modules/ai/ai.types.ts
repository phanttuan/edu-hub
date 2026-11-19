export const AI_FEATURES = ['AI_1', 'AI_3', 'GV_1', 'GV_2'] as const;
export type AiFeature = typeof AI_FEATURES[number];

export interface AiPrompt {
  system: string;
  user: string;
  /**
   * Schema đầu ra dựng cùng lúc với prompt, cho thao tác có schema phụ thuộc dữ liệu đầu vào
   * (vd. danh sách mã được phép trả về). Có thì dùng thay `outputSchema` của thao tác — schema gửi đi và
   * bộ kiểm tra đầu ra luôn cùng nguồn, không phụ thuộc thứ tự gọi.
   */
  outputSchema?: Record<string, unknown>;
}

export interface AiOperation<TInput, TOutput> {
  feature: AiFeature;
  promptVersion: string;
  outputSchema: Record<string, unknown>;
  validateInput(input: TInput): void;
  render(input: TInput): AiPrompt;
  validateOutput(value: unknown): TOutput;
  /**
   * Thời gian tối thiểu dành cho một model trước khi chuyển sang model dự phòng — đặt theo độ dài đầu ra thật
   * đo được (vd. 10 câu hỏi ~1.100 token mất 11–23 giây). Bỏ trống thì dùng AI_ATTEMPT_TIMEOUT_MS.
   * Hạn chót chung tự nới để sau ngân sách này vẫn còn thời gian cho một model dự phòng (tối đa 90 giây).
   */
  attemptTimeoutMs?: number;
  /**
   * Độ ngẫu nhiên khi sinh (0–2). Bỏ trống thì dùng mặc định của model. Đặt vừa phải: dòng Gemini 3
   * được khuyến nghị không hạ quá thấp vì có thể làm câu trả lời lặp.
   */
  temperature?: number;
}

export interface AiSource {
  courseId?: string;
  lessonId?: string;
  quizId?: string;
  quizQuestionId?: string;
  moduleId?: string;
}

export interface AiRequest<TInput, TOutput> {
  userId: bigint;
  operation: AiOperation<TInput, TOutput>;
  input: TInput;
  source?: AiSource;
}
