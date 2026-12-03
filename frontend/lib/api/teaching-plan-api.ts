import { apiFetch } from "./http-client";
import type {
  TeachingPlanInput,
  TeachingPlanResponse,
  TeachingPlanApply,
  TeachingPlanDto,
  StagedPlanFile,
} from "../types/teaching-plan";

const base = (id: string) => `/courses/${id}/teaching-plan`;
/** Tải tệp chờ qua máy chủ (multipart) — dùng khi máy chủ không hỗ trợ tải thẳng (`directUpload` trả `mode: "multipart"`) */
export async function stagePlanFiles(
  courseId: string,
  clientKey: string,
  files: File[],
): Promise<StagedPlanFile[]> {
  const body = new FormData();
  files.forEach((file) => body.append("files", file));
  const result = await apiFetch<{ data: StagedPlanFile[] }>(
    `${base(courseId)}/items/${clientKey}/files`,
    { method: "POST", body, skipAuthRedirect: true },
  );
  return result.data;
}
/** NC-A8: gắn các tệp đã tải thẳng lên kho (purpose `teaching-plan-source`) vào mục làm tệp chờ */
export async function stagePlanUploads(
  courseId: string,
  clientKey: string,
  uploadIds: string[],
): Promise<StagedPlanFile[]> {
  const result = await apiFetch<{ data: StagedPlanFile[] }>(
    `${base(courseId)}/items/${clientKey}/files`,
    { method: "POST", body: JSON.stringify({ uploadIds }), skipAuthRedirect: true },
  );
  return result.data;
}
export async function deletePlanFile(courseId: string, token: string) {
  await apiFetch(`${base(courseId)}/files`, {
    method: "DELETE",
    body: JSON.stringify({ token }),
    skipAuthRedirect: true,
  });
}
export async function fetchTeachingPlan(
  courseId: string,
  signal?: AbortSignal,
): Promise<TeachingPlanResponse> {
  const result = await apiFetch<{ data: TeachingPlanResponse }>(
    base(courseId),
    { skipAuthRedirect: true, signal },
  );
  return result.data;
}
/**
 * NC-D1: xếp yêu cầu gợi ý lộ trình vào hàng đợi AI → 202 `{ jobId }` (gửi lại cùng nội dung khi việc còn chạy → cùng jobId).
 * `job.result` có kiểu `TeachingPlanProvenance`. Trả nguyên phản hồi để `useStoredAiJob` / `runJob` xử lý.
 */
export function requestTeachingPlanSuggestion(
  courseId: string,
  input: TeachingPlanInput,
  refresh = false,
): Promise<unknown> {
  return apiFetch<unknown>(
    `${base(courseId)}/suggest${refresh ? "?refresh=true" : ""}`,
    { method: "POST", body: JSON.stringify(input), skipAuthRedirect: true },
  );
}
export async function applyTeachingPlan(
  courseId: string,
  payload: TeachingPlanApply,
): Promise<{ plan: TeachingPlanDto; replayed: boolean }> {
  const result = await apiFetch<{
    data: { plan: TeachingPlanDto; replayed: boolean };
  }>(`${base(courseId)}/apply`, {
    method: "POST",
    body: JSON.stringify(payload),
    skipAuthRedirect: true,
  });
  return result.data;
}
