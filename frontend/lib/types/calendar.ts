export type CalendarEventScope = 'PERSONAL' | 'COURSE';
export type CalendarItemType = 'EVENT' | 'TASK';
export type CalendarEventSource =
  | 'MANUAL'
  | 'ASSIGNMENT_DEADLINE'
  | 'QUIZ_DEADLINE';
export type DurationMode = 'WITHOUT_DURATION' | 'UNTIL' | 'DURATION_MINUTES';

export interface CalendarCourseRef {
  id: string;
  name: string;
  courseCode: string;
}

export interface CalendarEventDto {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  scope: CalendarEventScope;
  itemType: CalendarItemType;
  isCompleted: boolean;
  startAt: string;
  endAt: string;
  withoutDuration: boolean;
  sourceType: CalendarEventSource;
  sourceId: string | null;
  courseId: string | null;
  course: CalendarCourseRef | null;
  tagCourseId: string | null;
  tagCourse: CalendarCourseRef | null;
  createdBy: string | null;
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCalendarEventPayload {
  title: string;
  scope: CalendarEventScope;
  itemType?: CalendarItemType;
  courseId?: string | null;
  tagCourseId?: string | null;
  startAt: string;
  endAt?: string | null;
  withoutDuration?: boolean;
  durationMinutes?: number;
  location?: string | null;
  description?: string | null;
}

export interface UpdateCalendarEventPayload
  extends Partial<CreateCalendarEventPayload> {
  isCompleted?: boolean;
}
