import { apiFetch } from "./http-client";
import type {
  TeachingPlanInput,
  TeachingPlanResponse,
  TeachingPlanProvenance,
  TeachingPlanApply,
  TeachingPlanDto,
  StagedPlanFile,
} from "../types/teaching-plan";

const base = (id: string) => `/courses/${id}/teaching-plan`;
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
export async function deletePlanFile(courseId: string, token: string) {
  await apiFetch(`${base(courseId)}/files`, {
    method: "DELETE",
    body: JSON.stringify({ token }),
    skipAuthRedirect: true,
  });
}
export async function fetchTeachingPlan(
  courseId: string,
): Promise<TeachingPlanResponse> {
  const result = await apiFetch<{ data: TeachingPlanResponse }>(
    base(courseId),
    { skipAuthRedirect: true },
  );
  return result.data;
}
export async function suggestTeachingPlan(
  courseId: string,
  input: TeachingPlanInput,
  refresh = false,
): Promise<TeachingPlanProvenance> {
  const result = await apiFetch<{ data: TeachingPlanProvenance }>(
    `${base(courseId)}/suggest${refresh ? "?refresh=true" : ""}`,
    { method: "POST", body: JSON.stringify(input), skipAuthRedirect: true },
  );
  return result.data;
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
