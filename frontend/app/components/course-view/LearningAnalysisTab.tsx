"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, BarChart3, ClipboardList, ListChecks, Sparkles, Users } from "lucide-react";
import { Button } from "@/components/ui";
import { JobProgress } from "@/components/ui/JobProgress";
import { toast } from "@/components/ui/Toast";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { queryKeys } from "@/lib/query/keys";
import { getIntlLocale, translate, useI18n } from "@/lib/i18n";
import LearningMembers, { type LearningMember, type LearningMemberFilter } from "./LearningMembers";
import LearningFollowUps, { type LearningFinding } from "./LearningFollowUps";
import LearningAiText from "./LearningAiText";
import { aiJobStorageKey } from "./ai-job/ai-job-storage";
import { describeAiError } from "./ai-job/ai-errors";
import { useStoredAiJob } from "./ai-job/use-stored-ai-job";
import LearningTopicBreakdown from "./learning-analysis/LearningTopicBreakdown";
import {
  evidenceKey,
  fetchLearningReport,
  processingNotice,
  reportError,
  requestLearningInterpretation,
  type LearningReport,
} from "./learning-analysis/learning-report";

const panel = "rounded-2xl border border-line bg-white shadow-xs";
/** Khoảng hỏi lại khi báo cáo đang được máy chủ xử lý */
const PROCESSING_POLL_MS = 2500;

