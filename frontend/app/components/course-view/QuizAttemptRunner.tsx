"use client";

import QuestionContent from "@/components/content/QuestionContent";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, CheckSquare, ChevronLeft, ChevronRight, CloudOff, Flag, Loader2, Save, Send, Timer, WifiOff } from "lucide-react";
import type { AttemptAnswerInput, AttemptInProgressDto, AttemptQuestionDto } from "@/lib/types/quiz";
import {
  fetchQuizAttempt,
  formatQuizApiError,
  isAttemptEndedError,
  isRetryableSaveError,
  saveQuizAnswers,
  submitQuizAttempt,
} from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { formatCountdown } from "@/lib/quiz-utils";
import { formatScore } from "@/lib/assignment-utils";
import { formatDateTime } from "@/lib/format-date";
import AccessDenied from "@/app/components/common/AccessDenied";
import { toast } from "@/app/components/common/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent } from "./CourseShell";
import CourseHero, { type HeroStat } from "./CourseHero";

interface QuizAttemptRunnerProps {
  courseId: string;
  quizId: string;
  attemptId: string;
}

type SaveState = "idle" | "saving" | "saved" | "error";

const QUESTIONS_PER_PAGE = 10;
const RETRY_MAX_MS = 30_000;

interface AnswerBackup {
  answers: Record<string, string[]>;
  changedAt: number | null;
}

const backupKeyOf = (attemptId: string) => `quiz-answers:${attemptId}`;

