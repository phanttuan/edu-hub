export const AI_FEATURES = ['AI_1', 'AI_3', 'GV_1', 'GV_2'] as const;
export type AiFeature = typeof AI_FEATURES[number];

export interface AiPrompt { system: string; user: string }

export interface AiOperation<TInput, TOutput> {
  feature: AiFeature;
  promptVersion: string;
  outputSchema: Record<string, unknown>;
  validateInput(input: TInput): void;
  render(input: TInput): AiPrompt;
  validateOutput(value: unknown): TOutput;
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
