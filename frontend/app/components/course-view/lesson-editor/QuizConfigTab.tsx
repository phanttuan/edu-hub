"use client";

import { useId } from "react";
import type { AnswerReviewMode } from "@/lib/types/quiz";
import { ANSWER_REVIEW_LABEL } from "@/lib/types/quiz";
import type { ModuleDto } from "@/lib/types/learning-content";
import { ATTEMPT_GRADING_OPTIONS } from "@/lib/quiz-utils";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import { uploadContentAttachment, uploadContentImage } from "@/lib/api/learning-content-api";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Checkbox, Field, Fieldset } from "../form-controls";
import { ANSWER_REVIEW_MODES, dateInputClass, inputClass, selectClass } from "./editor-shared";
import type { EditorCore } from "./useEditorCore";
import type { QuizEditor } from "./useQuizEditor";

/** Tab "Cấu hình" của trình soạn đề: thông tin chung, thời gian, lượt làm, xáo trộn, chấm điểm / xem lại */
export default function QuizConfigTab({
  courseId,
  core,
  quiz,
  modules,
  moduleValue,
}: {
  courseId: string;
  core: EditorCore;
  quiz: QuizEditor;
  modules: ModuleDto[] | null;
  moduleValue: string;
}) {
  const { t } = useI18n();
  const id = useId();
  const { errors, clearError, markDirty } = core;
  const locked = quiz.locked;
  /** Gán giá trị + xóa lỗi ô + đánh dấu có thay đổi */
  const edit = <T,>(setter: (v: T) => void, errorKey?: string) => (value: T) => {
    setter(value);
    if (errorKey) clearError(errorKey);
    markDirty();
  };

  return (
    <>
      <Fieldset title={t("lessonEditor.sectionGeneral")}>
        <Field label={t("lessonEditor.quizNameLabel")} required error={errors.title} htmlFor={`${id}-title`}>
          <input
            id={`${id}-title`}
            value={core.title}
            onChange={(e) => edit(core.setTitle, "title")(e.target.value)}
            maxLength={255}
            disabled={locked}
            placeholder={t("lessonEditor.quizNamePlaceholder")}
            className={inputClass}
          />
        </Field>

        {modules && (
          <Field label={t("lessonEditor.topicLabel")} required htmlFor={`${id}-module`}>
            <select
              id={`${id}-module`}
              value={moduleValue}
              onChange={(e) => edit(core.setModuleId)(e.target.value)}
              disabled={locked}
              className={selectClass}
            >
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label={t("lessonEditor.instructionsLabel")}>
          <div className={locked ? "pointer-events-none opacity-60" : ""}>
            <RichTextEditor
              ariaLabel={t("lessonEditor.instructionsLabel")}
              value={quiz.instructions}
              onChange={edit(quiz.setInstructions)}
              onUploadImage={(file, options) => uploadContentImage(courseId, file, options)}
              onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
              placeholder={t("lessonEditor.instructionsPlaceholder")}
              minHeight={160}
            />
          </div>
        </Field>
      </Fieldset>

      <Fieldset title={t("lessonEditor.sectionQuizTiming")}>
        <Field label={t("lessonEditor.quizWindowLabel")} required error={errors.openAt || errors.dueAt}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.openTimeLabel")}</span>
              <input
                type="datetime-local"
                value={core.openAt}
                onChange={(e) => edit(core.setOpenAt, "openAt")(e.target.value)}
                disabled={locked}
                className={dateInputClass(!!errors.openAt)}
              />
              <span className="mt-1.5 block text-[12.5px] text-slate-600">{t("lessonEditor.quizOpenHint")}</span>
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.quizCloseLabel")}</span>
              <input
                type="datetime-local"
                value={core.dueAt}
                onChange={(e) => edit(core.setDueAt, "dueAt")(e.target.value)}
                disabled={locked}
                className={dateInputClass(!!errors.dueAt)}
              />
              <span className="mt-1.5 block text-[12.5px] text-slate-600">{t("lessonEditor.quizCloseHint")}</span>
            </label>
          </div>
        </Field>

        <Field label={t("lessonEditor.durationLabel")} error={errors.duration} hint={t("lessonEditor.durationHint")} htmlFor={`${id}-duration`}>
          <input
            id={`${id}-duration`}
            type="number"
            min="1"
            step="1"
            value={quiz.duration}
            onChange={(e) => edit(quiz.setDuration, "duration")(e.target.value)}
            disabled={locked}
            placeholder={t("lessonEditor.durationPlaceholder")}
            className={cn(inputClass, "max-w-sm")}
          />
        </Field>

        <Field
          label={t("lessonEditor.maxAttemptsLabel")}
          required
          error={errors.maxAttempts}
          hint={t("lessonEditor.maxAttemptsHint")}
          htmlFor={`${id}-attempts`}
        >
          <input
            id={`${id}-attempts`}
            type="number"
            min="1"
            step="1"
            value={quiz.maxAttempts}
            onChange={(e) => edit(quiz.setMaxAttempts, "maxAttempts")(e.target.value)}
            disabled={locked}
            className={cn(inputClass, "max-w-sm")}
          />
        </Field>

        {Number(quiz.maxAttempts) >= 2 && (
          <Field label={t("lessonEditor.gradingMethodLabel")} required hint={t("lessonEditor.gradingMethodHint")}>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("lessonEditor.gradingMethodLabel")}>
              {ATTEMPT_GRADING_OPTIONS.map((opt) => {
                const active = quiz.attemptGrading === opt.value;
                const optionId = `${id}-grading-${opt.value}`;
                return (
                  <div
                    key={opt.value}
                    className={cn(
                      "flex items-start gap-2.5 rounded-xl border px-3.5 py-3 transition",
                      active ? "border-brand bg-brand-soft/60 ring-2 ring-brand/15" : "border-slate-200 hover:border-slate-300",
                      locked && "opacity-60",
                    )}
                  >
                    <input
                      id={optionId}
                      type="radio"
                      name={`${id}-attemptGrading`}
                      value={opt.value}
                      checked={active}
                      disabled={locked}
                      aria-describedby={`${optionId}-hint`}
                      onChange={() => edit(quiz.setAttemptGrading)(opt.value)}
                      className="mt-0.5 h-4 w-4 border-slate-300 text-brand focus:ring-brand"
                    />
                    <label htmlFor={optionId} className={cn("min-w-0", locked ? "cursor-not-allowed" : "cursor-pointer")}>
                      <span className="block text-[13.5px] font-semibold text-slate-800">{opt.label}</span>
                      <span id={`${optionId}-hint`} className="mt-0.5 block text-[12px] leading-snug text-slate-600">
                        {opt.hint}
                      </span>
                    </label>
                  </div>
                );
              })}
            </div>
          </Field>
        )}
      </Fieldset>

      <Fieldset title={t("lessonEditor.sectionShuffle")}>
        <Field label={t("lessonEditor.antiCheatLabel")} hint={t("lessonEditor.antiCheatHint")}>
          <div className="space-y-3">
            <Checkbox
              checked={quiz.shuffleQuestions}
              onChange={edit(quiz.setShuffleQuestions)}
              disabled={locked}
              label={t("lessonEditor.shuffleQuestionsLabel")}
            />
            <Checkbox
              checked={quiz.shuffleChoices}
              onChange={edit(quiz.setShuffleChoices)}
              disabled={locked}
              label={t("lessonEditor.shuffleChoicesLabel")}
            />
          </div>
        </Field>
      </Fieldset>

      <Fieldset title={t("lessonEditor.sectionScoringOpts")}>
        <Field label={t("lessonEditor.scoringFieldLabel")}>
          <div className="space-y-3">
            <Checkbox
              checked={quiz.scoring}
              onChange={edit(quiz.setScoring)}
              disabled={quiz.questionsLocked}
              label={t("lessonEditor.syncGradebookLabel")}
              hint={t("lessonEditor.syncGradebookHint")}
            />
            <Checkbox
              checked={quiz.allowResponseReview}
              onChange={edit(quiz.setAllowResponseReview)}
              disabled={locked}
              label={t("lessonEditor.allowResponseReviewLabel")}
              hint={t("lessonEditor.allowResponseReviewHint")}
            />
            <label className="block">
              <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.revealAnswersLabel")}</span>
              <select
                value={quiz.answerReview}
                disabled={locked}
                onChange={(e) => edit(quiz.setAnswerReview)(e.target.value as AnswerReviewMode)}
                className={cn(selectClass, "mt-1.5")}
              >
                {ANSWER_REVIEW_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {ANSWER_REVIEW_LABEL[mode]}
                  </option>
                ))}
              </select>
              <span className="mt-1.5 block text-[12.5px] text-slate-600">{t("lessonEditor.revealAnswersHint")}</span>
            </label>
          </div>
        </Field>
      </Fieldset>
    </>
  );
}
