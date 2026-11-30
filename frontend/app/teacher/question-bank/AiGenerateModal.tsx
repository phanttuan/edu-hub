"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Sparkles } from "lucide-react";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { Button, Dialog } from "@/components/ui";
import { JobProgress } from "@/components/ui/JobProgress";
import { toast } from "@/components/ui/Toast";
import { fetchAllMyCourses } from "@/lib/api/course-api";
import { fetchCourseContent } from "@/lib/api/learning-content-api";
import { startAiQuestionGeneration } from "@/lib/api/quiz-api";
import { describeAiError } from "@/app/components/course-view/ai-job/ai-errors";
import { aiJobStorageKey } from "@/app/components/course-view/ai-job/ai-job-storage";
import { useStoredAiJob } from "@/app/components/course-view/ai-job/use-stored-ai-job";
import { readableLessonFile } from "@/lib/lesson-files";
import { translate, useI18n } from "@/lib/i18n";
import type { CourseDto } from "@/lib/types/course";
import type { AiGenerationMode, GenerateAiQuestionsResult } from "@/lib/types/quiz";
import { aiCountError } from "./question-bank-utils";

const LESSON_MIN_CHARS = 200;
const COUNT_MIN = 1;
const COUNT_MAX = 20;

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
              value === option.value ? "bg-white text-brand shadow-xs" : "text-muted hover:text-slate-800"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Hộp sinh câu hỏi nháp bằng AI từ một bài học (CH-157). NC-A3: máy chủ nhận việc (202 `jobId`) rồi chạy nền —
 * hộp hiện tiến độ, cho hủy; 409 = bài học đang có lần sinh khác; hết lượt AI giữa chừng → kết quả `QUOTA_EXCEEDED`.
 */
export function AiGenerateModal({
  initialCourseId,
  initialLessonId,
  onClose,
  onGenerated,
}: {
  initialCourseId?: string;
  initialLessonId?: string;
  onClose: () => void;
  onGenerated: (result: GenerateAiQuestionsResult, requested: number) => void;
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
  const countProblem = aiCountError(countText, COUNT_MIN, COUNT_MAX);
  const countError = countProblem ? t(countProblem.key, countProblem.params) : "";
  const stepCount = (delta: number) => {
    const base = Number.isFinite(count) && /^\d+$/.test(countText.trim()) ? count : 5;
    setCountText(String(Math.min(COUNT_MAX, Math.max(COUNT_MIN, base + delta))));
  };
  const [mode, setMode] = useState<AiGenerationMode>("SINGLE");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const modules = useMemo(() => {
    const groups = new Map<string, LessonOption[]>();
    for (const lesson of lessons ?? []) groups.set(lesson.moduleTitle, [...(groups.get(lesson.moduleTitle) ?? []), lesson]);
    return [...groups.entries()];
  }, [lessons]);
  const lesson = lessons?.find((l) => l.id === lessonId);
  const tooShort = !!lesson && lesson.chars < LESSON_MIN_CHARS;

  // NC-D1: nhớ jobId theo bài học trong sessionStorage — tải lại trang / mở lại hộp với cùng bài học vẫn thấy tiến độ.
  // Hook tự làm mới số lượt AI sau mỗi lần chạy.
  const aiJob = useStoredAiJob<GenerateAiQuestionsResult>(aiJobStorageKey("ai-questions", lessonId || "none"), {
    onSuccess: (result) => onGenerated(result, result.requested || count),
    onFailure: ({ message, cancelled }) => {
      if (cancelled) toast.info(t("questionBank.aiCancelledToast"));
      else toast.error(message || t("questionBank.aiErrGenerateFailed"));
    },
  });
  const generating = starting || aiJob.running;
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

  const generate = async () => {
    if (!lesson || tooShort || countError) return;
    setStarting(true);
    setError("");
    try {
      await aiJob.start(() => startAiQuestionGeneration(lesson.id, { count, mode }));
    } catch (err) {
      const info = describeAiError(err, t("questionBank.aiErrGenerateFailed"));
      if (info.kind === "conflict") {
        // Bài học đang có lần sinh khác chạy dở (có thể ở thẻ khác) — chờ lần đó xong rồi xem danh sách chờ duyệt
        toast.error(t("questionBank.aiRunningElsewhereTitle"), info.message);
      } else if (info.kind === "quota") {
        toast.error(info.message);
      } else if (info.kind !== "cancelled") {
        setError(info.message);
      }
    } finally {
      setStarting(false);
    }
  };

  const field =
    "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] text-slate-800 outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft disabled:bg-slate-50";

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!generating}
      size="md"
      title={t("questionBank.aiModalTitle")}
      description={t("questionBank.aiModalDesc")}
      footer={
        <>
          <AiQuotaBadge className="mr-auto self-center" />
          <Button variant="secondary" onClick={onClose} disabled={generating}>
            {t("common.cancel")}
          </Button>
          <Button variant="ai" icon={Sparkles} onClick={generate} loading={generating} disabled={!lesson || tooShort || !!countError}>
            {generating ? t("questionBank.aiGeneratingBtn") : t("questionBank.aiGenerateSubmitBtn")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {loadError && (
          <p role="alert" className="text-[13px] text-danger">
            {loadError}
          </p>
        )}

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
            <select value={lessonId} onChange={(e) => setLessonId(e.target.value)} disabled={!lessons || !lessons.length || generating} className={field}>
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
              {t("questionBank.aiCountField")} <span className="font-normal text-slate-500">({COUNT_MIN}–{COUNT_MAX})</span>
            </label>
            <div
              className={`flex h-10 items-center rounded-lg border bg-white transition focus-within:ring-4 ${
                countError ? "border-rose-300 focus-within:border-rose-400 focus-within:ring-rose-100" : "border-slate-300 focus-within:border-brand focus-within:ring-brand-soft"
              }`}
            >
              <button
                type="button"
                onClick={() => stepCount(-1)}
                disabled={generating || (!countError && count <= COUNT_MIN)}
                aria-label={t("questionBank.decreaseCountAria")}
                className="grid h-full w-10 shrink-0 place-items-center rounded-l-lg text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <Minus className="h-4 w-4" aria-hidden />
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
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </div>
            {countError ? (
              <p id="ai-question-count-error" className="mt-1 text-[12px] font-medium text-danger">
                {countError}
              </p>
            ) : (
              count > 10 && <p className="mt-1 text-[12px] text-muted">{t("questionBank.twoQuotasHint")}</p>
            )}
          </div>
          <Segmented label={t("questionBank.questionTypeLabel")} value={mode} options={modeOptions} disabled={generating} onChange={setMode} />
        </div>

        {aiJob.running && (
          <JobProgress
            status={aiJob.job.status ?? "PENDING"}
            progress={aiJob.job.progress}
            label={count > 10 ? t("questionBank.aiGeneratingLong", { count }) : t("questionBank.aiGeneratingShort", { count })}
            onCancel={() => void aiJob.job.cancel().catch((err) => toast.fromError(err, t("questionBank.aiErrGenerateFailed")))}
            cancelling={aiJob.job.cancelling}
          />
        )}
        {error && !generating && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
