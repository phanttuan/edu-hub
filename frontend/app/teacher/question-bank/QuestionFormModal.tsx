"use client";

import { useId, useMemo, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import QuestionContent, { QUESTION_MARKDOWN_HEADER, QUESTION_MARKDOWN_PREFIX } from "@/components/content/QuestionContent";
import { Button, Dialog } from "@/components/ui";
import { createQuestionBankQuestion, updateQuestionBankQuestion } from "@/lib/api/quiz-api";
import { BLOOM_META } from "@/lib/learning-objectives";
import { useI18n } from "@/lib/i18n";
import type { QuestionBankQuestionDto, QuestionObjectiveOptionDto, QuestionSetDto, QuestionTypeKey } from "@/lib/types/quiz";
import { changeChoicesForType, toggleCorrectChoice, validateQuestionForm, type ChoiceDraft } from "./question-bank-utils";

const fieldClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft";
const labelClass = "mb-1.5 block text-[13px] font-semibold text-slate-700";

/** Hộp tạo / sửa câu hỏi trong ngân hàng (sửa câu đã dùng trong đề → máy chủ tạo phiên bản mới) */
export default function QuestionFormModal({
  question,
  sets,
  objectives,
  defaultSetId,
  onClose,
  onSaved,
}: {
  question: QuestionBankQuestionDto | null;
  sets: QuestionSetDto[];
  objectives: QuestionObjectiveOptionDto[];
  defaultSetId: string | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const formId = useId();
  const [markdown, setMarkdown] = useState(() => QUESTION_MARKDOWN_HEADER.test(question?.content ?? ""));
  const [content, setContent] = useState(() => (question?.content ?? "").replace(QUESTION_MARKDOWN_HEADER, ""));
  const markdownPrefix = markdown ? QUESTION_MARKDOWN_PREFIX : "";
  const [questionType, setQuestionType] = useState<QuestionTypeKey>(question?.questionType ?? "SINGLE");
  const [defaultScore, setDefaultScore] = useState(question?.defaultScore ?? "1");
  const [setId, setSetId] = useState(question ? (question.setId ?? "") : (defaultSetId ?? ""));
  const [choices, setChoices] = useState<ChoiceDraft[]>(
    question
      ? question.choices.map((choice) => ({ content: choice.content, isCorrect: choice.isCorrect }))
      : [
          { content: "", isCorrect: true },
          { content: "", isCorrect: false },
        ],
  );
  const [explanation, setExplanation] = useState(question?.explanation ?? "");
  const [objectiveId, setObjectiveId] = useState(question?.objective?.id ?? "");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const objectiveGroups = useMemo(() => {
    void locale; // nhãn Bloom đổi theo ngôn ngữ
    const groups = new Map<string, { label: string; items: { id: string; label: string }[] }>();
    for (const o of objectives) {
      const group = groups.get(o.moduleId) ?? { label: `${o.courseCode} · ${o.moduleTitle}`, items: [] };
      group.items.push({ id: o.id, label: `${BLOOM_META[o.bloomLevel].label} · ${o.content}` });
      groups.set(o.moduleId, group);
    }
    return [...groups.values()];
  }, [objectives, locale]);

  const attached = question?.objective && !objectives.some((o) => o.id === question.objective!.id) ? question.objective : null;
  const isUsed = (question?.usageCount ?? 0) > 0;

  const changeType = (next: QuestionTypeKey) => {
    setQuestionType(next);
    setChoices((prev) => changeChoicesForType(prev, next));
  };

  const submit = async () => {
    const problem = validateQuestionForm({ content, questionType, choices, defaultScore }, locale);
    if (problem) {
      setFormError(t(problem.key, problem.params));
      return;
    }
    const trimmedContent = content.trim();
    const normalizedChoices = choices.map((choice) => ({ content: choice.content.trim(), isCorrect: choice.isCorrect }));
    const score = Number(defaultScore);

    setSaving(true);
    setFormError("");
    try {
      if (question) {
        const updated = await updateQuestionBankQuestion(question.id, {
          content: markdownPrefix + trimmedContent,
          questionType,
          defaultScore: score,
          setId: setId || null,
          explanation: explanation.trim(),
          objectiveId: objectiveId || null,
          choices: normalizedChoices,
        });
        await onSaved(
          updated.version > question.version
            ? t("questionBank.savedNewVersionToast", { version: updated.version })
            : t("questionBank.updatedQuestionToast"),
        );
      } else {
        await createQuestionBankQuestion({
          content: markdownPrefix + trimmedContent,
          questionType,
          defaultScore: score,
          ...(setId ? { setId } : {}),
          ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
          ...(objectiveId ? { objectiveId } : {}),
          choices: normalizedChoices,
        });
        await onSaved(t("questionBank.addedQuestionToast"));
      }
    } catch (err) {
      setFormError((err instanceof Error && err.message.trim()) || t("questionBank.errSaveQuestion"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      size="lg"
      title={question ? t("questionBank.editQuestionTitle") : t("questionBank.createQuestionModalTitle")}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {question ? t("questionBank.saveChangesBtn") : t("questionBank.createQuestionBtn")}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="space-y-4"
      >
        {isUsed && (
          <div className="rounded-xl border border-amber-200 bg-warning-soft px-4 py-3 text-[13px] leading-relaxed text-amber-800">
            {t("questionBank.usedQuestionBanner", { count: question?.usageCount ?? 0 })}
          </div>
        )}

        <label className="block">
          <span className={labelClass}>
            {t("questionBank.questionContentLabel")} <span className="text-danger">*</span>
          </span>
          <textarea
            data-autofocus
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={3}
            maxLength={5000 - markdownPrefix.length}
            aria-describedby={markdown ? `${formId}-format-help` : undefined}
            placeholder={t("questionBank.questionContentPlaceholder")}
            className="w-full resize-y rounded-lg border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={markdown} onChange={(event) => setMarkdown(event.target.checked)} className="accent-brand" />
          {t("questionBank.markdownLabel")}
        </label>
        {markdown && (
          <>
            <p id={`${formId}-format-help`} className="text-xs text-slate-600">
              {t("questionBank.markdownHelp")}
            </p>
            {content.trim() && (
              <div className="rounded-lg border border-line p-3 text-sm">
                <p className="mb-2 font-semibold text-slate-700">{t("questionBank.previewHeading")}</p>
                <QuestionContent content={markdownPrefix + content} />
              </div>
            )}
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className={labelClass}>{t("questionBank.questionTypeLabel")}</span>
            <select value={questionType} onChange={(event) => changeType(event.target.value as QuestionTypeKey)} className={fieldClass}>
              <option value="SINGLE">{t("questionBank.typeSingle")}</option>
              <option value="MULTIPLE">{t("questionBank.typeMultiple")}</option>
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>{t("questionBank.defaultScoreLabel")}</span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={defaultScore}
              onChange={(event) => setDefaultScore(event.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>{t("questionBank.questionSetLabel")}</span>
            <select value={setId} onChange={(event) => setSetId(event.target.value)} className={fieldClass}>
              <option value="">{t("questionBank.filterUnfiled")}</option>
              {sets.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <fieldset>
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <legend className="text-[13px] font-semibold text-slate-700">
                {t("questionBank.choicesHeading")} <span className="text-danger">*</span>
              </legend>
              <p className="mt-0.5 text-[12px] text-muted">
                {questionType === "SINGLE" ? t("questionBank.singleChoiceHint") : t("questionBank.multiChoiceHint")}
              </p>
            </div>
            <Button variant="secondary" size="sm" icon={Plus} onClick={() => setChoices((prev) => [...prev, { content: "", isCorrect: false }])}>
              {t("questionBank.addChoiceBtn")}
            </Button>
          </div>

          <div className="space-y-2">
            {choices.map((choice, index) => {
              const letter = String.fromCharCode(65 + index);
              return (
                <div key={index} className="flex items-center gap-2.5 rounded-xl border border-line bg-slate-50/50 px-3 py-2">
                  <input
                    type={questionType === "SINGLE" ? "radio" : "checkbox"}
                    name={`${formId}-correct-choice`}
                    checked={choice.isCorrect}
                    onChange={() => setChoices((prev) => toggleCorrectChoice(prev, index, questionType))}
                    title={t("questionBank.markCorrectTitle")}
                    aria-label={`${t("questionBank.markCorrectTitle")} ${letter}`}
                    className="h-4 w-4 shrink-0 accent-brand"
                  />
                  <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[11.5px] font-bold text-slate-500">
                    {letter}
                  </span>
                  <input
                    value={choice.content}
                    onChange={(event) =>
                      setChoices((prev) =>
                        prev.map((item, choiceIndex) => (choiceIndex === index ? { ...item, content: event.target.value } : item)),
                      )
                    }
                    aria-label={t("questionBank.choiceContentAria", { letter })}
                    placeholder={t("questionBank.choicePlaceholder", { letter })}
                    className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
                  />
                  {choice.isCorrect && (
                    <span className="hidden shrink-0 items-center gap-1 text-[11.5px] font-semibold text-success sm:flex">
                      <Check className="h-3.5 w-3.5" aria-hidden /> {t("questionBank.correctBadge")}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={choices.length <= 2}
                    onClick={() => setChoices((prev) => prev.filter((_, choiceIndex) => choiceIndex !== index))}
                    title={t("questionBank.removeChoiceTitle")}
                    aria-label={`${t("questionBank.removeChoiceTitle")} ${letter}`}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-danger-soft hover:text-danger disabled:opacity-30"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
        </fieldset>

        <label className="block">
          <span className={labelClass}>
            {t("questionBank.explanationLabel")} <span className="font-normal text-slate-500">{t("questionBank.optionalParen")}</span>
          </span>
          <textarea
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            rows={2}
            maxLength={1500}
            placeholder={t("questionBank.explanationPlaceholder")}
            className="w-full resize-y rounded-lg border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
          />
        </label>

        {(objectiveGroups.length > 0 || attached) && (
          <label className="block">
            <span className={labelClass}>
              {t("questionBank.objectiveLabel")} <span className="font-normal text-slate-500">{t("questionBank.optionalParen")}</span>
            </span>
            <select value={objectiveId} onChange={(event) => setObjectiveId(event.target.value)} className={`${fieldClass} truncate`}>
              <option value="">{t("questionBank.noObjectiveOption")}</option>
              {attached && (
                <option value={attached.id}>
                  {BLOOM_META[attached.bloomLevel].label} · {attached.content}
                </option>
              )}
              {objectiveGroups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}

        {formError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">
            {formError}
          </p>
        )}
      </form>
    </Dialog>
  );
}
