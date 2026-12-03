"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import type { QuestionBankQuestionDto, QuestionSetDto, QuestionTypeKey } from "@/lib/types/quiz";
import { createQuestionBankQuestion, formatQuizApiError } from "@/lib/api/quiz-api";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

const fieldClass =
  "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15";
const labelClass = "mb-1.5 block text-[13px] font-semibold text-slate-700";

/**
 * Tạo nhanh một câu hỏi trắc nghiệm ngay trong trình soạn đề: câu hỏi được lưu vào ngân hàng (bộ câu hỏi tùy chọn)
 * rồi chọn luôn vào đề.
 */
export default function NewQuestionForm({
  bankSets,
  defaultSetId,
  onClose,
  onCreated,
}: {
  bankSets: QuestionSetDto[];
  defaultSetId: string;
  onClose: () => void;
  onCreated: (question: QuestionBankQuestionDto, score: number, setId?: string) => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [content, setContent] = useState("");
  const [type, setType] = useState<QuestionTypeKey>("SINGLE");
  const [score, setScore] = useState("1");
  const [setId, setSetId] = useState(defaultSetId);
  const [choices, setChoices] = useState([
    { content: "", isCorrect: true },
    { content: "", isCorrect: false },
  ]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  // Mở form → đưa con trỏ vào ô nội dung câu hỏi (thay cho autoFocus — chỉ một lần khi mở)
  const contentRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => contentRef.current?.focus({ preventScroll: true }), []);

  const changeType = (next: QuestionTypeKey) => {
    setType(next);
    if (next === "SINGLE") {
      // Một đáp án đúng: giữ đáp án đúng đầu tiên
      setChoices((prev) => {
        const keep = Math.max(0, prev.findIndex((c) => c.isCorrect));
        return prev.map((c, i) => ({ ...c, isCorrect: i === keep }));
      });
    }
  };

  const toggleCorrect = (index: number) =>
    setChoices((prev) =>
      prev.map((c, i) => (type === "SINGLE" ? { ...c, isCorrect: i === index } : i === index ? { ...c, isCorrect: !c.isCorrect } : c)),
    );

  const validate = (): string => {
    if (!content.trim()) return t("lessonEditor.errQContentRequired");
    if (choices.length < 2) return t("lessonEditor.errQMinChoices");
    if (choices.some((c) => !c.content.trim())) return t("lessonEditor.errQChoiceEmpty");
    const correct = choices.filter((c) => c.isCorrect).length;
    if (correct === 0) return t("lessonEditor.errQNeedCorrect");
    if (type === "SINGLE" && correct !== 1) return t("lessonEditor.errQSingleOneCorrect");
    if (type === "MULTIPLE" && correct < 2) return t("lessonEditor.errQMultiTwoCorrect");
    const value = Number(score);
    if (!Number.isFinite(value) || value < 0.01) return t("lessonEditor.errQScoreMin");
    return "";
  };

  const create = async () => {
    const problem = validate();
    setError(problem);
    if (problem) return;
    setCreating(true);
    try {
      const value = Number(score);
      const targetSetId = setId || undefined;
      const created = await createQuestionBankQuestion({
        content: content.trim(),
        questionType: type,
        defaultScore: value,
        ...(targetSetId ? { setId: targetSetId } : {}),
        choices: choices.map((c) => ({ content: c.content.trim(), isCorrect: c.isCorrect })),
      });
      onCreated(created, value, targetSetId);
      onClose();
    } catch (err) {
      setError(formatQuizApiError(err, t("lessonEditor.errCreateQuestion")));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs" role="group" aria-labelledby={`${id}-heading`}>
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div>
          <p id={`${id}-heading`} className="text-[15px] font-bold text-slate-900">
            {t("lessonEditor.newQModalHeading")}
          </p>
          <p className="mt-0.5 text-[12.5px] text-slate-600">{t("lessonEditor.newQModalSub")}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("lessonEditor.closeFormAria")}
          className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div>
        <label htmlFor={`${id}-content`} className={labelClass}>
          {t("lessonEditor.qContentLabel")} <span className="text-danger">*</span>
        </label>
        <textarea
          id={`${id}-content`}
          ref={contentRef}
          value={content}
          onChange={(e) => {
            setContent(e.target.value);
            setError("");
          }}
          rows={3}
          maxLength={5000}
          placeholder={t("lessonEditor.qContentPlaceholder")}
          className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor={`${id}-type`} className={labelClass}>
            {t("lessonEditor.qTypeLabel")}
          </label>
          <select id={`${id}-type`} value={type} onChange={(e) => changeType(e.target.value as QuestionTypeKey)} className={fieldClass}>
            <option value="SINGLE">{t("lessonEditor.qTypeSingle")}</option>
            <option value="MULTIPLE">{t("lessonEditor.qTypeMultiple")}</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-score`} className={labelClass}>
            {t("lessonEditor.defaultScoreLabel")}
          </label>
          <input
            id={`${id}-score`}
            type="number"
            min="0.01"
            step="0.01"
            value={score}
            onChange={(e) => {
              setScore(e.target.value);
              setError("");
            }}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor={`${id}-set`} className={labelClass}>
            {t("lessonEditor.questionSetLabel")}
          </label>
          <select id={`${id}-set`} value={setId} onChange={(e) => setSetId(e.target.value)} className={fieldClass}>
            <option value="">{t("lessonEditor.unfiledSet")}</option>
            {bankSets.map((set) => (
              <option key={set.id} value={set.id}>
                {set.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div>
            <legend className="text-[13px] font-semibold text-slate-700">
              {t("lessonEditor.choicesLabel")} <span className="text-danger">*</span>
            </legend>
            <p className="mt-0.5 text-[12px] text-slate-600">
              {type === "SINGLE" ? t("lessonEditor.singleChoiceHint") : t("lessonEditor.multiChoiceHint")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setChoices((prev) => [...prev, { content: "", isCorrect: false }])}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> {t("lessonEditor.addChoiceBtn")}
          </button>
        </div>

        <div className="space-y-2">
          {choices.map((choice, index) => {
            const letter = String.fromCharCode(65 + index);
            return (
              <div key={index} className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2">
                <input
                  type={type === "SINGLE" ? "radio" : "checkbox"}
                  name={`${id}-correct`}
                  checked={choice.isCorrect}
                  onChange={() => toggleCorrect(index)}
                  aria-label={t("lessonEditor.markCorrectAria", { letter })}
                  title={t("lessonEditor.markCorrectTitle")}
                  className="h-4 w-4 shrink-0 accent-brand"
                />
                <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[11.5px] font-bold text-slate-600">
                  {letter}
                </span>
                <input
                  value={choice.content}
                  onChange={(e) => setChoices((prev) => prev.map((item, i) => (i === index ? { ...item, content: e.target.value } : item)))}
                  aria-label={t("lessonEditor.choicePlaceholder", { letter })}
                  placeholder={t("lessonEditor.choicePlaceholder", { letter })}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
                />
                {choice.isCorrect && (
                  <span className="hidden shrink-0 items-center gap-1 text-[11.5px] font-semibold text-emerald-700 sm:flex">
                    <Check className="h-3.5 w-3.5" aria-hidden /> {t("lessonEditor.correctShort")}
                  </span>
                )}
                <button
                  type="button"
                  disabled={choices.length <= 2}
                  onClick={() => setChoices((prev) => prev.filter((_, i) => i !== index))}
                  aria-label={t("lessonEditor.removeChoiceTitle")}
                  title={t("lessonEditor.removeChoiceTitle")}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-danger-soft hover:text-red-600 disabled:opacity-30"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            );
          })}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[13px] font-medium text-red-700">
          {error}
        </p>
      )}

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
        <Button variant="ghost" onClick={onClose} disabled={creating}>
          {t("lessonEditor.cancel")}
        </Button>
        <Button onClick={() => void create()} loading={creating}>
          {t("lessonEditor.saveQuestionBtn")}
        </Button>
      </div>
    </div>
  );
}
