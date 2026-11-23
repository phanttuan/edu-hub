import type { LessonTypeKey } from "./learning-content";
export interface TeachingPlanInput {
  subjectName: string;
  description: string;
  audience: string;
  syllabus: string;
  learningObjectives: string;
  mainTopics: string;
  moduleCount: number;
}
export interface TeachingPlanItem {
  clientKey: string;
  kind: "LESSON" | "ASSIGNMENT" | "QUIZ";
  title: string;
  summary: string;
  status: "DRAFT" | "PUBLISHED";
  lessonType?: LessonTypeKey;
  content?: string;
  externalUrl?: string;
  fileTokens?: string[];
  maxScore?: number;
  scoringEnabled?: boolean;
  openAt?: string;
  dueAt?: string;
}
export interface TeachingPlanModule {
  title: string;
  items: TeachingPlanItem[];
}
export interface TeachingPlanProvenance {
  input: TeachingPlanInput;
  proposal: TeachingPlanModule[];
  requestId: string;
  proposalToken: string;
}
export interface TeachingPlanApply {
  input: TeachingPlanInput;
  modules: TeachingPlanModule[];
  applyKey: string;
  provenance?: TeachingPlanProvenance;
}
export interface TeachingPlanMapping {
  clientKey: string;
  kind: "MODULE" | TeachingPlanItem["kind"];
  id: string;
  moduleId: string;
  moduleIndex: number;
  exists?: boolean;
  published?: boolean;
}
export interface TeachingPlanDto {
  id: string;
  courseId: string;
  applyKey: string;
  createdAt: string;
  moduleCount: number;
  legacy: boolean;
  input: TeachingPlanInput;
  snapshot: { version: 2; modules: TeachingPlanModule[] };
  origin: "AI" | "MANUAL";
  mappings: TeachingPlanMapping[];
}
export interface TeachingPlanResponse {
  course: {
    id: string;
    name: string;
    status: "ACTIVE" | "CLOSED" | "ARCHIVED";
  };
  plan: TeachingPlanDto | null;
}
export interface StagedPlanFile {
  token: string;
  fileName: string;
}
