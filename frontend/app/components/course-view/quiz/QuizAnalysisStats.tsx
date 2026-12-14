"use client";

import { useId, useState } from "react";
import { BarChart3, ShieldCheck } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatNumber, formatPercent } from "@/lib/format-number";
import { STAT_TONE_CLASS, buildHistogram, reliabilityTone } from "@/lib/quiz-analysis-utils";
import type { QuizReliability, ScoreBin } from "@/lib/types/quiz-analysis";
import { cn } from "@/components/ui";

/**
 * NC-B18: thẻ độ tin cậy của đề (KR-20 / Cronbach's alpha) kèm diễn giải của máy chủ.
 * `reliability` null (chưa đủ lượt) → không hiển thị; `value` null → báo chưa tính được.
 */
export function ReliabilityCard({ reliability }: { reliability: QuizReliability }) {
  const { t } = useI18n();
  const tone = reliabilityTone(reliability.level);
  const method = reliability.method === "KR20" ? t("quizAnalysis.reliabilityKr20") : t("quizAnalysis.reliabilityAlpha");
  return (
    <section aria-labelledby="quiz-reliability-heading" className="rounded-card border border-line bg-white px-5 py-4 shadow-xs">
      <h2 id="quiz-reliability-heading" className="flex items-center gap-2 text-[14px] font-bold text-slate-900">
        <ShieldCheck className="h-4 w-4 text-brand" aria-hidden /> {t("quizAnalysis.reliabilityHeading")}
      </h2>
      <p className="mt-0.5 text-[12.5px] text-muted">
        {t("quizAnalysis.reliabilityMethod", { method, count: reliability.itemCount })}
      </p>
      {reliability.value === null ? (
        <p className="mt-3 text-[13px] text-slate-600">{t("quizAnalysis.reliabilityUnavailable")}</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-[30px] font-extrabold leading-none tracking-tight text-slate-900 tabular-nums">
            {formatNumber(reliability.value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </span>
          {reliability.level && (
            <span className={cn("rounded-md px-2 py-0.5 text-[12px] font-semibold ring-1 ring-inset", STAT_TONE_CLASS[tone])}>
              {t(`quizAnalysis.reliabilityLevel_${reliability.level}`)}
            </span>
          )}
        </div>
      )}
      {/* Nhận xét do máy chủ viết bằng tiếng Việt → dịch theo mức độ; không có mức thì giữ nguyên câu của máy chủ */}
      {(reliability.level || reliability.note) && (
        <p className="mt-2 text-[13px] leading-relaxed text-slate-700">
          {reliability.level ? t(`quizAnalysis.reliabilityNote_${reliability.level}`) : reliability.note}
        </p>
      )}
      <p className="mt-2 text-[12px] text-muted">{t("quizAnalysis.reliabilityGuide")}</p>
    </section>
  );
}

/**
 * NC-B18: biểu đồ cột phân bố tổng điểm (Tailwind thuần, không thêm thư viện). Biểu đồ có `role="img"` + mô tả;
 * dữ liệu đầy đủ có ở bảng văn bản bật / tắt được (trình đọc màn hình đọc được cả khi bảng đang ẩn — `sr-only`).
 */
export function ScoreDistributionChart({ bins }: { bins: ScoreBin[] }) {
  const { t } = useI18n();
  const tableId = useId();
  const [showTable, setShowTable] = useState(false);
  const histogram = buildHistogram(bins);
  const top = histogram.ticks[histogram.ticks.length - 1] || 1;
  const score = (v: number) => formatNumber(v, { maximumFractionDigits: 2 });

  return (
    <section aria-labelledby="quiz-distribution-heading" className="rounded-card border border-line bg-white px-5 py-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="quiz-distribution-heading" className="flex items-center gap-2 text-[14px] font-bold text-slate-900">
          <BarChart3 className="h-4 w-4 text-brand" aria-hidden /> {t("quizAnalysis.distributionHeading")}
        </h2>
        {histogram.total > 0 && (
          <button
            type="button"
            aria-expanded={showTable}
            aria-controls={tableId}
            onClick={() => setShowTable((v) => !v)}
            className="rounded-md px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
          >
            {showTable ? t("quizAnalysis.distributionHideTable") : t("quizAnalysis.distributionShowTable")}
          </button>
        )}
      </div>

      {histogram.total === 0 ? (
        <p className="mt-3 text-[13px] text-muted">{t("quizAnalysis.distributionEmpty")}</p>
      ) : (
        <div
          role="img"
          aria-label={t("quizAnalysis.distributionAria", { total: histogram.total })}
          className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2"
        >
          {/* Trục tung: mốc số học viên */}
          <div className="relative h-40 w-6 text-right text-[11px] tabular-nums text-muted" aria-hidden>
            {histogram.ticks.map((tick) => (
              <span key={tick} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(tick / top) * 100}%` }}>
                {tick}
              </span>
            ))}
          </div>
          <div className="relative h-40 border-b border-l border-line" aria-hidden>
            {histogram.ticks.slice(1).map((tick) => (
              <div key={tick} className="absolute inset-x-0 border-t border-dashed border-slate-100" style={{ bottom: `${(tick / top) * 100}%` }} />
            ))}
            <div className="relative flex h-full items-end gap-1 px-1">
              {histogram.bars.map((bar) => (
                <div
                  key={bar.label}
                  className="group relative flex h-full min-w-0 flex-1 flex-col justify-end"
                  title={t("quizAnalysis.distributionBarTitle", {
                    range: bar.label,
                    from: score(bar.from),
                    to: score(bar.to),
                    count: bar.count,
                  })}
                >
                  <div
                    className="relative w-full rounded-t-sm bg-brand/70 transition group-hover:bg-brand"
                    style={{ height: `${bar.ratio * 100}%`, minHeight: bar.count > 0 ? 2 : 0 }}
                  >
                    {bar.count > 0 && (
                      <span className="absolute inset-x-0 -top-4 text-center text-[11px] font-semibold tabular-nums text-slate-600">
                        {bar.count}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <span aria-hidden />
          <div className="mt-1 flex gap-1 px-1 text-center text-[10.5px] leading-tight text-muted" aria-hidden>
            {histogram.bars.map((bar) => (
              <span key={bar.label} className="min-w-0 flex-1 truncate">
                {bar.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {histogram.total > 0 && (
        <div id={tableId} className={showTable ? "mt-4 overflow-x-auto" : "sr-only"}>
          <table className="w-full text-left text-[12.5px]">
            <caption className="sr-only">{t("quizAnalysis.distributionCaption")}</caption>
            <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 text-center font-semibold">{t("quizAnalysis.distributionColRange")}</th>
                <th scope="col" className="px-3 py-2 text-center font-semibold">{t("quizAnalysis.distributionColScore")}</th>
                <th scope="col" className="px-3 py-2 text-center font-semibold">{t("quizAnalysis.distributionColCount")}</th>
                <th scope="col" className="px-3 py-2 text-center font-semibold">{t("quizAnalysis.distributionColShare")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {histogram.bars.map((bar) => (
                <tr key={bar.label}>
                  <th scope="row" className="px-3 py-1.5 text-center font-medium text-slate-700">{bar.label}</th>
                  <td className="px-3 py-1.5 text-center tabular-nums text-slate-600">
                    {score(bar.from)} – {score(bar.to)}
                  </td>
                  <td className="px-3 py-1.5 text-center tabular-nums text-slate-800">{bar.count}</td>
                  <td className="px-3 py-1.5 text-center tabular-nums text-slate-600">{formatPercent(bar.share)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
