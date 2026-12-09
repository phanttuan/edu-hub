"use client";

import { useMemo, useState } from "react";
import { BookOpen, Check, CircleCheck, Lightbulb, Pencil, Plus, Sparkles, Trash2, X, Target } from "lucide-react";
import { Button, EmptyState, SkeletonList } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { ApiError } from "@/lib/api/http-client";
import { acceptAiQuestion, rejectAiQuestion } from "@/lib/api/quiz-api";
import { BLOOM_META } from "@/lib/learning-objectives";
import type { AiQuestionDraftDto, QuestionSetDto, QuestionTypeKey } from "@/lib/types/quiz";
import { useI18n } from "@/lib/i18n";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { toggleCorrectChoice, validateDraftEdit, type ChoiceDraft, type DraftEdit } from "./question-bank-utils";

export { AiGenerateModal } from "./AiGenerateModal";

function errorText(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message.trim() : "";
  return message || fallback;
}
export function TargetSetPicker({ sets, value, onChange }: { sets: QuestionSetDto[]; value: string; onChange: (id: string) => void }) {
  const { t } = useI18n();
  return (
    <label className="flex items-center gap-2 text-[12.5px] font-medium text-slate-500">
      {t("questionBank.saveToSetLabel")}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 max-w-[220px] rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-brand"
      >
        <option value="">{t("questionBank.filterUnfiled")}</option>
        {sets.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AiReviewList({
  drafts,
  loading,
  targetSet,
  onReviewed,
  onGenerate,
}: {
  drafts: AiQuestionDraftDto[];
  loading: boolean;
  targetSet: string;
  onReviewed: (draftId: string, accepted: boolean) => void;
  onGenerate: () => void;
}) {
  const { t } = useI18n();
  const groups = useMemo(() => {
    const map = new Map<string, { title: string; course: string; items: AiQuestionDraftDto[] }>();
    for (const d of drafts) {
      const group = map.get(d.lesson.id) ?? { title: d.lesson.title, course: d.course.courseCode, items: [] };
      group.items.push(d);
      map.set(d.lesson.id, group);
    }
    return [...map.entries()];
  }, [drafts]);

  if (loading) return <SkeletonList rows={3} rowClassName="h-28" label={t("questionBank.loadingDrafts")} />;

  if (!drafts.length) {
    return (
      <EmptyState
        icon={Sparkles}
        title={t("questionBank.noDraftsTitle")}
        description={t("questionBank.noDraftsSub")}
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="ai" icon={Sparkles} onClick={onGenerate}>
              {t("questionBank.aiModalTitle")}
            </Button>
            <AiQuotaBadge />
          </div>
        }
      />
    );
  }

  return (
    <div className="space-y-5">
      {groups.map(([lessonId, group]) => (
        <section key={lessonId}>
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-700">
            <BookOpen className="h-4 w-4 text-brand" />
            <span className="truncate">{group.title}</span>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">{group.course}</span>
            <span className="shrink-0 text-[12px] font-medium text-slate-500">
              {t("questionBank.questionsCountShort", { count: group.items.length })}
            </span>
          </h3>
          <ul className="space-y-3">
            {group.items.map((draft) => (
              <DraftCard key={draft.id} draft={draft} setId={targetSet} onReviewed={onReviewed} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function DraftCard({
  draft,
  setId,
  onReviewed,
}: {
  draft: AiQuestionDraftDto;
  setId: string;
  onReviewed: (draftId: string, accepted: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const original: DraftEdit = {
    content: draft.content,
    questionType: draft.questionType,
    choices: draft.choices.map((c) => ({ ...c })),
    explanation: draft.explanation,
  };
  const [edit, setEdit] = useState<DraftEdit | null>(null);
  const [objectiveId, setObjectiveId] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState("");

  const view = edit ?? original;
  const problem = edit ? validateDraftEdit(edit, t, locale) : "";

  const reviewedElsewhere = (err: unknown) => {
    if (!(err instanceof ApiError) || (err.status !== 409 && err.status !== 404)) return false;
    toast.info(t("questionBank.alreadyReviewedToast"));
    onReviewed(draft.id, false);
    return true;
  };

  const accept = async () => {
    const data = edit ?? original;
    const invalid = validateDraftEdit(data, t, locale);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy("accept");
    setError("");
    try {
      await acceptAiQuestion(draft.id, {
        content: data.content.trim(),
        questionType: data.questionType,
        explanation: data.explanation.trim() || undefined,
        choices: data.choices.map((c) => ({ content: c.content.trim(), isCorrect: c.isCorrect })),
        ...(setId ? { setId } : {}),
        ...(objectiveId ? { objectiveId } : {}),
      });
      toast.success(t("questionBank.addedQuestionToast"));
      onReviewed(draft.id, true);
    } catch (err) {
      if (reviewedElsewhere(err)) return;
      setError(errorText(err, t("questionBank.errAcceptDraft")));
      setBusy(null);
    }
  };

  const reject = async () => {
    setBusy("reject");
    setError("");
    try {
      await rejectAiQuestion(draft.id);
      toast.success(t("questionBank.rejectedDraftToast"));
      onReviewed(draft.id, false);
    } catch (err) {
      if (reviewedElsewhere(err)) return;
      setError(errorText(err, t("questionBank.errRejectDraft")));
      setBusy(null);
    }
  };

  const setChoice = (index: number, patch: Partial<ChoiceDraft>) =>
    setEdit((e) => e && { ...e, choices: e.choices.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const markCorrect = (index: number) =>
    setEdit((e) => e && { ...e, choices: toggleCorrectChoice(e.choices, index, e.questionType) });

  return (
    <li className={`rounded-xl border bg-white p-4 transition ${edit ? "border-blue-300 ring-4 ring-brand-soft" : "border-slate-200 hover:border-slate-300"}`}>
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
        {edit ? (
          <div className="inline-flex rounded-full bg-slate-100 p-0.5">
            {(["SINGLE", "MULTIPLE"] as QuestionTypeKey[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() =>
                  setEdit((e) => {
                    if (!e || e.questionType === type) return e;
                    const first = e.choices.findIndex((c) => c.isCorrect);
                    return {
                      ...e,
                      questionType: type,
                      choices: type === "SINGLE" ? e.choices.map((c, i) => ({ ...c, isCorrect: i === first })) : e.choices,
                    };
                  })
                }
                className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition ${
                  view.questionType === type ? "bg-white text-brand shadow-xs" : "text-slate-500"
                }`}
              >
                {type === "SINGLE" ? t("questionBank.typeSingle") : t("questionBank.typeMultiple")}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11.5px] font-semibold text-brand">
            {view.questionType === "MULTIPLE" ? t("questionBank.typeMultiple") : t("questionBank.typeSingle")}
          </span>
        )}
      </div>

      {edit ? (
        <textarea
          value={edit.content}
          onChange={(e) => setEdit({ ...edit, content: e.target.value })}
          rows={2}
          maxLength={5000}
          aria-label={t("questionBank.questionContentLabel")}
          className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-[14px] font-semibold leading-relaxed text-slate-900 outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
        />
      ) : (
        <p className="text-[14px] font-semibold leading-relaxed text-slate-900">{view.content}</p>
      )}

      <ul className="mt-3 grid gap-1.5 lg:grid-cols-2">
        {view.choices.map((choice, index) => (
          <li key={index} className="flex items-center gap-2">
            {edit ? (
              <>
                <button
                  type="button"
                  onClick={() => markCorrect(index)}
                  aria-label={choice.isCorrect ? t("questionBank.correctBadge") : t("questionBank.markCorrectTitle")}
                  aria-pressed={choice.isCorrect}
                  className={`grid h-6 w-6 shrink-0 place-items-center border-2 transition ${
                    edit.questionType === "SINGLE" ? "rounded-full" : "rounded-md"
                  } ${choice.isCorrect ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white hover:border-emerald-400"}`}
                >
                  {choice.isCorrect && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </button>
                <input
                  value={choice.content}
                  onChange={(e) => setChoice(index, { content: e.target.value })}
                  maxLength={2000}
                  aria-label={t("questionBank.choiceAria", { index: index + 1 })}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
                />
                <button
                  type="button"
                  onClick={() => setEdit({ ...edit, choices: edit.choices.filter((_, i) => i !== index) })}
                  disabled={edit.choices.length <= 2}
                  aria-label={t("questionBank.deleteChoiceAria", { index: index + 1 })}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-danger-soft hover:text-danger disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            ) : (
              <div
                className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13.5px] ${
                  choice.isCorrect ? "bg-emerald-50 font-medium text-emerald-800 ring-1 ring-emerald-200" : "bg-slate-50 text-slate-700"
                }`}
              >
                <span
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                    choice.isCorrect ? "bg-emerald-500 text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"
                  }`}
                >
                  {choice.isCorrect ? <Check className="h-3 w-3" strokeWidth={3} /> : String.fromCharCode(65 + index)}
                </span>
                <span className="min-w-0 flex-1">{choice.content}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {edit && edit.choices.length < 6 && (
        <button
          type="button"
          onClick={() => setEdit({ ...edit, choices: [...edit.choices, { content: "", isCorrect: false }] })}
          className="mt-1.5 flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand hover:bg-brand-soft"
        >
          <Plus className="h-3.5 w-3.5" /> {t("questionBank.addChoiceBtn")}
        </button>
      )}

      <div className="mt-3 rounded-lg border border-amber-100 bg-amber-50/60 px-3 py-2.5">
        <p className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-amber-800">
          <Lightbulb className="h-3.5 w-3.5" /> {t("questionBank.explanationHeading")}
        </p>
        {edit ? (
          <textarea
            value={edit.explanation}
            onChange={(e) => setEdit({ ...edit, explanation: e.target.value })}
            rows={2}
            maxLength={1500}
            aria-label={t("questionBank.explanationHeading")}
            className="w-full resize-y rounded-md border border-amber-200 bg-white px-2.5 py-1.5 text-[13px] leading-relaxed text-slate-700 outline-none focus:border-amber-400 focus:ring-4 focus:ring-amber-100"
          />
        ) : (
          <p className="text-[13px] leading-relaxed text-slate-700">{view.explanation}</p>
        )}
      </div>

      {(draft.objectives?.length ?? 0) > 0 && (
        <label className="mt-3 flex items-center gap-2 text-[12.5px] font-medium text-slate-500">
          <Target className="h-4 w-4 shrink-0 text-brand" aria-hidden />
          <span className="shrink-0">{t("questionBank.objectiveShort")}</span>
          <select
            value={objectiveId}
            onChange={(e) => setObjectiveId(e.target.value)}
            disabled={!!busy}
            className="h-9 min-w-0 flex-1 truncate rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] text-slate-700 outline-none focus:border-brand"
          >
            <option value="">{t("questionBank.noObjectiveOption")}</option>
            {(draft.objectives ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {BLOOM_META[o.bloomLevel].label} · {o.content}
              </option>
            ))}
          </select>
        </label>
      )}

      {(error || problem) && <p role="alert" className="mt-2.5 text-[12.5px] font-medium text-danger">{error || problem}</p>}

      <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
        {edit ? (
          <Button
            variant="ghost"
            size="sm"
            icon={X}
            onClick={() => {
              setEdit(null);
              setError("");
            }}
            disabled={!!busy}
          >
            {t("questionBank.cancelEditBtn")}
          </Button>
        ) : (
          <>
            <Button
              variant="ghost"
              size="sm"
              icon={Trash2}
              onClick={reject}
              loading={busy === "reject"}
              disabled={!!busy}
              className="hover:bg-danger-soft hover:text-danger"
            >
              {t("questionBank.rejectBtn")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={Pencil}
              onClick={() => setEdit({ ...original, choices: original.choices.map((c) => ({ ...c })) })}
              disabled={!!busy}
            >
              {t("questionBank.editBtn")}
            </Button>
          </>
        )}
        <Button
          size="sm"
          icon={CircleCheck}
          onClick={accept}
          loading={busy === "accept"}
          disabled={!!busy || !!problem}
          className="bg-success hover:bg-emerald-800"
        >
          {edit ? t("questionBank.saveAndAcceptBtn") : t("questionBank.acceptBtn")}
        </Button>
      </div>
    </li>
  );
}
