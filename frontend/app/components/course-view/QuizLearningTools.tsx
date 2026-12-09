"use client";

import { useId, useState } from "react";
import { Sparkles } from "lucide-react";
import { apiFetch, apiFetchRaw } from "@/lib/api/http-client";
import { Button } from "@/components/ui";
import { JobProgress } from "@/components/ui/JobProgress";
import { toast } from "@/components/ui/Toast";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { aiJobStorageKey } from "./ai-job/ai-job-storage";
import { describeAiError } from "./ai-job/ai-errors";
import { useStoredAiJob } from "./ai-job/use-stored-ai-job";
import { translate, useI18n } from "@/lib/i18n";

export type LearningQuiz = { id: string; title: string; status: string; moduleId: string; openAt: string; scoringEnabled: boolean; questions: { id: string; content: string; skill?: string }[] };
const button = "inline-flex h-8 items-center gap-1.5 rounded-lg border border-brand/30 bg-white px-3 text-[13px] font-semibold text-brand hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-50";
const input = "min-w-0 rounded-lg border border-line bg-white px-3 py-1.5 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20";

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

  // NC-D1: gợi ý nhãn chạy qua hàng đợi AI; jobId nhớ theo câu hỏi để mở lại trang vẫn nhận được gợi ý
  const suggestion = useStoredAiJob<{ name: string }>(aiJobStorageKey("quiz-skill", courseId, questionId), {
    onSuccess: (result) => {
      if (!result?.name) return;
      setLabel(result.name);
      setMessage(translate("quizLearning.suggestSkillDone"));
    },
    onFailure: ({ message: reason, cancelled }) =>
      setMessage(cancelled ? translate("quizLearning.suggestSkillCancelled") : reason),
  });
  const aiRunning = busy || suggestion.running;

  async function suggest() {
    setBusy(true);
    setMessage("");
    try {
      await suggestion.start(() =>
        apiFetch(`/courses/${courseId}/learning-analysis/questions/${questionId}/suggest-skill`, {
          method: "POST",
          skipAuthRedirect: true,
        }),
      );
    } catch (error) {
      const info = describeAiError(error, translate("quizLearning.actionFailed"));
      if (info.kind === "quota") toast.error(info.message);
      if (info.kind !== "cancelled") setMessage(info.message);
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setMessage("");
    try {
      const name = label.trim();
      await requestLearning(courseId, `questions/${questionId}/skill`, "PUT", { name });
      onSaved(name);
      setMessage(translate("quizLearning.savedSkill"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : translate("quizLearning.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <details className="mt-3 text-sm">
    <summary className="cursor-pointer font-medium text-brand">{skill ? t("quizLearning.skillSummaryWithVal", { skill }) : t("quizLearning.attachSkill")}</summary>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input className={input} aria-label={t("quizLearning.skillNameAria")} placeholder={t("quizLearning.skillPlaceholder")}
        list={list} maxLength={120} value={label} disabled={suggestion.running} onChange={(event) => setLabel(event.target.value)} />
      <datalist id={list}>{catalog.map((name) => <option key={name} value={name} />)}</datalist>
      <Button variant="ai" size="sm" icon={Sparkles} loading={aiRunning} disabled={aiRunning} onClick={() => void suggest()}>
        {t("quizLearning.suggestSkillBtn")}
      </Button>
      <button type="button" className={button} disabled={aiRunning || !label.trim()} onClick={() => void save()}>{t("quizLearning.saveSkillBtn")}</button>
      <AiQuotaBadge />
    </div>
    {suggestion.running && (
      <JobProgress
        className="mt-2 p-3"
        status={suggestion.job.status}
        progress={suggestion.job.progress}
        error={suggestion.job.error}
        label={t("quizLearning.suggestSkillJobLabel")}
        cancelling={suggestion.job.cancelling}
        onCancel={() => void suggestion.job.cancel().catch((err) => toast.fromError(err, t("jobs.cancelFailed")))}
      />
    )}
    {message && <p role="status" className="mt-2">{message}</p>}
  </details>;
}
