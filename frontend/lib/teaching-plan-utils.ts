import type {
  TeachingPlanInput,
  TeachingPlanItem,
  TeachingPlanWeek,
} from "./types/teaching-plan";

export function orderPlanWeeks(weeks: TeachingPlanWeek[]): TeachingPlanWeek[] {
  return weeks.map((week) => ({
    ...week,
    items: [
      ...week.items.filter((item) => item.kind !== "QUIZ"),
      ...week.items.filter((item) => item.kind === "QUIZ"),
    ],
  }));
}

export function shiftPlanItem(item: TeachingPlanItem, weekDelta: number): TeachingPlanItem {
  const shifted = { ...item };
  for (const field of ['openAt', 'dueAt', 'milestoneStartAt', 'milestoneEndAt'] as const) {
    const value = item[field];
    if (value && Number.isFinite(Date.parse(value))) {
      shifted[field] = new Date(Date.parse(value) + weekDelta * 7 * 86400000).toISOString();
    }
  }
  return shifted;
}

export function planDate(start: string, days: number) {
  const date = new Date(`${start}T00:00:00Z`);
  if (!Number.isFinite(date.getTime())) return "";
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
export function localPlanTime(iso?: string) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  return new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(0, 16);
}
export function newPlanItem(
  input: TeachingPlanInput,
  week: number,
  kind: TeachingPlanItem["kind"] = "LESSON",
): TeachingPlanItem {
  return {
    clientKey: crypto.randomUUID(),
    kind,
    title:
      kind === "LESSON"
        ? `Bài học tuần ${week + 1}`
        : kind === "QUIZ"
          ? "Kiểm tra"
          : "Bài tập",
    summary: "",
    sessionNumber: 1,
    ...(kind !== "LESSON"
      ? {
          openAt: `${planDate(input.startDate, week * 7)}T00:00:00+07:00`,
          dueAt: `${planDate(input.startDate, week * 7 + 6)}T23:59:00+07:00`,
        }
      : {}),
    ...(kind === "ASSIGNMENT"
      ? { maxScore: 10 }
      : kind === "QUIZ"
        ? { scoringEnabled: true }
        : {}),
  };
}
export function planPreviewError(
  input: TeachingPlanInput,
  weeks: TeachingPlanWeek[],
  calendar: boolean,
): string {
  if (
    !input.subjectName.trim() ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.startDate) ||
    planDate(input.startDate, 0) !== input.startDate
  )
    return "Nhập tên môn và ngày bắt đầu hợp lệ.";
  if (
    !Number.isInteger(input.weekCount) ||
    input.weekCount < 1 ||
    input.weekCount > 30 ||
    !Number.isInteger(input.sessionsPerWeek) ||
    input.sessionsPerWeek < 1 ||
    input.sessionsPerWeek > 7
  )
    return "Chọn 1–30 tuần và 1–7 buổi mỗi tuần.";
  if (
    weeks.length !== input.weekCount ||
    weeks.some(
      (w) => !w.title.trim() || w.items.length < 1 || w.items.length > 20,
    )
  )
    return "Mỗi tuần cần tên chủ đề và 1–20 nội dung.";
  if (weeks.reduce((n, w) => n + w.items.length, 0) > 200)
    return "Lộ trình tối đa 200 nội dung.";
  for (const [index, week] of weeks.entries()) {
    const start = Date.parse(
      `${planDate(input.startDate, index * 7)}T00:00:00+07:00`,
    );
    const end = Date.parse(
      `${planDate(input.startDate, (index + 1) * 7)}T00:00:00+07:00`,
    );
    const range = (a?: string, b?: string) =>
      !!a &&
      !!b &&
      Date.parse(a) >= start &&
      Date.parse(b) < end &&
      Date.parse(a) < Date.parse(b);
    for (const item of week.items) {
      if (
        !item.title.trim() ||
        !Number.isInteger(item.sessionNumber) ||
        item.sessionNumber < 1 ||
        item.sessionNumber > input.sessionsPerWeek
      )
        return `Tuần ${index + 1}: kiểm tra tiêu đề và số buổi.`;
      if (item.kind !== "LESSON" && !range(item.openAt, item.dueAt))
        return `Tuần ${index + 1}: thời gian mở/hạn phải nằm trong tuần, hạn sau thời gian mở. Hãy xác nhận lại ngày nếu vừa chuyển tuần.`;
      if (
        item.kind === "QUIZ" &&
        calendar &&
        !range(item.milestoneStartAt, item.milestoneEndAt)
      )
        return `Tuần ${index + 1}: chọn giờ bắt đầu/kết thúc mốc kiểm tra trong tuần (UTC+7).`;
      if (
        item.kind === "ASSIGNMENT" &&
        (!item.maxScore || item.maxScore < 0.01 || item.maxScore > 1000)
      )
        return "Điểm bài tập phải từ 0.01 đến 1000.";
    }
  }
  return "";
}
