import { apiFetch, API_CACHE_TTL } from './http-client';
import type {
  CalendarEventDto,
  CalendarEventScope,
  CalendarItemType,
  CreateCalendarEventPayload,
  LinkableActivityGroup,
  UpdateCalendarEventPayload,
} from '../types/calendar';

interface ApiEnvelope<T> {
  success: boolean;
  statusCode?: number;
  message?: string;
  data: T;
}

function unwrap<T>(res: ApiEnvelope<T> | T): T {
  if (
    res &&
    typeof res === 'object' &&
    'data' in res &&
    (res as ApiEnvelope<T>).data !== undefined
  ) {
    return (res as ApiEnvelope<T>).data;
  }
  return res as T;
}

export async function fetchCalendarEvents(params?: {
  from?: string;
  to?: string;
  scope?: CalendarEventScope;
  itemType?: CalendarItemType;
  courseId?: string;
}, options: { signal?: AbortSignal } = {}): Promise<CalendarEventDto[]> {
  const qs = new URLSearchParams();
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  if (params?.scope) qs.set('scope', params.scope);
  if (params?.itemType) qs.set('itemType', params.itemType);
  if (params?.courseId) qs.set('courseId', params.courseId);

  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await apiFetch<ApiEnvelope<CalendarEventDto[]>>(
    `/calendar-events${suffix}`,
    // Có `signal` (gọi từ useQuery) → http-client bỏ qua bộ đệm riêng, TanStack Query lo việc đệm
    { skipAuthRedirect: true, cacheTtl: API_CACHE_TTL, signal: options.signal },
  );
  return unwrap(res);
}

/** Chi tiết một sự kiện (mở từ thông báo "Sự kiện mới") */
export async function fetchCalendarEvent(eventId: string): Promise<CalendarEventDto> {
  const res = await apiFetch<ApiEnvelope<CalendarEventDto>>(`/calendar-events/${eventId}`, {
    skipAuthRedirect: true,
    cacheTtl: API_CACHE_TTL,
  });
  return unwrap(res);
}

/** Giáo viên chủ khóa học: hoạt động có thể gắn vào sự kiện khóa học (nhóm theo topic) */
export async function fetchLinkableActivities(courseId: string): Promise<LinkableActivityGroup[]> {
  const res = await apiFetch<ApiEnvelope<LinkableActivityGroup[]>>(
    `/calendar-events/linkable-activities?courseId=${encodeURIComponent(courseId)}`,
    { skipAuthRedirect: true },
  );
  return unwrap(res);
}

export async function createCalendarEvent(
  payload: CreateCalendarEventPayload,
): Promise<CalendarEventDto> {
  const res = await apiFetch<ApiEnvelope<CalendarEventDto>>(
    '/calendar-events',
    {
      method: 'POST',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function updateCalendarEvent(
  eventId: string,
  payload: UpdateCalendarEventPayload,
): Promise<CalendarEventDto> {
  const res = await apiFetch<ApiEnvelope<CalendarEventDto>>(
    `/calendar-events/${eventId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}

export async function deleteCalendarEvent(
  eventId: string,
): Promise<{ id: string; deleted: boolean }> {
  const res = await apiFetch<ApiEnvelope<{ id: string; deleted: boolean }>>(
    `/calendar-events/${eventId}`,
    {
      method: 'DELETE',
      skipAuthRedirect: true,
    },
  );
  return unwrap(res);
}