export default function LearningAnalysisTab({ courseId, onOpenModule }: {
  courseId: string;
  onOpenModule: (moduleId: string, href: string) => void;
}) {
  const { t, locale, intlLocale } = useI18n();
  const percent = useMemo(() => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }), [intlLocale]);
  const sentences = useMemo(
    () => (typeof Intl.Segmenter === "function" ? new Intl.Segmenter(locale, { granularity: "sentence" }) : null),
    [locale],
  );
  const ratio = (numerator: number, denominator: number) =>
    denominator ? `${numerator}/${denominator} · ${percent.format((100 * numerator) / denominator)}%` : t("learningAnalysis.noData");

  const queryClient = useQueryClient();
  const reportKey = queryKeys.ai.learningAnalysis(courseId);
  const [busy, setBusy] = useState(false);
  const refreshing = useRef(false);
  const [notice, setNotice] = useState("");
  const [selectedFinding, setSelectedFinding] = useState<LearningFinding | null>(null);
  const [actionError, setActionError] = useState("");
  const [filter, setFilter] = useState<LearningMemberFilter>(null);

  // NC-D1: diễn giải bằng AI chạy qua hàng đợi; jobId nhớ theo khóa học để quay lại trang vẫn theo dõi tiếp
  const interpretation = useStoredAiJob<LearningReport>(aiJobStorageKey("learning-analysis", courseId), {
    onSuccess: (next) => {
      if (next?.snapshot) queryClient.setQueryData(reportKey, next);
      void queryClient.invalidateQueries({ queryKey: reportKey });
    },
    onFailure: ({ message, cancelled }) => {
      if (cancelled) setNotice(translate("learningAnalysis.interpretCancelled"));
      else setActionError(message);
    },
  });
  const aiRunning = interpretation.running;

  // NC-C4: báo cáo qua useQuery; máy chủ đang xử lý → hỏi lại định kỳ (dừng khi lỗi hoặc đang tự làm mới)
  const reportQuery = useQuery({
    queryKey: reportKey,
    queryFn: ({ signal }) => fetchLearningReport(courseId, signal),
    refetchInterval: (query) =>
      query.state.data?.processing && !query.state.error && !refreshing.current ? PROCESSING_POLL_MS : false,
  });
  const report = reportQuery.data ?? null;
  const error = actionError || (reportQuery.error ? reportError(reportQuery.error) : "");
  const processing = !!report?.processing && !reportQuery.error;

  // Báo cáo đang xử lý vừa đổi → báo dữ liệu lớp mới / phân tích chưa xong (điều chỉnh state khi vẽ, không cần effect)
  const [seenReport, setSeenReport] = useState<LearningReport | null>(null);
  if (report !== seenReport) {
    setSeenReport(report);
    const kind = report ? processingNotice(seenReport, report) : "";
    if (kind === "newData") setNotice(translate("learningAnalysis.newClassDataNotice"));
    else if (kind === "incomplete") setNotice(translate("learningAnalysis.analysisIncompleteNotice"));
  }

  async function refresh() {
    if (refreshing.current || aiRunning) return;
    refreshing.current = true;
    setBusy(true);
    setActionError("");
    setNotice("");
    try {
      const next = await queryClient.fetchQuery({
        queryKey: reportKey,
        queryFn: ({ signal }) => fetchLearningReport(courseId, signal),
        staleTime: 0,
      });
      if (next.interpretation && next.completedAt) {
        setNotice(
          translate("learningAnalysis.unchangedSinceNotice", {
            time: new Date(next.completedAt).toLocaleString(getIntlLocale()),
          }),
        );
      } else if (next.snapshot.hasEvidence && !next.processing) {
        await interpretation.start(() => requestLearningInterpretation(courseId));
      }
    } catch (failure) {
      const info = describeAiError(failure, translate("learningAnalysis.loadReportFailed"));
      if (info.kind === "quota") toast.error(info.message);
      else if (info.kind === "conflict") toast.warning(info.message);
      if (info.kind !== "cancelled") setActionError(info.kind === "quota" || info.kind === "conflict" ? info.message : reportError(failure));
    } finally {
      refreshing.current = false;
      setBusy(false);
    }
  }

  const snapshot = report?.snapshot;
  const modules = snapshot?.modules.map(({ id, title }) => {
    const href = `/teacher/content/courses/${courseId}#module-section-${id}`;
    return {
      title, href,
      open(event: React.MouseEvent<HTMLAnchorElement>) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpenModule(id, href);
      },
    };
  }) ?? [];
  const members = report?.members ?? [];
  const activities = snapshot?.modules.flatMap((module) => module.activities) ?? [];
  const evidence = new Map(activities.map((activity) => [evidenceKey(activity), activity]));
  const selected = report?.findings.find(({ key }) => key === selectedFinding?.key) ?? null;
  const otherSuggestions = report?.interpretation?.priorities.filter(
    ({ evidenceId }) => !report.findings.some(({ key }) => key === evidenceId),
  ) ?? [];
  const summary = report?.interpretation?.summary.trim();
  const observations = summary
    ? sentences ? Array.from(sentences.segment(summary), ({ segment }) => segment.trim()).filter(Boolean) : [summary]
    : [];
  const selectedValues = new Map(selected?.members.map(({ id, value }) => [id, value]));
  const support = members.filter((row) => row.supportReasons.length || row.missed.length);
  const onTrack = members.filter((row) => row.hasAnalysisScore && !row.supportReasons.length && !row.missed.length);
  const metrics: {
    key: Exclude<LearningMemberFilter, null>;
    label: string;
    icon: typeof Users;
    tone: string;
    rows: LearningMember[];
    value?: string;
    detail?: string;
  }[] = [
    {
      key: "ON_TRACK",
      label: t("learningAnalysis.metricOnTrack"),
      icon: Users,
      tone: "bg-emerald-50 text-emerald-800",
      rows: onTrack,
      value: members.length ? ratio(onTrack.length, members.length) : t("learningAnalysis.zeroStudents"),
      detail: t("learningAnalysis.insufficientEvalDetail", { count: members.length - onTrack.length - support.length }),
    },
    { key: "NEEDS_SUPPORT", label: t("learningAnalysis.metricNeedsSupport"), icon: BarChart3, tone: "bg-rose-50 text-rose-800", rows: support },
    { key: "OVERDUE", label: t("learningAnalysis.metricOverdue"), icon: ClipboardList, tone: "bg-amber-50 text-amber-800", rows: members.filter((row) => row.missed.length) },
    {
      key: "PENDING",
      label: t("learningAnalysis.metricPending"),
      icon: ListChecks,
      tone: "bg-indigo-50 text-indigo-800",
      rows: members.filter((row) => row.pending.length),
      value: t("learningAnalysis.pendingItemsValue", { count: members.reduce((total, row) => total + row.pending.length, 0) }),
    },
  ];
  const activeMetric = metrics.find(({ key }) => key === filter);
  const health = {
    OK: { label: t("learningAnalysis.healthOkLabel"), tone: "bg-emerald-100 text-emerald-900", reason: t("learningAnalysis.healthOkReason") },
    ATTENTION: { label: t("learningAnalysis.healthAttentionLabel"), tone: "bg-amber-100 text-amber-900", reason: t("learningAnalysis.healthAttentionReason") },
    SERIOUS: { label: t("learningAnalysis.healthSeriousLabel"), tone: "bg-rose-100 text-rose-900", reason: t("learningAnalysis.healthSeriousReason") },
    UNKNOWN: { label: t("learningAnalysis.healthUnknownLabel"), tone: "bg-slate-100 text-slate-700", reason: t("learningAnalysis.healthUnknownReason") },
  }[report?.health ?? "UNKNOWN"];

  return (
    <div className="space-y-5">
      <section className={`${panel} overflow-hidden`}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line bg-linear-to-br from-slate-50 via-white to-blue-50 p-5 sm:p-6">
          <div className="min-w-0 flex-1 basis-72 space-y-3">
            {report && (
              <>
                <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${health.tone}`}>
                    <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                    {health.label}
                  </span>
                  <span>{t("learningAnalysis.supportCountLine", { support: support.length, total: members.length })}</span>
                  {report.completedAt && (
                    <time className="text-xs text-slate-500" dateTime={report.completedAt}>
                      {t("learningAnalysis.aiTimeSuffix", {
                        time: new Date(report.completedAt).toLocaleString(intlLocale, { dateStyle: "short", timeStyle: "short" }),
                      })}
                    </time>
                  )}
                </p>
                <h2 className="text-xl font-bold tracking-tight text-slate-950">
                  {report.findings[0]
                    ? t("learningAnalysis.topFindingHeadline", {
                        title: report.findings[0].title,
                        count: report.findings[0].affected,
                        classWide: report.findings[0].classWide ? t("learningAnalysis.nearClassWideSuffix") : "",
                      })
                    : health.reason}
                </h2>
              </>
            )}
            {!report && <h2 className="text-xl font-bold text-slate-950">{t("learningAnalysis.defaultHeadline")}</h2>}
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <Button
              variant="ai"
              icon={Sparkles}
              loading={busy || aiRunning}
              onClick={() => void refresh()}
              disabled={busy || aiRunning || processing || (!report && !error)}
            >
              {t("learningAnalysis.refreshAnalyzeBtn")}
            </Button>
            <AiQuotaBadge />
          </div>
        </div>
        {aiRunning && (
          <JobProgress
            className="mx-3 mt-4 sm:mx-5"
            status={interpretation.job.status}
            progress={interpretation.job.progress}
            error={interpretation.job.error}
            label={t("learningAnalysis.interpretJobLabel")}
            cancelling={interpretation.job.cancelling}
            onCancel={() => void interpretation.job.cancel().catch((err) => toast.fromError(err, t("jobs.cancelFailed")))}
          />
        )}
        {observations.length > 0 && (
          <section className="mx-3 mt-4 overflow-hidden rounded-xl border border-blue-100 bg-white sm:mx-5">
            <h3 className="flex items-center gap-2.5 bg-blue-50/60 px-4 py-3 text-sm font-semibold text-slate-900">
              <Sparkles size={17} aria-hidden="true" className="text-brand" /> {t("learningAnalysis.aiObservationsHeading")}
            </h3>
            <ul className="space-y-2.5 px-4 py-4 text-sm leading-relaxed text-slate-700 sm:px-5">
              {observations.map((observation, index) => (
                <li key={index} className="flex items-baseline gap-2.5">
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand/60" />
                  <span className="min-w-0"><LearningAiText text={observation} modules={modules} /></span>
                </li>
              ))}
            </ul>
            {otherSuggestions.length > 0 && (
              <div className="grid gap-3 border-t border-blue-100 bg-blue-50/40 p-4 md:grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
                {otherSuggestions.map((suggestion) => (
                  <article key={suggestion.evidenceId} className="min-w-0 space-y-2 rounded-lg border border-blue-100 bg-white p-3 text-sm leading-relaxed text-slate-700">
                    {evidence.has(suggestion.evidenceId) && (
                      <p className="text-xs font-medium text-brand">{evidence.get(suggestion.evidenceId)?.title}</p>
                    )}
                    <h4 className="font-semibold text-slate-900"><LearningAiText text={suggestion.finding} modules={modules} /></h4>
                    <p><LearningAiText text={suggestion.reason} modules={modules} /></p>
                    <p><strong>{t("learningAnalysis.recommendedActionLabel")}</strong> · <LearningAiText text={suggestion.action} modules={modules} /></p>
                    <p><strong>{t("learningAnalysis.howToTrackLabel")}</strong> · <LearningAiText text={suggestion.measure} modules={modules} /></p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        <div aria-live="polite" className="space-y-2 px-5 text-sm text-slate-600 not-empty:pt-4 sm:px-6">
          {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-red-800">{error}</p>}
          {notice && <p>{notice}</p>}
          {!report && !error && <p>{t("learningAnalysis.loadingData")}</p>}
          {(busy || processing) && !aiRunning && <p>{t("learningAnalysis.updatingAnalyzing")}</p>}
        </div>
        {report && (
          <div className="grid grid-cols-2 gap-2 p-3 sm:gap-3 sm:p-5 lg:grid-cols-4">
            {metrics.map(({ key, label, icon: Icon, tone, rows, value, detail }) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                className="group flex min-w-0 flex-col items-start gap-2 rounded-xl border border-line p-3 text-left hover:border-brand/50 aria-pressed:border-brand aria-pressed:bg-brand-soft sm:p-4"
                onClick={() => {
                  setSelectedFinding(null);
                  setFilter(filter === key ? null : key);
                  document.getElementById("learning-member-results")?.scrollIntoView({ block: "start" });
                }}
              >
                <span className="flex w-full items-center gap-2 text-xs font-semibold text-slate-700 sm:text-sm">
                  <span className={`shrink-0 rounded-lg p-1.5 ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                  {label}
                  <ArrowRight size={15} aria-hidden="true" className="ml-auto shrink-0 text-slate-400 group-hover:text-brand" />
                </span>
                <span className="text-lg font-bold tabular-nums text-slate-950 sm:text-xl">
                  {value ?? t("learningAnalysis.studentsCountValue", { count: rows.length })}
                </span>
                {detail && <span className="text-xs text-slate-600">{detail}</span>}
              </button>
            ))}
          </div>
        )}
      </section>

      {report && (
        <LearningFollowUps
          courseId={courseId}
          findings={report.findings}
          limited={report.limitedFindings}
          modules={modules}
          evidence={evidence}
          selected={selected}
          onSelect={(finding) => {
            setFilter(null);
            setSelectedFinding(finding);
          }}
          suggestions={report.interpretation?.priorities ?? []}
        >
          <div id="learning-member-results" className="scroll-mt-24 space-y-3">
            {(selected || activeMetric) && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <strong>{selected?.title ?? activeMetric?.label}</strong>
                <button
                  type="button"
                  className="font-semibold text-brand underline"
                  onClick={() => {
                    setSelectedFinding(null);
                    setFilter(null);
                  }}
                >
                  {t("learningAnalysis.showWholeClassBtn")}
                </button>
              </div>
            )}
            <LearningMembers
              key={selected?.key ?? filter ?? "all"}
              courseId={courseId}
              members={selected ? members.filter(({ id }) => selectedValues.has(id)) : activeMetric?.rows ?? members}
              modules={report.snapshot.modules}
              filter={filter}
              baseline={selected ? { values: selectedValues, submission: selected.criterion.kind === "submission" } : undefined}
            />
          </div>
        </LearningFollowUps>
      )}


      {snapshot && snapshot.modules.length > 0 && <LearningTopicBreakdown snapshot={snapshot} />}
    </div>
  );
}
