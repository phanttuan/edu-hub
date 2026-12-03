"use client";

import { useCallback, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchCalendarEvents, updateCalendarEvent } from "@/lib/api/calendar-api";
import { queryKeys } from "@/lib/query/keys";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { timelineWindow, type MonthCell, type TimelineRange } from "./calendar-model";

/**
 * NC-C4: dữ liệu trang Lịch qua TanStack Query — dòng thời gian và lưới tháng là hai truy vấn theo khoảng thời gian
 * (`queryKeys.calendar.range`). Tạo / sửa / xóa sự kiện, đánh dấu việc cần làm → xóa đệm `queryKeys.calendar.all`
 * để mọi khoảng đang mở (và thẻ "Sắp diễn ra" trên trang tổng quan) tải lại.
 */
export function useCalendarData(cells: MonthCell[]) {
  const queryClient = useQueryClient();
  // Mốc "bây giờ" của dòng thời gian — chốt lại mỗi lần đổi khoảng / làm mới để khóa truy vấn ổn định
  const [{ range, now: timelineNow }, setTimeline] = useState<{ range: TimelineRange; now: number }>(() => ({
    range: "30",
    now: Date.now(),
  }));
  const setRange = useCallback((next: TimelineRange) => setTimeline({ range: next, now: Date.now() }), []);

  const timelineParams = timelineWindow(range, timelineNow);
  const timeline = useQuery({
    queryKey: queryKeys.calendar.range(timelineParams),
    queryFn: ({ signal }) => fetchCalendarEvents(timelineParams, { signal }),
    staleTime: 0,
  });

  const last = new Date(cells[cells.length - 1].date);
  last.setHours(23, 59, 59, 999);
  const monthParams = { from: cells[0].date.toISOString(), to: last.toISOString() };
  const month = useQuery({
    queryKey: queryKeys.calendar.range(monthParams),
    queryFn: ({ signal }) => fetchCalendarEvents(monthParams, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  const refresh = useCallback(() => {
    setTimeline((prev) => ({ ...prev, now: Date.now() }));
    void queryClient.invalidateQueries({ queryKey: queryKeys.calendar.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
  }, [queryClient]);

  /** Đánh dấu xong / chưa xong việc cần làm — cập nhật lạc quan mọi khoảng đang có trong bộ đệm, lỗi thì tải lại */
  const toggleTask = useMutation({
    mutationFn: (evt: CalendarEventDto) => updateCalendarEvent(evt.id, { isCompleted: !evt.isCompleted }),
    onMutate: (evt) => {
      const next = !evt.isCompleted;
      queryClient.setQueriesData<CalendarEventDto[]>({ queryKey: queryKeys.calendar.all }, (list) =>
        Array.isArray(list) ? list.map((e) => (e.id === evt.id ? { ...e, isCompleted: next } : e)) : list,
      );
    },
    onError: () => refresh(),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
  });

  return {
    range,
    setRange,
    timelineNow,
    timelineEvents: timeline.data ?? [],
    // Lỗi tải dòng thời gian → hiện danh sách trống như trước
    timelineLoading: timeline.isPending && timeline.fetchStatus !== "idle",
    monthEvents: month.data ?? [],
    monthLoading: month.isFetching,
    monthError: month.isError ? month.error : null,
    refresh,
    toggleTask: (evt: CalendarEventDto) => {
      if (!evt.canEdit || evt.itemType !== "TASK") return;
      toggleTask.mutate(evt);
    },
  };
}