function readBackup(attemptId: string): AnswerBackup | null {
  try {
    const raw = window.localStorage.getItem(backupKeyOf(attemptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnswerBackup;
    return parsed && typeof parsed.answers === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeBackup(attemptId: string, backup: AnswerBackup | null) {
  try {
    if (!backup || Object.keys(backup.answers).length === 0) window.localStorage.removeItem(backupKeyOf(attemptId));
    else window.localStorage.setItem(backupKeyOf(attemptId), JSON.stringify(backup));
  } catch {}
}

const sameChoices = (a: string[] | undefined, b: string[] | undefined) => {
  const x = [...(a ?? [])].sort().join(",");
  const y = [...(b ?? [])].sort().join(",");
  return x === y;
};

export default function QuizAttemptRunner({ courseId, quizId, attemptId }: QuizAttemptRunnerProps) {
  const { t, intlLocale } = useI18n();
  const router = useRouter();
  const confirm = useConfirm();
  const coursePath = coursePathOf("STUDENT", courseId);
  const quizPath = `${coursePath}/quizzes/${quizId}`;
  const resultPath = `${quizPath}/attempts/${attemptId}/result`;
  const { course } = useCourseContent(courseId);

  const [attempt, setAttempt] = useState<AttemptInProgressDto | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [connectionLost, setConnectionLost] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const flagsKey = `quiz-flags:${attemptId}`;
  const [flags, setFlags] = useState<Set<string>>(() => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem(`quiz-flags:${attemptId}`) : null;
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  const flaggedCount = flags.size;
  const toggleFlag = (id: string) => {
    setFlags((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(flagsKey, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };
  const offsetRef = useRef(0);
  const dirtyRef = useRef<Set<string>>(new Set());
  const unconfirmedRef = useRef<Set<string>>(new Set());
  const answersRef = useRef<Record<string, string[]>>({});
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const seqRef = useRef(0);
  const retryRef = useRef<{ attempts: number; timer?: number }>({ attempts: 0 });
  const flushRef = useRef<() => Promise<boolean>>(async () => true);
  const endedRef = useRef(false);
  const saveTimerRef = useRef<number | undefined>(undefined);
  const submittedRef = useRef(false);
  const lastChangedAtRef = useRef<number | null>(null);
  const autoRetryRef = useRef<{ attempts: number; timer?: number; toastShown: boolean }>({ attempts: 0, toastShown: false });

  useEffect(() => {
    let active = true;
    fetchQuizAttempt(courseId, quizId, attemptId)
      .then((res) => {
        if (!active) return;
        if (res.mode === "RESULT") {
          try {
            window.localStorage.removeItem(flagsKey);
          } catch {}
          writeBackup(attemptId, null);
          router.replace(resultPath);
          return;
        }
        offsetRef.current = new Date(res.attempt.serverTime).getTime() - Date.now();
        setNow(Date.now() + offsetRef.current);
        setAttempt(res.attempt);
        const server: Record<string, string[]> = Object.fromEntries(res.attempt.questions.map((q) => [q.id, q.selectedChoiceIds]));
        const backup = readBackup(attemptId);
        let restored = 0;
        if (backup) {
          for (const [id, choiceIds] of Object.entries(backup.answers)) {
            if (!(id in server) || sameChoices(server[id], choiceIds)) continue;
            server[id] = choiceIds;
            dirtyRef.current.add(id);
            unconfirmedRef.current.add(id);
            restored++;
          }
          if (backup.changedAt) lastChangedAtRef.current = backup.changedAt;
          if (!restored) writeBackup(attemptId, null);
        }
        answersRef.current = server;
        setAnswers(server);
        if (restored) toast.info(translate("quizRunner.restoredToast"), translate("quizRunner.restoredDesc", { count: restored }));
      })
      .catch((err) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setError(formatQuizApiError(err, translate("quizRunner.loadFailed")));
      });
    return () => {
      active = false;
    };
  }, [courseId, quizId, attemptId, router, resultPath, flagsKey]);

  useEffect(() => {
    const id = window.setInterval(() => setNow((prev) => (prev === null ? prev : Date.now() + offsetRef.current)), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const state = autoRetryRef.current;
    return () => window.clearTimeout(state.timer);
  }, []);

  const deadline = attempt ? new Date(attempt.deadlineAt).getTime() : 0;
  const clockReady = now !== null;
  const remainMs = attempt && now !== null ? deadline - now : 0;
  const answeredCount = useMemo(() => Object.values(answers).filter((ids) => ids.length > 0).length, [answers]);
  const total = attempt?.questions.length ?? 0;

  useEffect(() => {
    answersRef.current = answers;
    if (!attempt || endedRef.current) return;
    const pending = Object.fromEntries([...unconfirmedRef.current].map((id) => [id, answers[id] ?? []]));
    writeBackup(attemptId, { answers: pending, changedAt: lastChangedAtRef.current });
  }, [answers, attempt, attemptId]);

  const scheduleRetry = useCallback(() => {
    const state = retryRef.current;
    window.clearTimeout(state.timer);
    const delay = Math.min(RETRY_MAX_MS, 1_000 * 2 ** state.attempts);
    state.attempts += 1;
    state.timer = window.setTimeout(() => {
      state.timer = undefined;
      void flushRef.current();
    }, delay);
  }, []);

  const flushSave = useCallback(async (): Promise<boolean> => {
    while (inFlightRef.current) await inFlightRef.current;
    if (!attempt || submittedRef.current || endedRef.current) return !dirtyRef.current.size;
    const ids = [...dirtyRef.current];
    if (!ids.length) return true;
    dirtyRef.current.clear();
    const sent = Object.fromEntries(ids.map((id) => [id, answersRef.current[id] ?? []]));
    const payload: AttemptAnswerInput[] = ids.map((id) => ({ attemptQuestionId: id, choiceIds: sent[id] }));
    const answeredAt = lastChangedAtRef.current !== null ? new Date(lastChangedAtRef.current).toISOString() : undefined;
    const seq = ++seqRef.current;
    setSaveState("saving");
    const request = (async () => {
      try {
        await saveQuizAnswers(courseId, quizId, attemptId, payload, answeredAt);
        for (const id of ids) {
          if (!dirtyRef.current.has(id) && sameChoices(answersRef.current[id], sent[id])) unconfirmedRef.current.delete(id);
        }
        writeBackup(attemptId, {
          answers: Object.fromEntries([...unconfirmedRef.current].map((id) => [id, answersRef.current[id] ?? []])),
          changedAt: lastChangedAtRef.current,
        });
        retryRef.current.attempts = 0;
        window.clearTimeout(retryRef.current.timer);
        retryRef.current.timer = undefined;
        setConnectionLost(false);
        if (seq === seqRef.current) {
          setSaveState(dirtyRef.current.size ? "saving" : "saved");
          setSavedAt(new Date());
        }
        return true;
      } catch (err) {
        ids.forEach((id) => dirtyRef.current.add(id));
        if (isAttemptEndedError(err)) {
          endedRef.current = true;
          writeBackup(attemptId, null);
          toast.info(translate("quizRunner.attemptEndedToast"), formatQuizApiError(err, translate("quizRunner.attemptEndedDesc")));
          router.replace(resultPath);
          return false;
        }
        setSaveState("error");
        if (isRetryableSaveError(err)) {
          setConnectionLost(true);
          scheduleRetry();
        } else {
          toast.error(translate("quizRunner.saveAnswersFailedToast"), formatQuizApiError(err, translate("quizRunner.reloadPageHint")));
        }
        return false;
      }
    })();
    inFlightRef.current = request;
    const ok = await request;
    inFlightRef.current = null;
    if (ok && dirtyRef.current.size) return flushRef.current();
    return ok;
  }, [attempt, courseId, quizId, attemptId, router, resultPath, scheduleRetry]);

  useEffect(() => {
    flushRef.current = flushSave;
  }, [flushSave]);

  useEffect(() => {
    if (!dirtyRef.current.size) return;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => void flushSave(), 600);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [answers, flushSave]);

  useEffect(() => {
    const onOnline = () => {
      window.clearTimeout(retryRef.current.timer);
      retryRef.current = { attempts: 0 };
      if (dirtyRef.current.size) void flushRef.current();
      else setConnectionLost(false);
    };
    const onOffline = () => setConnectionLost(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const retry = retryRef.current;
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearTimeout(retry.timer);
    };
  }, []);

  const confirmLeave = useCallback(
    () =>
      confirm({
        title: translate("quizRunner.leaveTitle"),
        message: translate("quizRunner.leaveBody"),
        confirmText: translate("quizRunner.leaveConfirm"),
        cancelText: translate("quizRunner.stayBtn"),
        tone: "warning",
      }),
    [confirm],
  );
  const confirmLeaveRef = useRef(confirmLeave);
  useEffect(() => {
    confirmLeaveRef.current = confirmLeave;
  }, [confirmLeave]);

  useEffect(() => {
    if (!attempt) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submittedRef.current) e.preventDefault();
      if (dirtyRef.current.size) void flushRef.current();
    };
    const onClickCapture = (e: MouseEvent) => {
      if (submittedRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.hash) return;
      e.preventDefault();
      e.stopPropagation();
      void confirmLeaveRef.current().then((ok) => ok && router.push(url.pathname + url.search + url.hash));
    };
    let leaving = false;
    window.history.pushState({ quizGuard: true }, "", window.location.href);
    const onPopState = () => {
      if (submittedRef.current || leaving) return;
      window.history.pushState({ quizGuard: true }, "", window.location.href);
      void confirmLeaveRef.current().then((ok) => {
        if (!ok) return;
        leaving = true;
        router.push(quizPath);
      });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClickCapture, true);
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("popstate", onPopState);
    };
  }, [attempt, router, quizPath]);

  const choose = (q: AttemptQuestionDto, choiceId: string) => {
    if (submittedRef.current || now === null || remainMs <= 0) return;
    lastChangedAtRef.current = now;
    setAnswers((prev) => {
      const current = prev[q.id] ?? [];
      let next: string[];
      if (q.snapshot.questionType === "SINGLE") next = current[0] === choiceId ? [] : [choiceId];
      else next = current.includes(choiceId) ? current.filter((id) => id !== choiceId) : [...current, choiceId];
      dirtyRef.current.add(q.id);
      unconfirmedRef.current.add(q.id);
      return { ...prev, [q.id]: next };
    });
  };

  const doSubmitRef = useRef<(auto: boolean) => Promise<void>>(async () => {});
  const doSubmit = useCallback(
    async (auto: boolean) => {
      if (!attempt || submittedRef.current) return;
      setSubmitting(true);
      window.clearTimeout(saveTimerRef.current);
      await flushSave();
      if (endedRef.current) return;
      if (dirtyRef.current.size && !auto) {
        setSubmitting(false);
        toast.error(translate("quizRunner.unsavedBeforeSubmitToast"), translate("quizRunner.unsavedBeforeSubmitDesc"));
        return;
      }
      submittedRef.current = true;
      try {
        const result = await submitQuizAttempt(courseId, quizId, attemptId);
        try {
          window.localStorage.removeItem(flagsKey);
        } catch {}
        writeBackup(attemptId, null);
        toast.success(
          auto ? translate("quizRunner.autoSubmittedToast") : translate("quizRunner.submittedToast"),
          result.answersRevealed
            ? translate("quizRunner.submittedRevealedDesc", {
                score: formatScore(result.totalScore),
                max: formatScore(result.totalMaxScore),
                correct: result.correctCount ?? 0,
                total: result.questionCount,
              })
            : translate("quizRunner.submittedScoreDesc", {
                score: formatScore(result.totalScore),
                max: formatScore(result.totalMaxScore),
              }),
        );
        router.replace(resultPath);
      } catch (err) {
        submittedRef.current = false;
        setSubmitting(false);
        if (!auto) {
          toast.error(translate("quizRunner.submitFailedToast"), formatQuizApiError(err, translate("common.retry")));
          return;
        }
        const state = autoRetryRef.current;
        state.attempts += 1;
        if (!state.toastShown) {
          state.toastShown = true;
          toast.error(translate("quizRunner.autoSubmitRetryToast"), translate("quizRunner.autoSubmitRetryDesc"));
        }
        const delay = Math.min(30_000, 2_000 * 2 ** (state.attempts - 1));
        window.clearTimeout(state.timer);
        state.timer = window.setTimeout(() => {
          state.timer = undefined;
          void doSubmitRef.current(true);
        }, delay);
      }
    },
    [attempt, flushSave, courseId, quizId, attemptId, router, resultPath, flagsKey],
  );
  useEffect(() => {
    doSubmitRef.current = doSubmit;
  }, [doSubmit]);

  useEffect(() => {
    const state = autoRetryRef.current;
    if (attempt && clockReady && remainMs <= 0 && !submittedRef.current && state.attempts === 0 && !state.timer) {
      void doSubmit(true);
    }
  }, [attempt, clockReady, remainMs, doSubmit]);

  const handleSubmitClick = async () => {
    if (!attempt) return;
    const unanswered = total - answeredCount;
    const ok = await confirm({
      title: t("quizRunner.submitConfirmTitle"),
      message: (
        <>
          {unanswered > 0 ? t("quizRunner.unansweredPart", { count: unanswered }) : t("quizRunner.allAnsweredPart", { total })}
          {flaggedCount > 0 && t("quizRunner.flaggedPart", { count: flaggedCount })}.
          <br />
          {t("quizRunner.submitFinalNote")}
        </>
      ),
      confirmText: t("quizRunner.submitBtn"),
      tone: unanswered > 0 || flaggedCount > 0 ? "warning" : "primary",
    });
    if (ok) void doSubmit(false);
  };

  const pageCount = Math.max(1, Math.ceil(total / QUESTIONS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pageQuestions = attempt?.questions.slice((currentPage - 1) * QUESTIONS_PER_PAGE, currentPage * QUESTIONS_PER_PAGE) ?? [];
  const goToPage = (p: number) => {
    setPage(Math.min(Math.max(1, p), pageCount));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const scrollTo = (id: string, idx: number) => {
    const target = Math.floor(idx / QUESTIONS_PER_PAGE) + 1;
    if (target !== currentPage) {
      setPage(target);
      window.setTimeout(() => document.getElementById(`q-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
    } else document.getElementById(`q-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const urgent = remainMs > 0 && remainMs < 5 * 60_000;
  const heroStats: HeroStat[] = attempt
    ? [
        { dot: "sky", label: t("quizRunner.statAttempt", { num: attempt.attemptNumber }) },
        { dot: "violet", label: t("quizRunner.statQuestions", { total }) },
        { dot: "amber", label: t("quizRunner.statDeadline", { date: formatDateTime(attempt.deadlineAt) }) },
        { dot: urgent ? "rose" : "emerald", label: t("quizRunner.statRemaining", { time: formatCountdown(remainMs) }) },
      ]
    : [];

  const saveLabel =
    saveState === "saving" ? (
      <span className="flex items-center gap-1.5 text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("quizRunner.savingStatus")}</span>
    ) : saveState === "error" ? (
      <button
        type="button"
        onClick={() => {
          retryRef.current.attempts = 0;
          void flushSave();
        }}
        className="flex items-center gap-1.5 text-red-600 hover:underline"
      >
        <CloudOff className="h-3.5 w-3.5" /> {t("quizRunner.saveErrorRetry")}
      </button>
    ) : savedAt ? (
      <span className="flex items-center gap-1.5 text-emerald-700">
        <Check className="h-3.5 w-3.5" /> {t("quizRunner.savedAtStatus", { time: savedAt.toLocaleTimeString(intlLocale) })}
      </span>
    ) : (
      <span className="text-slate-400">{t("quizRunner.autoSaveHint")}</span>
    );

  return (
    <CourseShell course={course} role="STUDENT" backHref="/student/content" beforeNavigate={confirmLeave} pageTitle={t("quizRunner.pageTitle")}>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: CheckSquare,
            primary: course?.name ?? t("quizRunner.fallbackCourse"),
            primaryHref: coursePath,
            secondary: t("quizRunner.fallbackQuiz"),
            secondaryHref: quizPath,
          }}
          onNavigate={(href) => void confirmLeave().then((ok) => ok && router.push(href))}
          title={t("quizRunner.pageTitle")}
          stats={heroStats}
          brandTag={t("quizRunner.brandRunner")}
          status={{ caption: t("quizRunner.remainingCaption"), label: attempt ? formatCountdown(remainMs) : "—", tone: urgent ? "amber" : "emerald" }}
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={quizPath} backLabel={t("quizRunner.backToQuiz")} />
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-700">{error}</div>
        ) : !attempt ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : (
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-4">
              {connectionLost && (
                <div
                  role="alert"
                  className="sticky top-2 z-20 flex items-start gap-3 rounded-xl border border-red-300 bg-red-600 px-4 py-3 text-[13.5px] text-white shadow-lg"
                >
                  <WifiOff className="mt-0.5 h-5 w-5 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{t("quizRunner.offlineTitle")}</p>
                    <p className="text-red-50">{t("quizRunner.offlineDesc")}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      retryRef.current.attempts = 0;
                      void flushSave();
                    }}
                    className="shrink-0 rounded-lg bg-white/15 px-3 py-1.5 text-[12.5px] font-semibold hover:bg-white/25"
                  >
                    {t("quizRunner.retryNowBtn")}
                  </button>
                </div>
              )}
              {urgent && (
                <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] text-amber-900">
                  <AlertTriangle className="h-4.5 w-4.5 shrink-0 text-amber-600" />
                  <span>{t("quizRunner.urgentBanner", { time: formatCountdown(remainMs) })}</span>
                </div>
              )}
              {pageQuestions.map((q, offset) => {
                const idx = (currentPage - 1) * QUESTIONS_PER_PAGE + offset;
                const selected = answers[q.id] ?? [];
                const multiple = q.snapshot.questionType === "MULTIPLE";
                const flagged = flags.has(q.id);
                return (
                  <section
                    key={q.id}
                    id={`q-${q.id}`}
                    className={`rounded-2xl border bg-white shadow-xs transition ${flagged ? "border-amber-300 ring-2 ring-amber-100" : "border-slate-200/90"}`}
                  >
                    <div className={`flex items-start gap-3 border-b px-5 py-3.5 ${flagged ? "border-amber-100 bg-amber-50/50" : "border-slate-100"}`}>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-[13px] font-bold text-white">{idx + 1}</span>
                      <div className="min-w-0 flex-1">
                        <QuestionContent content={q.snapshot.content} className="text-[15px] font-semibold leading-relaxed text-slate-900" />
                        <p className="mt-1 text-[12px] text-slate-500">
                          {multiple
                            ? t("quizRunner.selectAllCorrect", { score: formatScore(q.maxScore) })
                            : t("quizRunner.selectOneCorrect", { score: formatScore(q.maxScore) })}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {selected.length > 0 && (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11.5px] font-semibold text-emerald-700">{t("quizRunner.answeredBadge")}</span>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleFlag(q.id)}
                          aria-pressed={flagged}
                          title={flagged ? t("quizRunner.unflagTitle") : t("quizRunner.flagTitle")}
                          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition ${
                            flagged
                              ? "border-amber-300 bg-amber-100 text-amber-800 hover:bg-amber-200"
                              : "border-slate-200 bg-white text-slate-500 hover:border-amber-300 hover:text-amber-700"
                          }`}
                        >
                          <Flag className={`h-3.5 w-3.5 ${flagged ? "fill-current" : ""}`} />
                          {flagged ? t("quizRunner.flaggedBtn") : t("quizRunner.flagBtn")}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2 px-5 py-4">
                      {q.snapshot.choices.map((c, cIdx) => {
                        const active = selected.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition ${
                              active ? "border-brand bg-blue-50/60 ring-2 ring-blue-100" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                            }`}
                          >
                            <input
                              type={multiple ? "checkbox" : "radio"}
                              name={`q-${q.id}`}
                              checked={active}
                              onChange={() => choose(q, c.id)}
                              onClick={() => {
                                if (!multiple && active) choose(q, c.id);
                              }}
                              className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-brand focus:ring-brand"
                            />
                            <span className="w-5 shrink-0 text-[13px] font-semibold text-slate-400">{String.fromCharCode(65 + cIdx)}.</span>
                            <span className="min-w-0 flex-1 whitespace-pre-wrap text-[14px] text-slate-800">{c.content}</span>
                          </label>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              <div className="flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-xs">
                {pageCount > 1 && (
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => goToPage(currentPage - 1)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" /> {t("quizRunner.prevPageBtn")}
                  </button>
                )}
                {pageCount > 1 && (
                  <span className="px-2 text-center text-[12.5px] font-medium text-slate-500">
                    {t("quizRunner.pageSummary", {
                      page: currentPage,
                      pages: pageCount,
                      from: (currentPage - 1) * QUESTIONS_PER_PAGE + 1,
                      to: Math.min(currentPage * QUESTIONS_PER_PAGE, total),
                      total,
                    })}
                  </span>
                )}
                {pageCount > 1 && currentPage < pageCount ? (
                  <button
                    type="button"
                    onClick={() => goToPage(currentPage + 1)}
                    className="flex items-center gap-1.5 rounded-lg bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover"
                  >
                    {t("quizRunner.nextPageBtn")} <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleSubmitClick}
                    className="flex items-center gap-2 rounded-lg bg-brand px-6 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:opacity-60"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {t("quizRunner.submitBtn")}
                  </button>
                )}
              </div>
            </div>

            <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
              <section className={`rounded-2xl border p-5 shadow-xs ${urgent ? "border-amber-200 bg-amber-50" : "border-slate-200/90 bg-white"}`}>
                <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">
                  <Timer className="h-4 w-4 text-brand" /> {t("quizRunner.remainingCaption")}
                </p>
                <p className={`mt-1 font-mono text-[34px] font-extrabold tabular-nums leading-none ${urgent ? "text-amber-700" : "text-slate-900"}`}>
                  {formatCountdown(remainMs)}
                </p>
                <p className="mt-2 text-[12px] text-slate-500">{t("quizRunner.deadlinePrefix", { date: formatDateTime(attempt.deadlineAt) })}</p>
              </section>

              <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
                <div className="flex items-center justify-between">
                  <p className="text-[13px] font-semibold text-slate-600">{t("quizRunner.progressHeading")}</p>
                  <p className="text-[13px] font-bold text-slate-800">
                    {answeredCount}/{total}
                  </p>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${total ? (answeredCount / total) * 100 : 0}%` }} />
                </div>
                <div className="mt-3 grid grid-cols-6 gap-1.5">
                  {attempt.questions.map((q, idx) => {
                    const done = (answers[q.id] ?? []).length > 0;
                    const flagged = flags.has(q.id);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => scrollTo(q.id, idx)}
                        title={t("quizRunner.navButtonTitle", {
                          num: idx + 1,
                          done: done ? t("quizRunner.navDoneSuffix") : "",
                          flagged: flagged ? t("quizRunner.navFlaggedSuffix") : "",
                        })}
                        className={`relative h-8 rounded-md text-[12px] font-semibold transition ${
                          done ? "bg-brand text-white hover:bg-brand-hover" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        } ${flagged ? "ring-2 ring-amber-400 ring-offset-1" : ""}`}
                      >
                        {idx + 1}
                        {flagged && (
                          <Flag className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-white fill-amber-500 p-0.5 text-amber-600 shadow-sm" />
                        )}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-[12px]">
                  <Save className="h-3.5 w-3.5 text-slate-400" /> {saveLabel}
                </p>
              </section>

              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitClick}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {t("quizRunner.submitBtn")}
              </button>
            </aside>
          </div>
        )}
      </main>
    </CourseShell>
  );
}
