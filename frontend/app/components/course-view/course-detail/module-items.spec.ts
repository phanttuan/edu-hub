import { describe, expect, it } from "vitest";
import type { LessonDto, ModuleDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import { buildModuleItems, filterModules, moduleItemRef, moduleItemTitle } from "./module-items";

const lesson = (id: string, orderIndex: number, title = `Bài ${id}`) => ({ id, orderIndex, title }) as unknown as LessonDto;
const mod = (id: string, title: string, lessons: LessonDto[] = []) => ({ id, title, lessons }) as unknown as ModuleDto;
const assignment = (id: string, moduleId: string, orderIndex: number, title = `Bài tập ${id}`) =>
  ({ id, moduleId, orderIndex, title }) as unknown as AssignmentDto;
const quiz = (id: string, moduleId: string, orderIndex: number | null, title = `Đề ${id}`) =>
  ({ id, moduleId, orderIndex, title }) as unknown as QuizDto;

describe("buildModuleItems", () => {
  it("xếp xen kẽ học liệu, bài tập, đề theo orderIndex và chỉ lấy mục của chủ đề", () => {
    const m = mod("1", "Chủ đề", [lesson("10", 3), lesson("11", 1)]);
    const items = buildModuleItems(m, [assignment("20", "1", 2), assignment("21", "2", 1)], [quiz("30", "1", 4)]);
    expect(items.map((i) => `${i.kind}-${i.id}`)).toEqual(["lesson-11", "assignment-20", "lesson-10", "quiz-30"]);
  });

  it("cùng orderIndex → học liệu trước, rồi bài tập, rồi đề; đề thiếu orderIndex coi như 0", () => {
    const m = mod("1", "Chủ đề", [lesson("10", 1)]);
    const items = buildModuleItems(m, [assignment("20", "1", 1)], [quiz("30", "1", null), quiz("31", "1", 1)]);
    expect(items.map((i) => `${i.kind}-${i.id}`)).toEqual(["quiz-30", "lesson-10", "assignment-20", "quiz-31"]);
  });

  it("moduleItemRef / moduleItemTitle khớp loại mục", () => {
    const [item] = buildModuleItems(mod("1", "C", []), [], [quiz("30", "1", 1, "Đề giữa kỳ")]);
    expect(moduleItemRef(item)).toEqual({ type: "QUIZ", id: "30" });
    expect(moduleItemTitle(item)).toBe("Đề giữa kỳ");
  });
});

describe("filterModules", () => {
  const modules = [mod("1", "Giới thiệu", [lesson("10", 1, "Cài đặt môi trường")]), mod("2", "Mảng và chuỗi"), mod("3", "Đồ thị")];
  const assignments = [assignment("20", "2", 1, "Bài tập sắp xếp")];
  const quizzes = [quiz("30", "3", 1, "Kiểm tra BFS")];

  it("không có từ khóa → giữ nguyên danh sách", () => {
    expect(filterModules(modules, "  ", assignments, quizzes)).toBe(modules);
  });

  it("khớp tên chủ đề, học liệu, bài tập hoặc đề (không phân biệt hoa thường)", () => {
    expect(filterModules(modules, "mảng", assignments, quizzes).map((m) => m.id)).toEqual(["2"]);
    expect(filterModules(modules, "CÀI ĐẶT", assignments, quizzes).map((m) => m.id)).toEqual(["1"]);
    expect(filterModules(modules, "sắp xếp", assignments, quizzes).map((m) => m.id)).toEqual(["2"]);
    expect(filterModules(modules, "bfs", assignments, quizzes).map((m) => m.id)).toEqual(["3"]);
    expect(filterModules(modules, "không có", assignments, quizzes)).toEqual([]);
  });
});
