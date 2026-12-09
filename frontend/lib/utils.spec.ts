import { describe, expect, it } from "vitest";
import { submissionStateLabel, submissionTypesLabel, timeRemainingLabel } from "./assignment-utils";
import { attemptDuration, formatMinutes, scoreRatio, scoreToneClass } from "./quiz-utils";
import { readingMinutes, withHeadingAnchors } from "./rich-html";
import { localPlanTime, orderPlanModules, planItemIssue, planPreviewError, schedulePlanActivities } from "./teaching-plan-utils";
import { lessonFileProblem, readableLessonFile } from "./lesson-files";
import { objectiveKey } from "./learning-objectives";
import { dayGroupOf, groupByDay, notificationHref } from "./notifications/notification-meta";
import { translate } from "./i18n";
import type { TeachingPlanItem, TeachingPlanModule } from "./types/teaching-plan";
import type { NotificationItem } from "./types/notification";

describe("assignment-utils", () => {
  const due = "2026-11-30T10:00:00.000Z";
  const dueMs = Date.parse(due);

  it("thời gian còn lại / quá hạn / nộp sớm-trễ có sắc thái phù hợp", () => {
    expect(timeRemainingLabel(due, null, dueMs - 3 * 86_400_000).tone).toBe("neutral");
    expect(timeRemainingLabel(due, null, dueMs - 3_600_000).tone).toBe("warning");
    expect(timeRemainingLabel(due, null, dueMs + 60_000).tone).toBe("danger");
    const late = { submittedAt: new Date(dueMs + 120_000).toISOString() } as never;
    const early = { submittedAt: new Date(dueMs - 120_000).toISOString() } as never;
    expect(timeRemainingLabel(due, late).tone).toBe("danger");
    expect(timeRemainingLabel(due, early).tone).toBe("success");
  });

  it("trạng thái bài nộp", () => {
    expect(submissionStateLabel(null).tone).toBe("neutral");
    expect(submissionStateLabel(null, { isPastDue: true }).tone).toBe("danger");
    expect(submissionStateLabel({ status: "GRADED", isLate: false } as never).tone).toBe("info");
    expect(submissionStateLabel({ status: "SUBMITTED", isLate: true } as never).tone).toBe("warning");
    expect(submissionStateLabel({ status: "SUBMITTED", isLate: false } as never).tone).toBe("success");
  });

  it("hình thức nộp", () => {
    expect(submissionTypesLabel({ allowTextSubmission: true, allowFileSubmission: true })).toBe(translate("assignment.typeTextAndFile"));
    expect(submissionTypesLabel({ allowTextSubmission: false, allowFileSubmission: true })).toBe(translate("assignment.typeFileOnly"));
    expect(submissionTypesLabel({ allowTextSubmission: true, allowFileSubmission: false })).toBe(translate("assignment.typeTextOnly"));
    expect(submissionTypesLabel({ allowTextSubmission: false, allowFileSubmission: false })).toBe(translate("assignment.typeNone"));
  });
});

describe("quiz-utils", () => {
  it("thời lượng đề", () => {
    expect(formatMinutes(null)).toBe(translate("common.unlimited"));
    expect(formatMinutes(90)).toBe(translate("quiz.minutesHours", { hours: 1, minutes: 30 }));
    expect(formatMinutes(120)).toBe(translate("quiz.hoursOnly", { hours: 2 }));
    expect(formatMinutes(15)).toBe(translate("quiz.minutesOnly", { minutes: 15 }));
  });

  it("thời gian làm bài", () => {
    expect(attemptDuration({ startedAt: "2026-01-01T00:00:00Z", submittedAt: null } as never)).toBe("—");
    expect(attemptDuration({ startedAt: "2026-01-01T00:00:00Z", submittedAt: "2026-01-01T00:00:20Z" } as never)).toBe(
      translate("quiz.secondsOnly", { seconds: 20 }),
    );
    expect(attemptDuration({ startedAt: "2026-01-01T00:00:00Z", submittedAt: "2026-01-01T00:10:00Z" } as never)).toBe(
      translate("quiz.minutesOnly", { minutes: 10 }),
    );
  });

  it("tỉ lệ điểm và màu", () => {
    expect(scoreRatio(8, 10)).toBe(0.8);
    expect(scoreRatio(12, 10)).toBe(1);
    expect(scoreRatio(null, 10)).toBeNull();
    expect(scoreRatio(5, 0)).toBeNull();
    expect(scoreToneClass(9, 10)).toBe("text-emerald-700");
    expect(scoreToneClass(6, 10)).toBe("text-amber-700");
    expect(scoreToneClass(2, 10)).toBe("text-red-600");
    expect(scoreToneClass(null, 10)).toBe("text-slate-800");
  });
});

