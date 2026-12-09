"use client";

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { requestLearning as request, type LearningQuiz as Quiz } from "./QuizLearningTools";
import LearningAiText, { openLearningSection, type LearningModule } from "./LearningAiText";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

export interface LearningFinding {
  key: string;
  revision: string;
  title: string;
  affected: number;
  eligible: number;
  assessments: number;
  repeated: number;
  questions: number;
  evidenceIds: string[];
  members: { id: string; value: number }[];
  criterion: { kind: "score" | "skill" | "submission"; threshold: number };
  classWide?: boolean;
}

type Group = {
  id: string; title: string; action: string; quizId: string | null; createdAt: string;
  criterion: LearningFinding["criterion"] & { evidenceIds: string[]; moduleId: string };
  members: { id: string; name: string; value: number; result: number | null; status: "MET" | "BELOW" | "MISSING" | "PENDING" }[];
};

const button = "rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

function getStatuses(t: TranslateFn) {
  return {
    MET: { label: t("learningAnalysis.statusMet"), tone: "bg-emerald-100 text-emerald-900" },
    BELOW: { label: t("learningAnalysis.statusBelow"), tone: "bg-amber-100 text-amber-900" },
    MISSING: { label: t("learningAnalysis.statusMissing"), tone: "bg-slate-100 text-slate-700" },
    PENDING: { label: t("learningAnalysis.statusPending"), tone: "bg-blue-100 text-blue-900" },
  };
}

