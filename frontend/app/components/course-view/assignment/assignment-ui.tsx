"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Download, Eye, FileText, Loader2, XCircle } from "lucide-react";
import type { SubmissionDto, SubmissionFileDto } from "@/lib/types/submission";
import { triggerResourceDownload } from "@/lib/api/resource-api";
import { submissionStateLabel, type SubmissionStateTone } from "@/lib/assignment-utils";
import { fileTypeLabel } from "@/lib/lesson-types";
import { formatFileSize } from "@/lib/format-number";
import { toast } from "@/components/ui/Toast";
import { cn } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import { useI18n } from "@/lib/i18n";

/** NC-C3: các mảnh giao diện dùng chung của trang bài tập (tách từ AssignmentView) */

const TONE_BADGE: Record<SubmissionStateTone, string> = {
  neutral: "bg-slate-100 text-slate-600 border-line",
  success: "bg-success-soft text-success border-emerald-200",
  warning: "bg-warning-soft text-amber-800 border-amber-200",
  danger: "bg-danger-soft text-danger border-red-200",
  info: "bg-sky-50 text-sky-700 border-sky-200",
};

export const REMAIN_TONE: Record<"neutral" | "success" | "warning" | "danger", string> = {
  neutral: "text-slate-800",
  success: "text-success",
  warning: "text-amber-700",
  danger: "text-danger",
};

export function Card({
  title,
  icon: Icon,
  children,
  className = "",
  aside,
  centerTitle,
}: {
  title?: string;
  icon?: typeof FileText;
  children: React.ReactNode;
  className?: string;
  aside?: React.ReactNode;
  centerTitle?: boolean;
}) {
  return (
    <section className={cn("rounded-2xl border border-line bg-white shadow-xs", className)}>
      {title && (
        <h2
          className={cn(
            "flex items-center gap-2 border-b border-slate-100 px-5 py-3.5 text-[14px] font-bold text-slate-800",
            centerTitle && "justify-center",
          )}
        >
          {Icon && <Icon className="h-4 w-4 text-brand" aria-hidden />}
          {title}
          {aside && <span className="ml-auto">{aside}</span>}
        </h2>
      )}
      {children}
    </section>
  );
}

export function InfoRow({ icon: Icon, label, value }: { icon: typeof FileText; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-5 py-2.5">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      <span className="w-28 shrink-0 text-[13px] text-muted">{label}</span>
      <span className="min-w-0 flex-1 text-pretty break-words text-[13.5px] font-medium tabular-nums text-slate-800">{value}</span>
    </div>
  );
}

export function StatusRow({ label, children, highlight }: { label: string; children: React.ReactNode; highlight?: boolean }) {
  return (
    <div className={cn("grid gap-1 px-5 py-3 sm:grid-cols-[200px_1fr] sm:gap-6", highlight && "bg-amber-50/60")}>
      <span className="text-[13px] font-semibold text-slate-600">{label}</span>
      <div className="min-w-0 text-[13.5px] text-slate-800">{children}</div>
    </div>
  );
}

export function StateBadge({
  submission,
  isPastDue,
  fixed,
}: {
  submission: SubmissionDto | null | undefined;
  isPastDue?: boolean;
  fixed?: boolean;
}) {
  const s = submissionStateLabel(submission, { isPastDue: Boolean(isPastDue) });
  const Icon =
    s.tone === "success" || s.tone === "info" ? CheckCircle2 : s.tone === "warning" ? AlertTriangle : s.tone === "danger" ? XCircle : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[12px] font-semibold",
        TONE_BADGE[s.tone],
        fixed && "w-[148px] justify-center",
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {s.label}
    </span>
  );
}

export function SubmissionFileRow({ file, onPreview }: { file: SubmissionFileDto; onPreview: (f: SubmissionFileDto) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-slate-50/70 px-3.5 py-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-brand ring-1 ring-slate-200">
        <FileText className="h-4.5 w-4.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onPreview(file)}
          className="block max-w-full truncate text-left text-[13.5px] font-semibold text-brand hover:underline"
        >
          {file.fileName}
        </button>
        <span className="text-[11.5px] text-muted">
          {fileTypeLabel(file.fileName, file.mimeType)} · {formatFileSize(file.fileSizeBytes)}
        </span>
      </span>
      <button
        type="button"
        onClick={() => onPreview(file)}
        title={t("assignmentView.previewTitle")}
        aria-label={t("assignmentView.previewTitle")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
      >
        <Eye className="h-4 w-4" aria-hidden />
      </button>
      <button
        type="button"
        onClick={async () => {
          setBusy(true);
          await triggerResourceDownload(file.id, file.fileName).catch(() =>
            toast.error(t("assignmentView.downloadErrorTitle"), t("assignmentView.tryLater")),
          );
          setBusy(false);
        }}
        title={t("assignmentView.downloadTitle")}
        aria-label={t("assignmentView.downloadTitle")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
      </button>
    </div>
  );
}

export function OnlineTextPreview({ html }: { html: string }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <div className={cn("rounded-xl border border-line bg-white px-4 py-3", !expanded && "max-h-40 overflow-hidden")}>
        <RichContent html={html} className="!text-[13.5px]" />
      </div>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="mt-1.5 text-[12.5px] font-semibold text-brand hover:underline"
      >
        {expanded ? t("assignmentView.collapse") : t("assignmentView.expandFull")}
      </button>
    </div>
  );
}

export function StatTile({ label, value, tone }: { label: string; value: number; tone: "slate" | "emerald" | "amber" | "red" | "sky" }) {
  const cls = {
    slate: "bg-slate-50 text-slate-700",
    emerald: "bg-success-soft text-success",
    amber: "bg-warning-soft text-amber-700",
    red: "bg-danger-soft text-danger",
    sky: "bg-sky-50 text-sky-700",
  }[tone];
  return (
    <div className={cn("rounded-xl px-4 py-3 text-center", cls)}>
      <p className="text-[22px] font-extrabold leading-none">{value}</p>
      <p className="mt-1 text-[12px] font-medium opacity-80">{label}</p>
    </div>
  );
}
