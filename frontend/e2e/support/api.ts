import fs from "node:fs";
import { expect, request, type APIRequestContext, type APIResponse } from "@playwright/test";
import { API_URL, MAIN_COURSE, storageStatePath, type Role } from "./accounts";

/**
 * Tạo dữ liệu kiểm thử qua API (nhanh, không phụ thuộc giao diện) với phiên của vai trò lấy từ storageState.
 * Cookie phiên là cookie host `localhost` (không phân biệt cổng) nên dùng được cho cả API ở cổng khác.
 */

interface StoredCookie {
  name: string;
  value: string;
  expires: number;
}

/** Access token (15 phút) đã / sắp hết hạn → làm mới bằng refresh token rồi ghi lại storageState */
function accessTokenStale(file: string): boolean {
  try {
    const state = JSON.parse(fs.readFileSync(file, "utf8")) as { cookies: StoredCookie[] };
    const token = state.cookies.find((c) => c.name === "auth_token");
    if (!token) return true;
    const payload = JSON.parse(Buffer.from(token.value.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: number };
    return typeof payload.exp !== "number" || payload.exp * 1000 < Date.now() + 60_000;
  } catch {
    return true;
  }
}

export async function apiAs(role: Role): Promise<APIRequestContext> {
  const file = storageStatePath(role);
  const ctx = await request.newContext({ baseURL: `${API_URL}/`, storageState: file });
  if (accessTokenStale(file)) {
    // Refresh token xoay vòng: phải lưu lại cookie mới, nếu không phiên trong storageState sẽ bị coi là dùng lại token cũ
    const res = await ctx.post("auth/refresh");
    expect(res.ok(), `Làm mới phiên ${role}: ${res.status()}`).toBeTruthy();
    await ctx.storageState({ path: file });
  }
  return ctx;
}

/** Đọc `data` từ phản hồi chuẩn `{ success, data }`, báo lỗi rõ ràng khi API trả lỗi */
export async function dataOf<T>(res: APIResponse, what: string): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as { data?: T; message?: string };
  expect(res.ok(), `${what}: HTTP ${res.status()} ${body.message ?? ""}`).toBeTruthy();
  return body.data as T;
}

export interface CourseRef {
  id: string;
  courseCode: string;
  name: string;
}

export async function findCourse(api: APIRequestContext, code = MAIN_COURSE.code): Promise<CourseRef> {
  const page = await dataOf<{ items: CourseRef[] }>(await api.get("courses", { params: { search: code } }), "Tìm khóa học");
  const course = page.items.find((c) => c.courseCode === code);
  expect(course, `Không thấy khóa học ${code}`).toBeTruthy();
  return course!;
}

interface ModuleRef {
  id: string;
  title: string;
}

export async function findModule(api: APIRequestContext, courseId: string, titlePrefix: string): Promise<ModuleRef> {
  const content = await dataOf<{ modules: ModuleRef[] }>(await api.get(`courses/${courseId}/content`), "Nội dung khóa học");
  const mod = content.modules.find((m) => m.title.startsWith(titlePrefix));
  expect(mod, `Không thấy chủ đề "${titlePrefix}"`).toBeTruthy();
  return mod!;
}

const hoursFromNow = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();

/** Bài tập đang mở, chỉ nhận bài làm văn bản (CI không có kho tệp Cloudinary), đã xuất bản */
export async function createOpenAssignment(api: APIRequestContext, courseId: string, moduleId: string, title: string) {
  const created = await dataOf<{ id: string }>(
    await api.post(`courses/${courseId}/assignments`, {
      data: {
        moduleId,
        title,
        description: "<p>Bài tập tạo tự động cho kiểm thử đầu-cuối.</p>",
        maxScore: 10,
        openAt: hoursFromNow(-1),
        dueAt: hoursFromNow(24 * 7),
        allowTextSubmission: true,
        allowFileSubmission: false,
        allowLateSubmission: true,
      },
    }),
    "Tạo bài tập",
  );
  await dataOf(await api.post(`courses/${courseId}/assignments/${created.id}/publish`), "Xuất bản bài tập");
  return created;
}

interface BankQuestion {
  id: string;
  content: string;
  choices: { content: string; isCorrect: boolean }[];
}

/** Câu hỏi một đáp án trong ngân hàng của giáo viên (seed tạo bộ "Seed · WEBNC26A") */
export async function findBankQuestion(api: APIRequestContext, search: string): Promise<BankQuestion> {
  const page = await dataOf<{ items: BankQuestion[] }>(
    await api.get("question-bank", { params: { search, status: "ACTIVE", limit: 20 } }),
    "Tìm câu hỏi",
  );
  const q = page.items.find((i) => i.content === search) ?? page.items[0];
  expect(q, `Không thấy câu hỏi "${search}"`).toBeTruthy();
  return q!;
}

/** Đề kiểm tra 1 lượt, không giới hạn thời gian, hiện đáp án sau lượt cuối, đã xuất bản */
export async function createOpenQuiz(
  api: APIRequestContext,
  courseId: string,
  moduleId: string,
  title: string,
  questionIds: string[],
) {
  const created = await dataOf<{ id: string }>(
    await api.post(`courses/${courseId}/quizzes`, {
      data: {
        moduleId,
        title,
        instructions: "<p>Đề tạo tự động cho kiểm thử đầu-cuối.</p>",
        openAt: hoursFromNow(-1),
        dueAt: hoursFromNow(24 * 7),
        maxAttempts: 1,
        answerReview: "AFTER_LAST_ATTEMPT",
        shuffleQuestions: false,
        shuffleChoices: false,
      },
    }),
    "Tạo đề kiểm tra",
  );
  for (const questionId of questionIds) {
    await dataOf(await api.post(`courses/${courseId}/quizzes/${created.id}/questions`, { data: { questionId } }), "Thêm câu hỏi");
  }
  await dataOf(await api.post(`courses/${courseId}/quizzes/${created.id}/publish`), "Xuất bản đề");
  return created;
}

/** Học viên nộp bài làm văn bản qua API (multipart giống form nộp bài) */
export async function submitTextAsStudent(api: APIRequestContext, courseId: string, assignmentId: string, html: string) {
  return dataOf<{ id: string }>(
    await api.put(`courses/${courseId}/assignments/${assignmentId}/submission`, { multipart: { content: html } }),
    "Nộp bài",
  );
}

/** Mã chạy duy nhất để tên dữ liệu không trùng giữa các lần chạy trên cùng DB */
export const runId = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`.toUpperCase();
