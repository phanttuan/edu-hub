import type {
  TeachingPlanItem,
  TeachingPlanModule,
  TeachingPlanInput,
} from "./types/teaching-plan";
export function orderPlanModules(modules: TeachingPlanModule[]) {
  return modules.map((m) => ({
    ...m,
    items: [
      ...m.items.filter((i) => i.kind !== "QUIZ"),
      ...m.items.filter((i) => i.kind === "QUIZ"),
    ],
  }));
}
export function localPlanTime(iso?: string) {
  return iso && Number.isFinite(Date.parse(iso))
    ? new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(0, 16)
    : "";
}
export function newPlanItem(
  kind: TeachingPlanItem["kind"] = "LESSON",
): TeachingPlanItem {
  return {
    clientKey: crypto.randomUUID(),
    kind,
    title: "",
    summary: "",
    status: "DRAFT",
    ...(kind === "LESSON"
      ? { lessonType: "PAGE", content: "" }
      : kind === "ASSIGNMENT"
        ? { maxScore: 10 }
        : { scoringEnabled: true }),
  };
}
/**
 * Một mục còn thiếu gì trước khi áp dụng (chuỗi rỗng = đã đủ). Cùng quy tắc với planPreviewError nhưng
 * trả lời cho TỪNG mục để giao diện chỉ đích danh mục cần bổ sung thay vì một câu lỗi chung.
 */
export function planItemIssue(i: TeachingPlanItem): string {
  if (!i.title.trim()) return "Chưa có tiêu đề";
  if (i.kind === "LESSON") {
    // CS-73: học liệu để NHÁP được áp dụng khi chưa có nội dung / liên kết / tệp — tạo bản nháp, điền sau
    const draft = i.status === "DRAFT";
    if (
      !draft &&
      (i.lessonType === "PAGE" || i.lessonType === "LABEL") &&
      !i.content
        ?.replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .trim() &&
      !/<(img|iframe|table|hr)\b/i.test(i.content ?? "")
    )
      return "Chưa có nội dung";
    if (i.lessonType === "URL") {
      if (!i.externalUrl?.trim()) return draft ? "" : "Chưa có liên kết";
      try {
        const url = new URL(
          /^[a-z][a-z\d+.-]*:/i.test(i.externalUrl)
            ? i.externalUrl
            : `https://${i.externalUrl}`,
        );
        if (!["http:", "https:"].includes(url.protocol))
          return "Liên kết phải bắt đầu bằng http hoặc https";
      } catch {
        return "Liên kết không hợp lệ";
      }
    }
    if (
      !draft &&
      (i.lessonType === "FILE" || i.lessonType === "FOLDER") &&
      !i.fileTokens?.length
    )
      return "Chưa tải tệp";
    return "";
  }
  if (
    !i.openAt ||
    !i.dueAt ||
    !Number.isFinite(Date.parse(i.openAt)) ||
    !Number.isFinite(Date.parse(i.dueAt))
  )
    return "Chưa đặt giờ mở và hạn (dùng “Đặt lịch hàng loạt”)";
  if (Date.parse(i.openAt) >= Date.parse(i.dueAt))
    return "Hạn phải sau giờ mở";
  if (i.kind === "QUIZ" && i.status !== "DRAFT")
    return "Đề chưa có câu hỏi nên chỉ tạo được bản nháp";
  if (
    i.kind === "ASSIGNMENT" &&
    (!i.maxScore || i.maxScore < 0.01 || i.maxScore > 1000)
  )
    return "Điểm tối đa phải từ 0,01 đến 1000";
  return "";
}

export function planPreviewError(
  input: TeachingPlanInput,
  modules: TeachingPlanModule[],
) {
  if (
    !input.subjectName.trim() ||
    !input.syllabus.trim() ||
    !input.learningObjectives.trim() ||
    !input.mainTopics.trim()
  )
    return "Tên khóa học, mục tiêu học tập, nội dung chính và đề cương là bắt buộc.";
  if (
    !Number.isInteger(input.moduleCount) ||
    input.moduleCount < 1 ||
    input.moduleCount > 30 ||
    modules.length !== input.moduleCount
  )
    return "Số chủ đề (1–30) phải khớp với bản xem trước.";
  if (
    modules.some(
      (m) => !m.title.trim() || !m.items.length || m.items.length > 20,
    ) ||
    modules.reduce((n, m) => n + m.items.length, 0) > 200
  )
    return "Mỗi chủ đề cần tên và 1–20 mục; tối đa 200 mục.";
  // Cùng quy tắc với planItemIssue (học liệu nháp được thiếu nội dung — CS-73)
  for (const m of modules)
    for (const i of m.items) {
      const issue = planItemIssue(i);
      if (issue) return `Mục "${i.title.trim() || "chưa đặt tên"}": ${issue}.`;
    }
  return "";
}

/** "2028-02-26" + n ngày → "2028-03-04" (tính theo lịch, không lệch múi giờ) */
function addDays(day: string, n: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * CS-73: đặt lịch hàng loạt cho mọi bài tập / đề kiểm tra của kế hoạch — chủ đề thứ k mở vào
 * `startDate + k × daysPerModule` lúc 00:00, hạn sau `dueAfterDays` ngày lúc 23:59 (giờ Việt Nam).
 * `overwrite = false`: chỉ điền những mục chưa có lịch hợp lệ.
 */
export function schedulePlanActivities(
  modules: TeachingPlanModule[],
  options: { startDate: string; daysPerModule: number; dueAfterDays: number; overwrite: boolean },
): TeachingPlanModule[] {
  return modules.map((m, k) => {
    const open = addDays(options.startDate, k * options.daysPerModule);
    const due = addDays(open, Math.max(0, options.dueAfterDays));
    return {
      ...m,
      items: m.items.map((i) => {
        if (i.kind === "LESSON") return i;
        const valid =
          !!i.openAt && !!i.dueAt && Number.isFinite(Date.parse(i.openAt)) && Date.parse(i.openAt) < Date.parse(i.dueAt);
        if (valid && !options.overwrite) return i;
        return { ...i, openAt: `${open}T00:00:00+07:00`, dueAt: `${due}T23:59:00+07:00` };
      }),
    };
  });
}
