export interface TeachingPlanInput {
  subjectName: string;
  description: string;
  audience: string;
  syllabus: string;
  startDate: string;
  weekCount: number;
  sessionsPerWeek: number;
}
export interface TeachingPlanItem {
  clientKey: string;
  kind: "LESSON" | "ASSIGNMENT" | "QUIZ";
  title: string;
  summary: string;
  sessionNumber: number;
  maxScore?: number;
  scoringEnabled?: boolean;
  openAt?: string;
  dueAt?: string;
  milestoneStartAt?: string;
  milestoneEndAt?: string;
}
export interface TeachingPlanWeek {
  title: string;
  isReviewWeek: boolean;
  items: TeachingPlanItem[];
}
export interface TeachingPlanProvenance {
  input: TeachingPlanInput;
  proposal: TeachingPlanWeek[];
  requestId: string;
  proposalToken: string;
}
export interface TeachingPlanApply {
  input: TeachingPlanInput;
  weeks: TeachingPlanWeek[];
  createCalendarEvents: boolean;
  applyKey: string;
  provenance?: TeachingPlanProvenance;
}
export interface TeachingPlanMapping {
  clientKey: string;
  kind: "MODULE" | TeachingPlanItem["kind"];
  id: string;
  moduleId: string;
  week: number;
  eventId?: string;
  exists?: boolean;
  eventExists?: boolean;
}
export interface TeachingPlanDto {
  id: string;
  courseId: string;
  applyKey: string;
  createdAt: string;
  startDate: string;
  endDate: string;
  weekCount: number;
  sessionsPerWeek: number;
  input: TeachingPlanInput;
  snapshot: {
    version: 1;
    weeks: TeachingPlanWeek[];
    createCalendarEvents: boolean;
  };
  origin: "AI" | "MANUAL";
  mappings: TeachingPlanMapping[];
}
export interface TeachingPlanResponse {
  course: {
    id: string;
    name: string;
    status: "ACTIVE" | "CLOSED" | "ARCHIVED";
    startDate: string | null;
    endDate: string | null;
    weekCount: number | null;
  };
  plan: TeachingPlanDto | null;
}
