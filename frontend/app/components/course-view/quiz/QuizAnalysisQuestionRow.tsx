"use client";

import { useId } from "react";
import { Check, Sparkles } from "lucide-react";
import type { TranslateFn } from "@/lib/i18n";
import { formatNumber, formatPercent } from "@/lib/format-number";
import { STAT_TONE_CLASS, pointBiserialTone } from "@/lib/quiz-analysis-utils";
import type { ItemFlag, ItemStat } from "@/lib/types/quiz-analysis";
import { cn } from "@/components/ui";

export type FlagMeta = Record<ItemFlag, { label: string; hint: string; tone: string }>;

export function getFlagMeta(t: TranslateFn): FlagMeta {
  const danger = "bg-danger-soft text-danger ring-danger/30";
  const warning = "bg-warning-soft text-warning ring-warning/30";
  return {
    TOO_HARD: { label: t("quizAnalysis.flagTooHardLabel"), hint: t("quizAnalysis.flagTooHardHint"), tone: danger },
    TOO_EASY: { label: t("quizAnalysis.flagTooEasyLabel"), hint: t("quizAnalysis.flagTooEasyHint"), tone: "bg-slate-50 text-slate-600 ring-slate-200" },
    NEGATIVE_DISCRIMINATION: { label: t("quizAnalysis.flagNegDiscLabel"), hint: t("quizAnalysis.flagNegDiscHint"), tone: danger },
    LOW_DISCRIMINATION: { label: t("quizAnalysis.flagLowDiscLabel"), hint: t("quizAnalysis.flagLowDiscHint"), tone: warning },
    STRONG_DISTRACTOR: { label: t("quizAnalysis.flagDistractorLabel"), hint: t("quizAnalysis.flagDistractorHint"), tone: warning },
  };
}

/** Độ rộng thanh theo tỉ lệ 0..1 (chuỗi CSS, không phụ thuộc ngôn ngữ) */
const widthOf = (value: number | null) => `${Math.round((value ?? 0) * 100)}%`;
const decimal = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function difficultyTone(value: number | null) {
  if (value === null) return "bg-slate-300";
  if (value < 0.3) return "bg-danger";
  if (value > 0.9) return "bg-sky-500";
  return "bg-success";
}

export default function QuizAnalysisQuestionRow({
  stat,
  flagMeta,
  t,
  advice,
  discriminationHint,
}: {
  stat: ItemStat;
  flagMeta: FlagMeta;
  t: TranslateFn;
  advice?: string;
  discriminationHint: string;
}) {
  const pbNoteId = useId();
  const pbLevel = stat.pointBiserialLevel ?? null;
  const pbValue = stat.pointBiserial ?? null;
  const pbNote = stat.pointBiserialNote || (pbValue === null ? t("quizAnalysis.pbUnavailable") : null);

  return (
    <li className="px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[320px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-bold text-slate-600">
              {t("quizAnalysis.questionNum", { index: stat.orderIndex })}
            </span>
            {stat.flags.map((flag) => (
              <span
                key={flag}
                title={flagMeta[flag].hint}
                className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ring-1 ring-inset ${flagMeta[flag].tone}`}
              >
                {flagMeta[flag].label}
                <span className="sr-only">: {flagMeta[flag].hint}</span>
              </span>
            ))}
          </div>
          <p className="mt-2 text-[14px] font-semibold leading-relaxed text-slate-900">{stat.content}</p>
        </div>

        <dl className="flex shrink-0 flex-wrap gap-6">
          <div className="w-[120px]">
            <dt className="text-[12px] font-medium text-muted">{t("quizAnalysis.correctRateLabel")}</dt>
            <dd className="mt-0.5 text-[18px] font-extrabold leading-none text-slate-900">{formatPercent(stat.difficulty)}</dd>
            <dd className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
              <div className={`h-full rounded-full ${difficultyTone(stat.difficulty)}`} style={{ width: widthOf(stat.difficulty) }} />
            </dd>
          </div>
          <div className="w-[90px]" title={stat.discrimination === null ? discriminationHint : t("quizAnalysis.discTooltip")}>
            <dt className="text-[12px] font-medium text-muted">{t("quizAnalysis.discShortLabel")}</dt>
            <dd className={`mt-0.5 text-[18px] font-extrabold leading-none ${stat.discrimination !== null && stat.discrimination < 0 ? "text-danger" : "text-slate-900"}`}>
              {stat.discrimination === null ? "—" : decimal(stat.discrimination)}
            </dd>
          </div>
          {/* NC-B18: tương quan điểm–câu (point-biserial hiệu chỉnh) kèm nhãn mức */}
          <div className="w-[130px]" title={pbNote ?? t("quizAnalysis.pbTooltip")}>
            <dt className="text-[12px] font-medium text-muted">{t("quizAnalysis.pbShortLabel")}</dt>
            <dd
              aria-describedby={pbNote ? pbNoteId : undefined}
              className={`mt-0.5 flex items-center gap-1.5 text-[18px] font-extrabold leading-none ${pbValue !== null && pbValue < 0 ? "text-danger" : "text-slate-900"}`}
            >
              {pbValue === null ? "—" : decimal(pbValue)}
              {pbLevel && (
                <span className={cn("rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset", STAT_TONE_CLASS[pointBiserialTone(pbLevel)])}>
                  {t(`quizAnalysis.pbLevel_${pbLevel}`)}
                </span>
              )}
            </dd>
            {pbNote && (
              <dd id={pbNoteId} className="sr-only">
                {pbNote}
              </dd>
            )}
          </div>
        </dl>
      </div>

      <ul className="mt-3 grid gap-1.5 lg:grid-cols-2">
        {stat.choices.map((choice, index) => {
          const misleading = choice.id === stat.topDistractorId && stat.flags.includes("STRONG_DISTRACTOR");
          const fill = choice.isCorrect ? "bg-success-soft" : misleading ? "bg-warning-soft" : "bg-slate-100";
          return (
            <li key={choice.id} className="relative flex min-h-9 items-center gap-2.5 overflow-hidden rounded-lg bg-slate-50 px-3 py-1.5 text-[13.5px]">
              <div className={`absolute inset-y-0 left-0 ${fill}`} style={{ width: widthOf(choice.share) }} aria-hidden />
              <span
                className={`relative grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                  choice.isCorrect ? "bg-success text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"
                }`}
              >
                {choice.isCorrect ? (
                  <>
                    <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                    <span className="sr-only">{t("quizAnalysis.correctChoiceSr")}</span>
                  </>
                ) : (
                  String.fromCharCode(65 + index)
                )}
              </span>
              <span className={`relative min-w-0 flex-1 ${choice.isCorrect ? "font-medium text-slate-900" : "text-slate-700"}`}>{choice.content}</span>
              <span className="relative shrink-0 text-[12.5px] font-semibold tabular-nums text-slate-600">{formatPercent(choice.share)}</span>
            </li>
          );
        })}
      </ul>

      {advice && (
        <p className="mt-3 flex gap-2 rounded-lg border border-brand/20 bg-brand-soft/60 px-3 py-2.5 text-[13px] leading-relaxed text-slate-700">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
          <span>{advice}</span>
        </p>
      )}
    </li>
  );
}