function FollowUpMembers({
  group,
  percent,
  points,
  statuses,
  t,
}: {
  group: Group;
  percent: Intl.NumberFormat;
  points: Intl.NumberFormat;
  statuses: ReturnType<typeof getStatuses>;
  t: TranslateFn;
}) {
  const submission = group.criterion.kind === "submission";
  const baselineLabel = {
    score: t("learningAnalysis.baselineScore"),
    skill: t("learningAnalysis.baselineSkill"),
    submission: t("learningAnalysis.baselineSubmission"),
  }[group.criterion.kind];
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700">
          <tr>
            <th scope="col" className="px-3 py-2.5">{t("learningAnalysis.colStudent")}</th>
            <th scope="col" className="px-3 py-2.5 text-center">{baselineLabel}</th>
            <th scope="col" className="px-3 py-2.5 text-center">{t("learningAnalysis.colRetest")}</th>
            {!submission && <th scope="col" className="px-3 py-2.5 text-center">{t("learningAnalysis.colDelta")}</th>}
            <th scope="col" className="px-3 py-2.5 text-center">{t("learningAnalysis.colFollowStatus")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {group.members.map((member) => {
            const status = group.quizId ? statuses[member.status] : null;
            const delta = member.result === null ? null : (member.result - member.value) * 100;
            return (
              <tr key={member.id}>
                <th scope="row" className="px-3 py-2.5 font-medium text-slate-900">{member.name}</th>
                <td className="px-3 py-2.5 text-center tabular-nums text-slate-700">{submission ? t("learningAnalysis.statusMissing") : percent.format(member.value)}</td>
                <td className="px-3 py-2.5 text-center font-medium tabular-nums text-slate-900">
                  {member.result === null ? "—" : submission ? t("learningAnalysis.doneSubmission") : percent.format(member.result)}
                </td>
                {!submission && (
                  <td className={`px-3 py-2.5 text-center tabular-nums ${delta !== null && delta > 0 ? "text-emerald-800" : "text-slate-600"}`}>
                    {delta === null ? "—" : t("learningAnalysis.pctPointsDelta", { sign: "", val: points.format(delta) })}
                  </td>
                )}
                <td className="px-3 py-2.5 text-center">
                  <span className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${status?.tone ?? "bg-slate-100 text-slate-600"}`}>
                    {status?.label ?? t("learningAnalysis.unlinkedQuiz")}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FollowUpComparison({
  group,
  percent,
  t,
}: {
  group: Group;
  percent: Intl.NumberFormat;
  t: TranslateFn;
}) {
  const measured = group.members.filter(({ result }) => result !== null);
  if (!measured.length) return <p className="mt-3 text-slate-600">{t("learningAnalysis.waitingRetestResult")}</p>;
  const submission = group.criterion.kind === "submission";
  const paired = submission ? group.members : measured;
  const before = paired.reduce((total, row) => total + row.value, 0) / paired.length;
  const after = paired.reduce((total, row) => total + (row.result ?? 0), 0) / paired.length;
  return (
    <figure className="mt-4 rounded-lg bg-slate-50 p-3">
      <figcaption className="font-semibold">
        {submission
          ? t("learningAnalysis.submissionBeforeAfterCaption", { measured: measured.length, total: group.members.length })
          : t("learningAnalysis.scoreBeforeAfterCaption", { paired: paired.length, total: group.members.length })}
      </figcaption>
      <div className="mt-3 flex gap-5">
        {[
          { label: t("learningAnalysis.baselineSubmission"), value: before, color: "bg-slate-400" },
          { label: t("learningAnalysis.colRetest"), value: after, color: "bg-brand" },
        ].map(({ label, value, color }) => (
          <div key={label} className="space-y-1 text-center">
            <p className="font-semibold">{percent.format(value)}</p>
            <div className="flex h-20 items-end justify-center" aria-hidden="true">
              <span className={`w-12 rounded-t ${color}`} style={{ height: `${Math.max(0, Math.min(value, 1)) * 100}%` }} />
            </div>
            <p>{label}</p>
          </div>
        ))}
      </div>
    </figure>
  );
}

export default function LearningFollowUps({ courseId, findings, limited, selected, onSelect, suggestions, evidence, modules, children }: {
  courseId: string;
  modules: LearningModule[];
  children: ReactNode;
  evidence: Map<string, { title: string; kind: string }>;
  findings: LearningFinding[];
  limited: { key: string; title: string; evidenceIds: string[] }[];
  selected: LearningFinding | null;
  onSelect: (finding: LearningFinding | null) => void;
  suggestions: { evidenceId: string; reason: string; action: string; measure: string }[];
}) {
  const { t, locale, intlLocale } = useI18n();
  const percent = useMemo(() => new Intl.NumberFormat(intlLocale, { style: "percent", maximumFractionDigits: 1 }), [intlLocale]);
  const points = useMemo(() => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1, signDisplay: "exceptZero" }), [intlLocale]);
  const statuses = useMemo(() => getStatuses(t), [t]);

  const [data, setData] = useState<{ groups: Group[]; quizzes: Quiz[] } | null>(null);
  const [action, setAction] = useState("");
  const [tracking, setTracking] = useState<LearningFinding | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [activeGroup, setActiveGroup] = useState<string>();
  const confirm = useConfirm();

  useEffect(() => {
    let active = true;
    request<{ groups: Group[]; quizzes: Quiz[] }>(courseId, "follow-ups")
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : translate("learningAnalysis.followUpsLoadFailed"));
      });
    return () => { active = false; };
  }, [courseId]);

  async function refresh() {
    setData(await request(courseId, "follow-ups"));
  }

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await task(); }
    catch (err) { setError(err instanceof Error ? err.message : translate("learningAnalysis.actionIncomplete")); }
    finally { setBusy(false); }
  }

  const quizzes = data?.quizzes ?? [];
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <h3 className="text-lg font-bold text-slate-950">{t("learningAnalysis.nextSessionActionsHeading")}</h3>
        <div className="mt-4 grid gap-3">
          {findings.map((finding, index) => {
            const suggestion = suggestions.find((item) => item.evidenceId === finding.key);
            const evidenceKinds = new Set(finding.evidenceIds.map((id) => evidence.get(id)?.kind));
            const scoreBasis = finding.criterion.kind === "submission" ? [] : [
              ...(evidenceKinds.has("quiz") ? [t("learningAnalysis.basisQuizFirst")] : []),
              ...(evidenceKinds.has("assignment") ? [t("learningAnalysis.basisAssignmentGrade")] : []),
            ];
            return (
              <article key={finding.key} className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm">
                <div className="flex items-start gap-3">
                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg bg-blue-50 font-semibold text-blue-800">{index + 1}</span>
                  <div className="min-w-0">
                    <h4 className="flex flex-wrap items-center gap-2 leading-snug font-bold text-slate-950">
                      {finding.title}
                      {finding.classWide && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">{t("learningAnalysis.wholeClassBadge")}</span>}
                    </h4>
                    <p className="mt-1 text-xs text-slate-600">
                      {t("learningAnalysis.findingStatsLine", {
                        affected: finding.affected,
                        eligible: finding.eligible,
                        assessments: finding.assessments,
                      })}
                      {finding.repeated > 0 && t("learningAnalysis.repeatedIssueSuffix", { count: finding.repeated })}
                    </p>
                    {finding.classWide && <p className="mt-1 text-xs text-slate-600">{t("learningAnalysis.classWideExplain")}</p>}
                    {scoreBasis.length > 0 && (
                      <ul aria-label={t("learningAnalysis.scoreSourceAria")} className="mt-2 flex flex-wrap gap-1.5">
                        {scoreBasis.map((label) => (
                          <li key={label} className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">{label}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                {suggestion && (
                  <div className="space-y-1.5 rounded-lg border border-blue-100 bg-blue-50/50 px-3 py-3 text-slate-800">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                      <Sparkles size={15} aria-hidden="true" className="text-brand" /> {t("learningAnalysis.aiSuggestionLabel")}
                    </p>
                    <p className="leading-relaxed"><LearningAiText text={suggestion.action} modules={modules} /></p>
                  </div>
                )}
                <details className="group text-xs text-slate-600">
                  <summary className="inline-flex cursor-pointer items-center gap-1 font-medium text-blue-800">
                    <ChevronDown size={14} aria-hidden="true" className="group-open:rotate-180" /> {t("learningAnalysis.evidenceAndTrackSummary")}
                  </summary>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {!finding.evidenceIds.some((id) => evidence.has(id)) && (
                      <span className="text-slate-600">{t("learningAnalysis.evidenceMissingNote")}</span>
                    )}
                    {finding.evidenceIds.filter((id) => evidence.has(id)).map((id) => (
                      <a key={id} href={`#evidence-${id}`} className="font-semibold text-blue-800 underline" onClick={openLearningSection}>
                        {evidence.get(id)?.title}
                      </a>
                    ))}
                  </div>
                  {suggestion && (
                    <div className="mt-3 grid gap-2 text-sm leading-relaxed sm:grid-cols-2">
                      <div className="rounded-lg border border-slate-200 p-3">
                        <p className="mb-1 text-xs font-semibold text-slate-900">{t("learningAnalysis.whyPrioritizeLabel")}</p>
                        <p><LearningAiText text={suggestion.reason} modules={modules} /></p>
                      </div>
                      <div className="rounded-lg border border-slate-200 p-3">
                        <p className="mb-1 text-xs font-semibold text-slate-900">{t("learningAnalysis.howToTrackLabel")}</p>
                        <p><LearningAiText text={suggestion.measure} modules={modules} /></p>
                      </div>
                    </div>
                  )}
                </details>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={button}
                    aria-pressed={selected?.key === finding.key}
                    onClick={() => {
                      onSelect(selected?.key === finding.key ? null : finding);
                      document.getElementById("learning-member-results")?.scrollIntoView({ block: "start" });
                    }}
                  >
                    {t("learningAnalysis.viewAffectedStudentsBtn", { count: finding.affected })}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-expanded={tracking?.key === finding.key}
                    className={button}
                    onClick={() => {
                      setError("");
                      setTracking(tracking?.key === finding.key ? null : finding);
                      setAction(suggestion?.action ?? "");
                    }}
                  >
                    {t("learningAnalysis.trackAndRetestBtn")}
                  </button>
                </div>
                {tracking?.key === finding.key && (
                  <form
                    className="grid gap-2 rounded-lg border border-blue-200 bg-blue-50/40 p-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void run(async () => {
                        const saved = await request<{ id: string }>(courseId, "follow-ups", "POST", { key: tracking.key, revision: tracking.revision, action });
                        setActiveGroup(String(saved.id));
                        document.getElementById("learning-follow-ups")?.scrollIntoView({ block: "start" });
                        setTracking(null);
                        await refresh();
                        setNotice(translate("learningAnalysis.groupSavedNotice"));
                      });
                    }}
                  >
                    <label className="grid gap-1 text-sm font-semibold">
                      {t("learningAnalysis.plannedActionField")}
                      <textarea required rows={3} maxLength={1000} className={input} value={action} onChange={(event) => setAction(event.target.value)} />
                    </label>
                    {error && <p role="alert" className="text-red-800">{error}</p>}
                    <div className="flex flex-wrap gap-2">
                      <button className={button} disabled={busy || !action.trim()}>{t("learningAnalysis.startTrackingBtn")}</button>
                      <button className={button} type="button" disabled={busy} onClick={() => { setError(""); setTracking(null); }}>{t("common.cancel")}</button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
          {findings.length === 0 && <p className="text-sm text-slate-600">{t("learningAnalysis.noPriorityFindings")}</p>}
        </div>
      </section>
      {children}
      <details id="learning-follow-ups" open={Boolean(activeGroup || (error && !tracking)) || undefined} className="group scroll-mt-24 space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-slate-950 [&::-webkit-details-marker]:hidden">
          {t("learningAnalysis.trackingHeading")}
          {data && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{t("learningAnalysis.groupsCountBadge", { count: data.groups.length })}</span>}
          <ChevronDown size={18} className="ml-auto text-slate-500 group-open:rotate-180" aria-hidden="true" />
        </summary>
        {data && data.groups.length > 0 && (
          <div>
            <button type="button" className={button} disabled={busy} onClick={() => void run(refresh)}>{t("learningAnalysis.refreshResultsBtn")}</button>
          </div>
        )}
        {data?.groups.length === 0 && <p className="text-sm text-slate-600">{t("learningAnalysis.noTrackingGroups")}</p>}
        {data?.groups.map((group) => {
          const options = quizzes.filter(
            (item) =>
              item.id === group.quizId ||
              (item.moduleId === group.criterion.moduleId &&
                new Date(item.openAt) >= new Date(group.createdAt) &&
                (group.criterion.kind === "submission" || item.scoringEnabled) &&
                !group.criterion.evidenceIds.includes(`quiz-${item.id}`)),
          );
          const sourceIds = group.criterion.evidenceIds.filter((id) => evidence.has(id));
          const linkedQuiz = quizzes.find(({ id }) => id === group.quizId);
          const submission = group.criterion.kind === "submission";
          const resultNote = {
            score: t("learningAnalysis.resultNoteScore"),
            skill: t("learningAnalysis.resultNoteSkill"),
            submission: t("learningAnalysis.resultNoteSubmission"),
          }[group.criterion.kind];
          return (
            <details
              key={group.id}
              open={activeGroup === group.id || undefined}
              className="group/follow-up overflow-hidden rounded-xl border border-slate-200 text-sm"
            >
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 bg-slate-50 px-4 py-3 font-semibold text-slate-950 [&::-webkit-details-marker]:hidden">
                <ChevronDown size={16} className="shrink-0 text-slate-500 group-open/follow-up:rotate-180" aria-hidden="true" />
                <span className="min-w-0 flex-1 basis-48">{group.title}</span>
                <span className="rounded-full bg-white px-2 py-1 text-xs text-slate-700">{t("learningAnalysis.studentsCountValue", { count: group.members.length })}</span>
                {!group.quizId && <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-900">{t("learningAnalysis.selectRetestBadge")}</span>}
              </summary>
              <div className="space-y-4 border-t border-slate-200 p-4">
                <div className="grid gap-3 lg:grid-cols-2">
                  <section className="space-y-2 rounded-lg border border-slate-200 p-3">
                    <h4 className="font-semibold text-slate-950">{t("learningAnalysis.plannedActionField")}</h4>
                    <p className="leading-relaxed text-slate-700">{group.action}</p>
                    {sourceIds.length > 0 && (
                      <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
                        <span className="font-medium text-slate-600">{t("learningAnalysis.evidenceItemsLabel")}</span>
                        {sourceIds.map((id) => (
                          <a key={id} href={`#evidence-${id}`} onClick={openLearningSection} className="font-semibold text-blue-800 underline underline-offset-2">
                            {evidence.get(id)?.title}
                          </a>
                        ))}
                      </div>
                    )}
                  </section>
                  <section className="space-y-2 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                    <h4 className="font-semibold text-slate-950">{t("learningAnalysis.retestQuizHeading")}</h4>
                    {linkedQuiz && <p className="font-medium text-slate-800">{linkedQuiz.title}</p>}
                    <p className="text-sm text-slate-700">
                      {submission ? t("learningAnalysis.goalDoRetest") : t("learningAnalysis.goalReachThreshold", { pct: percent.format(group.criterion.threshold) })}
                    </p>
                    {!options.length && <p className="text-sm text-slate-600">{t("learningAnalysis.noEligibleRetestQuiz")}</p>}
                    <div className="flex flex-wrap items-center gap-2">
                      {options.length > 0 && (
                        <select
                          aria-label={t("learningAnalysis.selectRetestAria")}
                          className={`${input} max-w-full`}
                          value={group.quizId ?? ""}
                          disabled={busy}
                          onChange={async (event) => {
                            const select = event.target;
                            const selectedQuiz = select.value;
                            const hasResults = group.quizId && group.members.some(({ status }) => status !== "MISSING");
                            if (
                              hasResults &&
                              !(await confirm({
                                title: t("learningAnalysis.changeRetestTitle"),
                                message: t("learningAnalysis.changeRetestMsg"),
                                confirmText: t("learningAnalysis.changeRetestConfirm"),
                                tone: "warning",
                              }))
                            ) {
                              select.value = group.quizId ?? "";
                              return;
                            }
                            if (selectedQuiz)
                              void run(async () => {
                                await request(courseId, `follow-ups/${group.id}/quiz`, "PUT", { quizId: selectedQuiz });
                                await refresh();
                              });
                          }}
                        >
                          <option value="" disabled>{t("learningAnalysis.selectRetestAria")}</option>
                          {options.map((item) => (
                            <option key={item.id} value={item.id}>{item.title}</option>
                          ))}
                        </select>
                      )}
                    </div>
                  </section>
                </div>
                <section className="space-y-2">
                  <h4 className="font-semibold text-slate-950">{t("learningAnalysis.groupResultsHeading")}</h4>
                  <p className="text-xs text-slate-600">
                    {resultNote} {t("learningAnalysis.retestScheduleSuffix")}
                  </p>
                  {group.quizId && (
                    <ul aria-label={t("learningAnalysis.statusSummaryAria")} className="flex flex-wrap gap-2">
                      {Object.entries(statuses).map(([key, { label, tone }]) => {
                        const count = group.members.filter(({ status }) => status === key).length;
                        return count > 0 && <li key={key} className={`rounded-full px-2 py-1 text-xs font-semibold ${tone}`}>{count} {label.toLocaleLowerCase(locale)}</li>;
                      })}
                    </ul>
                  )}
                  <FollowUpMembers group={group} percent={percent} points={points} statuses={statuses} t={t} />
                  {group.quizId && <FollowUpComparison group={group} percent={percent} t={t} />}
                </section>
              </div>
            </details>
          );
        })}
        {error && !tracking && <p role="alert" className="text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="text-sm text-blue-800">{notice}</p>}
      </details>
      {limited.length > 0 && (
        <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <summary className="cursor-pointer font-semibold">{t("learningAnalysis.limitedDataSummary")}</summary>
          <ul className="mt-2 list-inside list-disc text-slate-600">
            {limited.map(({ key, title }) => (
              <li key={key}>{t("learningAnalysis.limitedSkillReason", { title })}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
