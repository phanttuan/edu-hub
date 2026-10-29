export type GradeCategoryType = 'ASSIGNMENT' | 'QUIZ';
export type GradingMethodType = 'MANUAL' | 'AUTO';
export type GradeActivityStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

export interface GradeConfigDto {
  courseId?: string;
  assignmentWeight: string;
  quizWeight: string;
  isDefault: boolean;
  updatedAt: string | null;
}

export interface GradebookItemDto {
  id: string;
  category: GradeCategoryType;
  sourceId: string;
  title: string;
  maxScore: string;
  status: GradeActivityStatus;
  dueAt: string;
}

export interface GradebookStudentCellDto {
  score: string;
  scoreOn10: string;
  gradingMethod: GradingMethodType;
  gradedAt: string;
}

export interface GradebookStudentRowDto {
  student: {
    id: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    joinedAt: string;
  };
  grades: Record<string, GradebookStudentCellDto | null>;
  assignmentAvg: string | null;
  assignmentGradedCount: number;
  quizAvg: string | null;
  quizGradedCount: number;
  finalScore: string | null;
  weightNormalized: boolean;
}

export interface GradebookMatrixResponse {
  course: {
    id: string;
    name: string;
    courseCode: string;
    status: 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
  };
  config: GradeConfigDto;
  items: GradebookItemDto[];
  rows: GradebookStudentRowDto[];
  averages: {
    items: Record<string, string | null>;
    assignmentAvg: string | null;
    quizAvg: string | null;
    finalScore: string | null;
  };
  summary: {
    studentCount: number;
    assignmentItemCount: number;
    quizItemCount: number;
    fullyGradedStudentCount: number;
    partiallyGradedStudentCount: number;
    ungradedStudentCount: number;
  };
}

export interface UpdateGradeConfigPayload {
  assignmentWeight: number;
  quizWeight: number;
}
