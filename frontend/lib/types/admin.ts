import type { UserProfile } from "./user";
export interface AdminUser extends UserProfile {
  updatedAt: string;
  /** Lý do khóa (hiển thị cho người dùng ở màn đăng nhập) */
  lockReason?: string | null;
  mustChangePassword?: boolean;
}
export interface AdminPage<T> {
  items: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface AdminAuditLog {
  id: string;
  occurredAt: string;
  actor: { id: string; fullName: string; email: string } | null;
  actorType: "USER" | "SYSTEM";
  action: string;
  entityType: string;
  entityId: string;
  beforeData: unknown;
  afterData: unknown;
  requestId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
}

export type AdminAiFeature = "AI_1" | "AI_3" | "GV_1" | "GV_2";
export type AdminAiStatus = "STARTED" | "SUCCESS" | "FAILED" | "REJECTED" | "INTERRUPTED";

export interface AdminAiUsageSummary {
  total: number;
  succeeded: number;
  failed: number;
  rejected: number;
  interrupted: number;
  successRate: number;
  avgDurationMs: number;
  totalInputTokens: number;
  totalOutputTokens: number;
}

export interface AdminAiFeatureStat {
  feature: AdminAiFeature;
  total: number;
  succeeded: number;
  failed: number;
  avgDurationMs: number;
  inputTokens: number;
  outputTokens: number;
}

export interface AdminAiModelStat {
  provider: string;
  model: string;
  total: number;
  avgDurationMs: number;
  inputTokens: number;
  outputTokens: number;
}

export interface AdminAiRequestLog {
  id: string;
  feature: AdminAiFeature;
  provider: string;
  model: string;
  resolvedModel: string | null;
  promptVersion: string;
  status: AdminAiStatus;
  errorCode: string | null;
  attemptCount: number;
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  createdAt: string;
  finishedAt: string | null;
  user: { id: string; fullName: string; email: string } | null;
}

export interface AdminAiUsageResponse {
  days: number;
  summary: AdminAiUsageSummary;
  byFeature: AdminAiFeatureStat[];
  byModel: AdminAiModelStat[];
  logs: AdminPage<AdminAiRequestLog>;
}
