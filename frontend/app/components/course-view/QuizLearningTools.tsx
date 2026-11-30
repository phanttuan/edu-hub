"use client";

import { useId, useState } from "react";
import { Sparkles } from "lucide-react";
import { apiFetchRaw } from "@/lib/api/http-client";
import { translate, useI18n } from "@/lib/i18n";

export type LearningQuiz = { id: string; title: string; status: string; moduleId: string; openAt: string; scoringEnabled: boolean; questions: { id: string; content: string; skill?: string }[] };
const button = "inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50";
/** Nút gọi AI: cùng kiểu với mọi nút AI khác trong hệ thống */
const aiButton = "inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white hover:bg-brand-hover disabled:opacity-50";
const input = "min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

export async function requestLearning<T>(courseId: string, path: string, method: "GET" | "POST" | "PUT" = "GET", body?: object) {
  const response = await apiFetchRaw(`/courses/${courseId}/learning-analysis/${path}`, {
    method, body: body ? JSON.stringify(body) : undefined, cache: "no-store", skipAuthRedirect: true,
  });
  const result: { data: T } = await response.json();
  return result.data;
}

export function QuizSkill({ courseId, questionId, skill, catalog, onSaved }: {
  courseId: string;
  questionId: string;
  skill?: string;
  catalog: string[];
  onSaved: (name: string) => void;
}) {
  const { t } = useI18n();
  const list = useId();
  const [label, setLabel] = useState(skill ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function apply(suggest: boolean) {
    setBusy(true);
    setMessage("");
    try {
      if (suggest) {
        setLabel((await requestLearning<{ name: string }>(courseId, `questions/${questionId}/suggest-skill`, "POST")).name);
      } else {
        const name = label.trim();
        await requestLearning(courseId, `questions/${questionId}/skill`, "PUT", { name });
        onSaved(name);
        setMessage(translate("quizLearning.savedSkill"));
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : translate("quizLearning.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <details className="mt-3 text-sm">
    <summary className="cursor-pointer font-medium text-blue-800">{skill ? t("quizLearning.skillSummaryWithVal", { skill }) : t("quizLearning.attachSkill")}</summary>
    <div className="mt-2 flex flex-wrap gap-2">
      <input className={input} aria-label={t("quizLearning.skillNameAria")} placeholder={t("quizLearning.skillPlaceholder")}
        list={list} maxLength={120} value={label} onChange={(event) => setLabel(event.target.value)} />
      <datalist id={list}>{catalog.map((name) => <option key={name} value={name} />)}</datalist>
      <button type="button" className={aiButton} disabled={busy} onClick={() => void apply(true)}>
        <Sparkles className="h-4 w-4" aria-hidden /> {t("quizLearning.suggestSkillBtn")}
      </button>
      <button type="button" className={button} disabled={busy || !label.trim()} onClick={() => void apply(false)}>{t("quizLearning.saveSkillBtn")}</button>
    </div>
    {message && <p role="status" className="mt-2">{message}</p>}
  </details>;
}
