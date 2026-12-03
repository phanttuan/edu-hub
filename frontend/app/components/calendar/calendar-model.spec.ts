import { describe, expect, it } from "vitest";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { buildMonthGrid, DAY_MS, groupByDay, inTimeline, kindOf, timelineWindow } from "./calendar-model";

const base = {
  id: "1",
  title: "Họp lớp",
  scope: "PERSONAL",
  itemType: "EVENT",
  sourceType: "MANUAL",
  withoutDuration: false,
  isCompleted: false,
} as unknown as CalendarEventDto;

const evt = (patch: Partial<CalendarEventDto>) => ({ ...base, ...patch }) as CalendarEventDto;

describe("calendar-model", () => {
  it("phân loại mục lịch theo nguồn / phạm vi", () => {
    expect(kindOf(evt({ sourceType: "ASSIGNMENT_DEADLINE" }))).toBe("ASSIGNMENT");
    expect(kindOf(evt({ sourceType: "QUIZ_DEADLINE" }))).toBe("QUIZ");
    expect(kindOf(evt({ scope: "COURSE" }))).toBe("COURSE");
    expect(kindOf(evt({ itemType: "TASK" }))).toBe("TASK");
    expect(kindOf(base)).toBe("PERSONAL");
  });

  it("lưới tháng bắt đầu từ thứ Hai và đủ tuần", () => {
    const cells = buildMonthGrid(2026, 10); // tháng 11/2026
    expect(cells.length % 7).toBe(0);
    expect(cells[0].date.getDay()).toBe(1);
    expect(cells.filter((c) => c.inMonth)).toHaveLength(30);
  });

  it("khoảng tải dòng thời gian: sắp tới từ đầu ngày, quá hạn lùi 30 ngày", () => {
    const now = new Date(2026, 10, 30, 10, 15, 42).getTime();
    const upcoming = timelineWindow("7", now);
    expect(new Date(upcoming.from).getHours()).toBe(0);
    expect(new Date(upcoming.to).getTime()).toBeGreaterThan(now + 6 * DAY_MS);
    const overdue = timelineWindow("OVERDUE", now);
    expect(new Date(overdue.from).getTime()).toBeLessThan(now - 29 * DAY_MS);
    expect(new Date(overdue.to).getSeconds()).toBe(0);
  });

  it("dòng thời gian ẩn việc đã xong và chỉ giữ hạn chưa nộp ở chế độ quá hạn", () => {
    const now = new Date(2026, 10, 30, 12).getTime();
    const past = new Date(now - DAY_MS).toISOString();
    expect(inTimeline(evt({ itemType: "TASK", isCompleted: true, startAt: past, endAt: past }), "30", now)).toBe(false);
    const pendingDeadline = evt({
      sourceType: "ASSIGNMENT_DEADLINE",
      startAt: past,
      endAt: past,
      activity: { my: { state: "NOT_SUBMITTED" } },
    } as Partial<CalendarEventDto>);
    expect(inTimeline(pendingDeadline, "OVERDUE", now)).toBe(true);
    const submitted = evt({ ...pendingDeadline, activity: { my: { state: "SUBMITTED" } } } as Partial<CalendarEventDto>);
    expect(inTimeline(submitted, "OVERDUE", now)).toBe(false);
  });

  it("sự kiện nhiều ngày trải ra ngày bắt đầu / giữa / kết thúc", () => {
    const start = new Date(2026, 10, 2, 8).toISOString();
    const end = new Date(2026, 10, 4, 17).toISOString();
    const map = groupByDay([evt({ startAt: start, endAt: end })], () => true);
    expect([...map.keys()]).toEqual(["2026-11-02", "2026-11-03", "2026-11-04"]);
    expect(map.get("2026-11-03")?.[0].part).toBe("middle");
  });
});
