"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, CircleCheck, Lightbulb, Loader2, Minus, Pencil, Plus, Sparkles, Target, Trash2, X } from "lucide-react";
import Modal from "../components/Modal";
import { fetchAllMyCourses } from "@/lib/api/course-api";
import { fetchCourseContent } from "@/lib/api/learning-content-api";
import { ApiError } from "@/lib/api/http-client";
import { acceptAiQuestion, generateAiQuestions, rejectAiQuestion } from "@/lib/api/quiz-api";
import { BLOOM_META } from "@/lib/learning-objectives";
import { readableLessonFile } from "@/lib/lesson-files";
import type { CourseDto } from "@/lib/types/course";
import type { AiGenerationMode, AiQuestionDraftDto, QuestionSetDto, QuestionTypeKey } from "@/lib/types/quiz";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

const LESSON_MIN_CHARS = 200;
const COUNT_MIN = 1;
const COUNT_MAX = 20;

function Segmented<T extends string | number>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">{label}</span>
      <div className="flex rounded-lg bg-slate-100 p-1">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            disabled={disabled}
            aria-pressed={value === option.value}
            className={`h-8 flex-1 whitespace-nowrap rounded-md px-3 text-[13px] font-semibold transition ${
              value === option.value ? "bg-white text-brand shadow-xs" : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

type LessonOption = { id: string; title: string; moduleTitle: string; chars: number; file?: string };

function plainLength(html: string) {
  if (!html) return 0;
  const text = new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  return text.replace(/\s+/g, " ").trim().length;
}

function errorText(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message.trim() : "";
  return message || fallback;
}

export function AiGenerateModal({
  initialCourseId,
  initialLessonId,
  onClose,
  onGenerated,
}: {
  initialCourseId?: string;
  initialLessonId?: string;
  onClose: () => void;
  onGenerated: (result: { created: number; requested: number; partial: boolean; rateLimited: boolean }) => void;
}) {
  const { t } = useI18n();
  const modeOptions: { value: AiGenerationMode; label: string }[] = [
    { value: "SINGLE", label: t("questionBank.typeSingle") },
    { value: "MULTIPLE", label: t("questionBank.typeMultiple") },
    { value: "MIXED", label: t("questionBank.typeMixed") },
  ];

  const [courses, setCourses] = useState<CourseDto[] | null>(null);
  const [courseId, setCourseId] = useState(initialCourseId ?? "");
  const [lessons, setLessons] = useState<LessonOption[] | null>(null);
  const [lessonId, setLessonId] = useState(initialLessonId ?? "");
  const [countText, setCountText] = useState("5");
  const count = Number(countText);
  const countError = !/^\d{1,3}$/.test(countText.trim())
    ? t("questionBank.aiErrCountRange", { min: COUNT_MIN, max: COUNT_MAX })
    : count < COUNT_MIN
      ? t("questionBank.aiErrCountMin", { min: COUNT_MIN })
      : count > COUNT_MAX
        ? t("questionBank.aiErrCountMax", { max: COUNT_MAX })
        : "";
  const stepCount = (delta: number) => {
    const base = Number.isFinite(count) && /^\d+$/.test(countText.trim()) ? count : 5;
    setCountText(String(Math.min(COUNT_MAX, Math.max(COUNT_MIN, base + delta))));
  };
  const [mode, setMode] = useState<AiGenerationMode>("SINGLE");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchAllMyCourses()
      .then((list) => {
        if (!alive) return;
        const active = list.filter((c) => c.status !== "ARCHIVED");
        setCourses(active);
        setCourseId((current) => current || active[0]?.id || "");
      })
      .catch((err) => alive && setLoadError(errorText(err, translate("questionBank.aiErrLoadCourses"))));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!courseId) return;
    let alive = true;
    void Promise.resolve().then(() => {
      if (!alive) return;
      setLessons(null);
      setLoadError("");
    });
    fetchCourseContent(courseId)
      .then((content) => {
        if (!alive) return;
        const pages = content.modules.flatMap((m) =>
          m.lessons.flatMap((l): LessonOption[] => {
            if (l.type === "PAGE") return [{ id: l.id, title: l.title, moduleTitle: m.title, chars: plainLength(l.content) }];
            const file = l.type === "FILE" || l.type === "FOLDER" ? readableLessonFile(l.resources) : undefined;
            return file ? [{ id: l.id, title: l.title, moduleTitle: m.title, chars: Number.POSITIVE_INFINITY, file }] : [];
          }),
        );
        setLessons(pages);
        setLessonId((current) => {
          if (current && pages.some((p) => p.id === current)) return current;
          return pages.find((p) => p.chars >= LESSON_MIN_CHARS)?.id ?? "";
        });
      })
      .catch((err) => {
        if (!alive) return;
        setLessons([]);
        setLoadError(errorText(err, translate("questionBank.aiErrLoadLessons")));
      });
    return () => {
      alive = false;
    };
  }, [courseId]);

  useEffect(() => {
    if (!generating) return;
    const timer = window.setTimeout(() => setSlow(true), 7000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [generating]);

  const modules = useMemo(() => {
    const groups = new Map<string, LessonOption[]>();
    for (const lesson of lessons ?? []) groups.set(lesson.moduleTitle, [...(groups.get(lesson.moduleTitle) ?? []), lesson]);
    return [...groups.entries()];
  }, [lessons]);
  const lesson = lessons?.find((l) => l.id === lessonId);
  const tooShort = !!lesson && lesson.chars < LESSON_MIN_CHARS;

  const generate = async () => {
    if (!lesson || tooShort || countError) return;
    setGenerating(true);
    setError("");
    try {
      const result = await generateAiQuestions(lesson.id, { count, mode });
      onGenerated({ created: result.drafts.length, requested: count, partial: !!result.partial, rateLimited: result.partialReason === "RATE_LIMITED" });
    } catch (err) {
      setError(errorText(err, translate("questionBank.aiErrGenerateFailed")));
    } finally {
      setGenerating(false);
    }
  };

  const field = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] text-slate-800 outline-none focus:border-brand focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50";

  return (
    <Modal open onClose={() => !generating && onClose()} title={t("questionBank.aiModalTitle")} widthClass="max-w-[600px]">
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-slate-500">{t("questionBank.aiModalDesc")}</p>

        {loadError && <p role="alert" className="text-[13px] text-rose-600">{loadError}</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold text-slate-700">{t("questionBank.aiCourseField")}</span>
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={!courses || generating} className={field}>
              {!courses && <option>{t("questionBank.loadingOption")}</option>}
              {courses?.length === 0 && <option value="">{t("questionBank.aiNoCourses")}</option>}
              {courses?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.courseCode} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold text-slate-700">{t("questionBank.aiLessonField")}</span>
            <select
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
              disabled={!lessons || !lessons.length || generating}
              className={field}
            >
              {!lessons && <option>{t("questionBank.loadingOption")}</option>}
              {lessons?.length === 0 && <option value="">{t("questionBank.aiNoEligibleLessons")}</option>}
              {lessons && lessons.length > 0 && !lessonId && <option value="">{t("questionBank.aiSelectLesson")}</option>}
              {modules.map(([moduleTitle, items]) => (
                <optgroup key={moduleTitle} label={moduleTitle}>
                  {items.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                      {l.file ? ` · ${l.file.split(".").pop()?.toUpperCase()}` : l.chars < LESSON_MIN_CHARS ? t("questionBank.aiTooShortSuffix") : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        {tooShort && <p className="-mt-1 text-[12.5px] text-amber-700">{t("questionBank.aiTooShortWarning")}</p>}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            <label htmlFor="ai-question-count" className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">
              {t("questionBank.aiCountField")} <span className="font-normal text-slate-400">({COUNT_MIN}–{COUNT_MAX})</span>
            </label>
            <div
              className={`flex h-10 items-center rounded-lg border bg-white transition focus-within:ring-4 ${
                countError ? "border-rose-300 focus-within:border-rose-400 focus-within:ring-rose-100" : "border-slate-300 focus-within:border-brand focus-within:ring-blue-100"
              }`}
            >
              <button
                type="button"
                onClick={() => stepCount(-1)}
                disabled={generating || (!countError && count <= COUNT_MIN)}
                aria-label={t("questionBank.decreaseCountAria")}
                className="grid h-full w-10 shrink-0 place-items-center rounded-l-lg text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                id="ai-question-count"
                inputMode="numeric"
                value={countText}
                onChange={(e) => setCountText(e.target.value.replace(/[^\d]/g, "").slice(0, 3))}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                    e.preventDefault();
                    stepCount(e.key === "ArrowUp" ? 1 : -1);
                  }
                }}
                disabled={generating}
                aria-invalid={!!countError}
                aria-describedby={countError ? "ai-question-count-error" : undefined}
                className="h-full min-w-0 flex-1 bg-transparent text-center text-[14px] font-semibold tabular-nums text-slate-900 outline-none"
              />
              <button
                type="button"
                onClick={() => stepCount(1)}
                disabled={generating || (!countError && count >= COUNT_MAX)}
                aria-label={t("questionBank.increaseCountAria")}
                className="grid h-full w-10 shrink-0 place-items-center rounded-r-lg text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {countError ? (
              <p id="ai-question-count-error" className="mt-1 text-[12px] font-medium text-rose-600">
                {countError}
              </p>
            ) : (
              count > 10 && <p className="mt-1 text-[12px] text-slate-500">{t("questionBank.twoQuotasHint")}</p>
            )}
          </div>
          <Segmented label={t("questionBank.questionTypeLabel")} value={mode} options={modeOptions} disabled={generating} onChange={setMode} />
        </div>

        {generating && (
          <div className="flex items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-3 text-[12.5px] text-slate-700" role="status">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
            <span>
              {slow
                ? t("questionBank.aiSlowHint")
                : count > 10
                  ? t("questionBank.aiGeneratingLong", { count })
                  : t("questionBank.aiGeneratingShort", { count })}
            </span>
          </div>
        )}
        {error && !generating && <p role="alert" className="text-[13px] text-rose-600">{error}</p>}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={generating}
            className="h-10 rounded-lg px-4 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={generate}
            disabled={!lesson || tooShort || !!countError || generating}
            className="flex h-10 items-center gap-2 rounded-lg bg-brand text-white hover:bg-brand-hover px-4 text-[13.5px] font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {generating ? t("questionBank.aiGeneratingBtn") : t("questionBank.aiGenerateSubmitBtn")}
          </button>
        </div>
      </div>
    </Modal>
  );
}

type ChoiceDraft = { content: string; isCorrect: boolean };
type Edit = { content: string; questionType: QuestionTypeKey; choices: ChoiceDraft[]; explanation: string };

function validate(edit: Edit, t: TranslateFn, locale: string): string {
  if (!edit.content.trim()) return t("questionBank.errEmptyQuestion");
  if (edit.choices.length < 2) return t("questionBank.errMinChoices");
  if (edit.choices.some((c) => !c.content.trim())) return t("questionBank.errEmptyChoice");
  const keys = edit.choices.map((c) => c.content.trim().toLocaleLowerCase(locale));
  if (new Set(keys).size !== keys.length) return t("questionBank.errDuplicateChoicesSimple");
  const correct = edit.choices.filter((c) => c.isCorrect).length;
  if (edit.questionType === "SINGLE" && correct !== 1) return t("questionBank.errSingleExactOne");
  if (edit.questionType === "MULTIPLE" && correct < 2) return t("questionBank.errMultiMinTwo");
  return "";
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
  notify,
}: {
  drafts: AiQuestionDraftDto[];
  loading: boolean;
  targetSet: string;
  onReviewed: (draftId: string, accepted: boolean) => void;
  onGenerate: () => void;
  notify: (message: string) => void;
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

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-14 text-[13.5px] text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-brand" /> {t("questionBank.loadingDrafts")}
      </div>
    );
  }

  if (!drafts.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-14 text-center">
        <Sparkles className="mx-auto h-9 w-9 text-slate-400" />
        <p className="mt-3 text-[14px] font-semibold text-slate-700">{t("questionBank.noDraftsTitle")}</p>
        <p className="mt-1 text-[13px] text-slate-500">{t("questionBank.noDraftsSub")}</p>
        <button
          type="button"
          onClick={onGenerate}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand text-white hover:bg-brand-hover px-4 py-2 text-[13.5px] font-semibold"
        >
          <Sparkles className="h-4 w-4" /> {t("questionBank.aiModalTitle")}
        </button>
      </div>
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
            <span className="shrink-0 text-[12px] font-medium text-slate-400">
              {t("questionBank.questionsCountShort", { count: group.items.length })}
            </span>
          </h3>
          <ul className="space-y-3">
            {group.items.map((draft) => (
              <DraftCard key={draft.id} draft={draft} setId={targetSet} onReviewed={onReviewed} notify={notify} />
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
  notify,
}: {
  draft: AiQuestionDraftDto;
  setId: string;
  onReviewed: (draftId: string, accepted: boolean) => void;
  notify: (message: string) => void;
}) {
  const { t, locale } = useI18n();
  const original: Edit = {
    content: draft.content,
    questionType: draft.questionType,
    choices: draft.choices.map((c) => ({ ...c })),
    explanation: draft.explanation,
  };
  const [edit, setEdit] = useState<Edit | null>(null);
  const [objectiveId, setObjectiveId] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState("");

  const view = edit ?? original;
  const problem = edit ? validate(edit, t, locale) : "";

  const reviewedElsewhere = (err: unknown) => {
    if (!(err instanceof ApiError) || (err.status !== 409 && err.status !== 404)) return false;
    notify(t("questionBank.alreadyReviewedToast"));
    onReviewed(draft.id, false);
    return true;
  };

  const accept = async () => {
    const data = edit ?? original;
    const invalid = validate(data, t, locale);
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
      notify(t("questionBank.addedQuestionToast"));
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
      notify(t("questionBank.rejectedDraftToast"));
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
    setEdit(
      (e) =>
        e && {
          ...e,
          choices: e.choices.map((c, i) =>
            e.questionType === "SINGLE" ? { ...c, isCorrect: i === index } : i === index ? { ...c, isCorrect: !c.isCorrect } : c,
          ),
        },
    );

  return (
    <li className={`rounded-xl border bg-white p-4 transition ${edit ? "border-blue-300 ring-4 ring-blue-50" : "border-slate-200 hover:border-slate-300"}`}>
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
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11.5px] font-semibold text-brand">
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
          className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-[14px] font-semibold leading-relaxed text-slate-900 outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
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
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                />
                <button
                  type="button"
                  onClick={() => setEdit({ ...edit, choices: edit.choices.filter((_, i) => i !== index) })}
                  disabled={edit.choices.length <= 2}
                  aria-label={t("questionBank.deleteChoiceAria", { index: index + 1 })}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 disabled:hover:bg-transparent"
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
          className="mt-1.5 flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand hover:bg-blue-50"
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

      {(error || problem) && <p role="alert" className="mt-2.5 text-[12.5px] font-medium text-rose-600">{error || problem}</p>}

      <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
        {edit ? (
          <button
            type="button"
            onClick={() => {
              setEdit(null);
              setError("");
            }}
            disabled={!!busy}
            className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" /> {t("questionBank.cancelEditBtn")}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={reject}
              disabled={!!busy}
              className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
            >
              {busy === "reject" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} {t("questionBank.rejectBtn")}
            </button>
            <button
              type="button"
              onClick={() => setEdit({ ...original, choices: original.choices.map((c) => ({ ...c })) })}
              disabled={!!busy}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Pencil className="h-4 w-4" /> {t("questionBank.editBtn")}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={accept}
          disabled={!!busy || !!problem}
          className="flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-[13px] font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CircleCheck className="h-4 w-4" />}
          {edit ? t("questionBank.saveAndAcceptBtn") : t("questionBank.acceptBtn")}
        </button>
      </div>
    </li>
  );
}
