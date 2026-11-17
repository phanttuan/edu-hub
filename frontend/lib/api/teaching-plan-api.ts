import { apiFetch } from "./http-client";
import type {
  TeachingPlanInput,
  TeachingPlanResponse,
  TeachingPlanProvenance,
  TeachingPlanApply,
  TeachingPlanDto,
} from "../types/teaching-plan";

const base = (id: string) => `/courses/${id}/teaching-plan`;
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
): Promise<TeachingPlanProvenance> {
  const result = await apiFetch<{ data: TeachingPlanProvenance }>(
    `${base(courseId)}/suggest`,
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
