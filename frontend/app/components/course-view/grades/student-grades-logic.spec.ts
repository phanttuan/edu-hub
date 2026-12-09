import { describe, expect, it } from "vitest";
import type { MyCourseGradeItemDto, MyCourseGradesResponse } from "@/lib/types/gradebook";
import { computeGradeWeights, fixed2, plainText, rankOf, weightPct } from "./student-grades-logic";

const t = ((key: string) => key) as Parameters<typeof rankOf>[1];

const gradeItem = (id: string, category: "ASSIGNMENT" | "QUIZ", graded: boolean): MyCourseGradeItemDto => ({
  id,
  category,
  sourceId: id,
  title: id,
  maxScore: "10",
  status: "PUBLISHED",
  dueAt: "2026-01-01",
  classAverage: null,
  classAverageOn10: null,
  classAverageHidden: false,
  grade: graded
    ? { score: "8", scoreOn10: "8", feedback: null, gradingMethod: "MANUAL", overridden: false, gradedAt: "2026-01-02", gradedBy: null }
    : null,
  history: [],
});

const data = (over: Partial<MyCourseGradesResponse["summary"]>, items: MyCourseGradeItemDto[]): MyCourseGradesResponse => ({
  course: { id: "1", name: "K", status: "ACTIVE", teacherName: "GV" },
  config: { assignmentWeight: "40", quizWeight: "60" },
  items,
  summary: {
    assignmentAvg: "8",
    assignmentGradedCount: 2,
    assignmentItemCount: 2,
    quizAvg: "7",
    quizGradedCount: 1,
    quizItemCount: 2,
    finalScore: "7.4",
    weightNormalized: false,
    gradedCount: 3,
    itemCount: 4,
    ...over,
  },
  classAverages: { assignmentAvg: null, quizAvg: null, finalScore: null, minGradedStudents: 3 },
});

describe("computeGradeWeights", () => {
  it("chia đều trọng số nhóm cho các đầu điểm đã chấm", () => {
    const items = [gradeItem("a1", "ASSIGNMENT", true), gradeItem("a2", "ASSIGNMENT", true), gradeItem("q1", "QUIZ", true), gradeItem("q2", "QUIZ", false)];
    const w = computeGradeWeights(data({}, items));
    expect(w.effA).toBe(40);
    expect(w.effQ).toBe(60);
    expect(w.map.get("a1")).toEqual({ weight: 20 });
    expect(w.map.get("q1")).toEqual({ weight: 60 });
    expect(w.map.has("q2")).toBe(false);
  });
  it("chỉ một nhóm có điểm → nhóm đó 100%", () => {
    const items = [gradeItem("a1", "ASSIGNMENT", true)];
    const w = computeGradeWeights(data({ quizAvg: null, quizGradedCount: 0, assignmentGradedCount: 1 }, items));
    expect(w.effA).toBe(100);
    expect(w.effQ).toBe(0);
    expect(w.map.get("a1")).toEqual({ weight: 100 });
  });
});

describe("định dạng", () => {
  it("weightPct bỏ số 0 thừa", () => {
    expect(weightPct(100 / 3)).toBe("33.33%");
    expect(weightPct(50)).toBe("50%");
    expect(fixed2(-0.5)).toBe("-0.50");
  });
  it("plainText bỏ thẻ và gộp khoảng trắng", () => {
    expect(plainText("<p>Tốt&nbsp;lắm</p><p>  cố gắng</p>")).toBe("Tốt lắm cố gắng");
  });
  it("rankOf theo ngưỡng", () => {
    expect(rankOf("9", t)?.label).toBe("studentGradesView.rankExcellent");
    expect(rankOf("6.5", t)?.label).toBe("studentGradesView.rankGood");
    expect(rankOf("4.9", t)?.label).toBe("studentGradesView.rankFail");
    expect(rankOf(null, t)).toBeNull();
  });
});
