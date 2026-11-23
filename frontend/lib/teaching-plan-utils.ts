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
    if (
      (i.lessonType === "PAGE" || i.lessonType === "LABEL") &&
      !i.content
        ?.replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .trim() &&
      !/<(img|iframe|table|hr)\b/i.test(i.content ?? "")
    )
      return "Chưa có nội dung";
    if (i.lessonType === "URL") {
      if (!i.externalUrl?.trim()) return "Chưa có liên kết";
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
    return "Chưa đặt giờ mở và hạn";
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
    return "Tên môn, mục tiêu học tập, nội dung chính và đề cương là bắt buộc.";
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
  for (const m of modules)
    for (const i of m.items) {
      if (!i.title.trim()) return "Nhập tiêu đề cho tất cả các mục.";
      if (i.kind === "LESSON") {
        if (
          (i.lessonType === "PAGE" || i.lessonType === "LABEL") &&
          !i.content
            ?.replace(/<[^>]*>/g, "")
            .replace(/&nbsp;/g, " ")
            .trim() &&
          !/<(img|iframe|table|hr)\b/i.test(i.content ?? "")
        )
          return "Hoàn thiện nội dung Trang / Văn bản và phương tiện.";
        if (i.lessonType === "URL" && !i.externalUrl?.trim())
          return "Nhập địa chỉ cho liên kết.";
        if (i.lessonType === "URL" && i.externalUrl) {
          try {
            const url = new URL(
              /^[a-z][a-z\d+.-]*:/i.test(i.externalUrl)
                ? i.externalUrl
                : `https://${i.externalUrl}`,
            );
            if (!["http:", "https:"].includes(url.protocol))
              return "Liên kết phải bắt đầu bằng http hoặc https.";
          } catch {
            return "Liên kết không hợp lệ.";
          }
        }
        if (
          (i.lessonType === "FILE" || i.lessonType === "FOLDER") &&
          !i.fileTokens?.length
        )
          return "Tải tệp cho học liệu Tệp / Thư mục.";
      } else {
        if (
          !i.openAt ||
          !i.dueAt ||
          !Number.isFinite(Date.parse(i.openAt)) ||
          !Number.isFinite(Date.parse(i.dueAt)) ||
          Date.parse(i.openAt) >= Date.parse(i.dueAt)
        )
          return "Nhập thời gian mở và hạn hợp lệ cho tất cả bài tập / kiểm tra.";
        if (i.kind === "QUIZ" && i.status !== "DRAFT")
          return "Đề kiểm tra chưa có câu hỏi chỉ được tạo nháp.";
        if (
          i.kind === "ASSIGNMENT" &&
          (!i.maxScore || i.maxScore < 0.01 || i.maxScore > 1000)
        )
          return "Điểm tối đa phải từ 0,01 đến 1000.";
      }
    }
  return "";
}