describe("rich-html", () => {
  it("gắn id cho tiêu đề H1–H3 làm mục lục, bỏ qua tiêu đề rỗng", () => {
    const { html, headings } = withHeadingAnchors('<h1>Mở đầu</h1><p>x</p><h2 class="a">Phần <b>1</b></h2><h3></h3><h4>Bỏ</h4>');
    expect(headings).toEqual([
      { id: "muc-1", level: 1, text: "Mở đầu" },
      { id: "muc-2", level: 2, text: "Phần 1" },
    ]);
    expect(html).toContain('<h2 class="a" id="muc-2">');
    expect(html).toContain("<h3></h3>");
  });

  it("thời gian đọc ước tính (tối thiểu 1 phút)", () => {
    expect(readingMinutes("<p>vài chữ</p>")).toBe(1);
    expect(readingMinutes(`<p>${"từ ".repeat(1000)}</p>`)).toBe(5);
  });
});

describe("teaching-plan-utils", () => {
  const lesson = (patch: Partial<TeachingPlanItem> = {}): TeachingPlanItem =>
    ({ clientKey: "l", kind: "LESSON", title: "Bài 1", summary: "", status: "PUBLISHED", lessonType: "PAGE", content: "<p>Nội dung</p>", ...patch }) as TeachingPlanItem;
  const assignment = (patch: Partial<TeachingPlanItem> = {}): TeachingPlanItem =>
    ({
      clientKey: "a",
      kind: "ASSIGNMENT",
      title: "Bài tập",
      summary: "",
      status: "PUBLISHED",
      maxScore: 10,
      openAt: "2026-12-01T00:00:00+07:00",
      dueAt: "2026-12-05T23:59:00+07:00",
      ...patch,
    }) as TeachingPlanItem;

  it("đưa đề kiểm tra xuống cuối mỗi chủ đề", () => {
    const quiz = { ...assignment(), clientKey: "q", kind: "QUIZ" } as TeachingPlanItem;
    const [m] = orderPlanModules([{ title: "C1", items: [quiz, lesson()] } as TeachingPlanModule]);
    expect(m.items.map((i) => i.kind)).toEqual(["LESSON", "QUIZ"]);
  });

  it("giờ Việt Nam cho ô datetime-local", () => {
    expect(localPlanTime("2026-12-01T00:00:00Z")).toBe("2026-12-01T07:00");
    expect(localPlanTime("sai")).toBe("");
    expect(localPlanTime()).toBe("");
  });

  it("kiểm tra từng mục", () => {
    expect(planItemIssue(lesson())).toBe("");
    expect(planItemIssue(lesson({ title: " " }))).toBe(translate("teachingPlan.missingTitle"));
    expect(planItemIssue(lesson({ content: "<p> </p>" }))).toBe(translate("teachingPlan.missingContent"));
    expect(planItemIssue(lesson({ content: '<img src="a.png">' }))).toBe("");
    expect(planItemIssue(lesson({ lessonType: "URL", externalUrl: "javascript:alert(1)" }))).toBe(translate("teachingPlan.invalidProtocol"));
    expect(planItemIssue(lesson({ lessonType: "URL", externalUrl: "example.com/bai" }))).toBe("");
    expect(planItemIssue(lesson({ lessonType: "FILE", fileTokens: [] }))).toBe(translate("teachingPlan.missingFile"));
    expect(planItemIssue(assignment())).toBe("");
    expect(planItemIssue(assignment({ dueAt: "2026-11-01T00:00:00+07:00" }))).toBe(translate("teachingPlan.dueBeforeOpen"));
    expect(planItemIssue(assignment({ openAt: undefined }))).toBe(translate("teachingPlan.missingSchedule"));
    expect(planItemIssue(assignment({ maxScore: 0 }))).toBe(translate("teachingPlan.invalidMaxScore"));
    expect(planItemIssue({ ...assignment(), kind: "QUIZ" } as TeachingPlanItem)).toBe(translate("teachingPlan.quizMustBeDraft"));
  });

  it("kiểm tra cả kế hoạch", () => {
    const input = { subjectName: "Toán", syllabus: "x", learningObjectives: "y", mainTopics: "z", moduleCount: 1 } as never;
    const modules = [{ title: "C1", items: [lesson()] }] as TeachingPlanModule[];
    expect(planPreviewError(input, modules)).toBe("");
    expect(planPreviewError({ ...(input as object), subjectName: "" } as never, modules)).toBe(translate("teachingPlan.requiredInputs"));
    expect(planPreviewError({ ...(input as object), moduleCount: 2 } as never, modules)).toBe(translate("teachingPlan.moduleCountMismatch"));
    expect(planPreviewError(input, [{ title: "C1", items: [] }] as never)).toBe(translate("teachingPlan.moduleItemsInvalid"));
    expect(planPreviewError(input, [{ title: "C1", items: [lesson({ title: "" })] }] as never)).toContain(translate("teachingPlan.missingTitle"));
  });

  it("đặt lịch hàng loạt theo chủ đề, giữ lịch hợp lệ khi không ghi đè", () => {
    const modules = [
      { title: "C1", items: [lesson(), assignment({ openAt: undefined, dueAt: undefined })] },
      { title: "C2", items: [assignment()] },
    ] as TeachingPlanModule[];
    const out = schedulePlanActivities(modules, { startDate: "2027-02-27", daysPerModule: 7, dueAfterDays: 3, overwrite: false });
    expect(out[0].items[1]).toMatchObject({ openAt: "2027-02-27T00:00:00+07:00", dueAt: "2027-03-02T23:59:00+07:00" });
    expect(out[1].items[0].openAt).toBe("2026-12-01T00:00:00+07:00");
    const forced = schedulePlanActivities(modules, { startDate: "2027-02-27", daysPerModule: 7, dueAfterDays: 3, overwrite: true });
    expect(forced[1].items[0].openAt).toBe("2027-03-06T00:00:00+07:00");
  });
});

