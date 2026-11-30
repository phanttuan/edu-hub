"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { fetchAiQuota } from "@/lib/api/ai-api";
import { queryKeys } from "@/lib/query/keys";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/components/ui";

/**
 * Số lượt AI còn lại hôm nay của giáo viên (NC-D4) — đặt cạnh các nút AI.
 * Sau mỗi lần dùng AI, gọi `refreshAiQuota(queryClient)` (hoặc hook `useRefreshAiQuota`) để cập nhật.
 * Lỗi tải hạn mức → không hiển thị gì (không chặn tính năng AI).
 */
export function AiQuotaBadge({ className }: { className?: string }) {
  const { t, intlLocale } = useI18n();
  const { data } = useQuery({
    queryKey: queryKeys.ai.quota(),
    queryFn: ({ signal }) => fetchAiQuota(signal),
    staleTime: 15_000,
    retry: false,
  });
  if (!data) return null;

  const resetTime = new Date(data.resetsAt).toLocaleTimeString(intlLocale, {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  });
  const unlimited = data.limit === null || data.remaining === null;
  const exhausted = !unlimited && (data.remaining ?? 0) <= 0;
  const label = unlimited
    ? t("aiQuota.unlimited")
    : exhausted
      ? t("aiQuota.exhausted", { time: resetTime })
      : t("aiQuota.remaining", { remaining: data.remaining, limit: data.limit });

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        exhausted ? "bg-danger-soft text-danger-hover" : "bg-ai/10 text-ai",
        className,
      )}
      title={t("aiQuota.tooltip")}
      aria-live="polite"
    >
      <Sparkles className="h-3 w-3" aria-hidden="true" />
      {label}
    </span>
  );
}

/** Làm mới số lượt AI sau khi dùng một tính năng AI (thành công hay thất bại) */
export function useRefreshAiQuota(): () => void {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.ai.quota() });
  };
}