describe("lesson-files / learning-objectives", () => {
  const file = (name: string, size: number) => ({ name, size }) as File;

  it("chặn tệp rỗng, quá lớn, đuôi nguy hiểm", () => {
    expect(lessonFileProblem(file("a.pdf", 0))).toBeTruthy();
    expect(lessonFileProblem(file("a.pdf", 500 * 1024 * 1024))).toBeTruthy();
    expect(lessonFileProblem(file("virus.EXE", 10))).toBeTruthy();
    expect(lessonFileProblem(file("bai-giang.pdf", 10))).toBeNull();
  });

  it("tệp AI đọc được", () => {
    expect(readableLessonFile([{ fileName: "a.png", fileSizeBytes: "1" }, { fileName: "b.docx", fileSizeBytes: "100" }])).toBe("b.docx");
    expect(readableLessonFile([{ fileName: "c.pdf", fileSizeBytes: String(20 * 1024 * 1024) }])).toBeUndefined();
  });

  it("khóa so trùng mục tiêu: bỏ dấu câu cuối, khoảng trắng thừa, không phân biệt hoa thường", () => {
    expect(objectiveKey("  Hiểu   khái niệm Hàm.  ")).toBe(objectiveKey("hiểu khái niệm hàm"));
  });
});

describe("notification-meta", () => {
  const base = { id: "1", type: "ASSIGNMENT_NEW", targetAvailable: true, targetType: "ASSIGNMENT", targetId: "7", course: { id: "3" } } as unknown as NotificationItem;

  it("đường dẫn tới đối tượng của thông báo", () => {
    expect(notificationHref(base, "student")).toBe("/student/content/courses/3/assignments/7");
    expect(notificationHref({ ...base, targetAvailable: false }, "student")).toBeNull();
    expect(notificationHref({ ...base, type: "EVENT_CANCELLED" } as NotificationItem, "teacher")).toBe("/teacher/schedule");
    expect(notificationHref({ ...base, targetType: "CALENDAR_EVENT" } as NotificationItem, "teacher")).toBe("/teacher/schedule?event=7");
    expect(notificationHref({ ...base, targetType: "QUIZ", type: "GRADE_POSTED" } as NotificationItem, "student")).toBe("/student/content/courses/3?tab=grades");
  });

  it("nhóm theo ngày", () => {
    const now = new Date(2026, 10, 30, 12).getTime();
    expect(dayGroupOf(new Date(2026, 10, 30, 8).toISOString(), now)).toBe(translate("common.today"));
    expect(dayGroupOf(new Date(2026, 10, 29, 8).toISOString(), now)).toBe(translate("common.yesterday"));
    const groups = groupByDay(
      [{ createdAt: new Date(2026, 10, 30, 9).toISOString() }, { createdAt: new Date(2026, 10, 30, 7).toISOString() }, { createdAt: new Date(2026, 10, 20).toISOString() }],
      now,
    );
    expect(groups).toHaveLength(2);
    expect(groups[0][1]).toHaveLength(2);
  });
});
