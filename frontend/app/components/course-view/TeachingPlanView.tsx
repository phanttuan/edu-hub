"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Clock3,
  GripVertical,
  Layers3,
  Loader2,
  Plus,
  Route,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import CourseShell, { useCourseContent } from "./CourseShell";
import CourseHero, { HeroButton } from "./CourseHero";
import { StatTile } from "./shared";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { installTeachingPlanBackGuard } from "@/lib/teaching-plan-back-guard";
import RichTextEditor from "@/components/editor/RichTextEditor";
import { LESSON_TYPE_META } from "@/lib/lesson-types";
import {
  applyTeachingPlan,
  deletePlanFile,
  fetchTeachingPlan,
  stagePlanFiles,
  suggestTeachingPlan,
} from "@/lib/api/teaching-plan-api";
import {
  uploadContentAttachment,
  uploadContentImage,
} from "@/lib/api/learning-content-api";
import {
  localPlanTime,
  schedulePlanActivities,
  newPlanItem,
  orderPlanModules,
  planItemIssue,
  planPreviewError,
} from "@/lib/teaching-plan-utils";
import type {
  TeachingPlanApply,
  TeachingPlanInput,
  TeachingPlanItem,
  TeachingPlanModule,
  TeachingPlanProvenance,
  TeachingPlanResponse,
  StagedPlanFile,
} from "@/lib/types/teaching-plan";
import type { LessonTypeKey } from "@/lib/types/learning-content";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

const control =
  "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50";
const button =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] font-semibold text-slate-600 transition hover:bg-blue-50 hover:text-brand focus-visible:ring-2 focus-visible:ring-blue-300 disabled:cursor-not-allowed disabled:opacity-40";
const primary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40";

const LESSON_TYPE_KEYS: LessonTypeKey[] = ["PAGE", "FILE", "FOLDER", "URL", "LABEL"];

function getKinds(t: TranslateFn) {
  return {
    LESSON: t("teachingPlan.kindLesson"),
    ASSIGNMENT: t("teachingPlan.kindAssignment"),
    QUIZ: t("teachingPlan.kindQuiz"),
  };
}

const message = (error: unknown) =>
  error instanceof Error ? error.message : translate("teachingPlan.actionFailed");

export function TeachingPlanLink({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const [context, setContext] = useState<TeachingPlanResponse | null>(null);
  useEffect(() => {
    let active = true;
    fetchTeachingPlan(courseId)
      .then((data) => {
        if (active) setContext(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [courseId]);
  if (context && !context.plan && context.course.status !== "ACTIVE") return null;
  return (
    <Link className={`${button} mt-3`} href={`/teacher/content/courses/${courseId}/teaching-plan`}>
      <Route className="h-4 w-4" />
      {context?.plan ? t("teachingPlan.viewOriginalBtn") : t("teachingPlan.proposeStructureBtn")}
    </Link>
  );
}

export default function TeachingPlanView({ courseId }: { courseId: string }) {
  const { t, locale } = useI18n();
  const kinds = getKinds(t);
  const required = (
    <span className="ml-1 text-red-600" title={t("teachingPlan.requiredTitle")}>
      *
    </span>
  );

  const { course, reload } = useCourseContent(courseId);
  const router = useRouter();
  const confirm = useConfirm();
  const [context, setContext] = useState<TeachingPlanResponse | null>(null);
  const [input, setInput] = useState<TeachingPlanInput>({
    subjectName: "",
    description: "",
    audience: "",
    syllabus: "",
    learningObjectives: "",
    mainTopics: "",
    moduleCount: 4,
  });
  const [modules, setModules] = useState<TeachingPlanModule[]>([]);
  const [provenance, setProvenance] = useState<TeachingPlanProvenance>();
  const [busy, setBusy] = useState(false);
  const [aiWaiting, setAiWaiting] = useState(false);
  const [aiSlow, setAiSlow] = useState(false);
  useEffect(() => {
    if (!(aiWaiting && busy)) return;
    const timer = window.setTimeout(() => setAiSlow(true), 7000);
    return () => {
      window.clearTimeout(timer);
      setAiSlow(false);
    };
  }, [aiWaiting, busy]);
  const suggestWithAi = async (refresh = false) => {
    setAiWaiting(true);
    try {
      await propose(true, refresh);
    } finally {
      setAiWaiting(false);
    }
  };
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<TeachingPlanApply | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, StagedPlanFile[]>>({});
  const drag = useRef<{ module: number; item?: number } | null>(null);
  const alive = useRef(true);
  const back = `/teacher/content/courses/${courseId}`;

  useEffect(() => {
    let active = true;
    alive.current = true;
    fetchTeachingPlan(courseId)
      .then((data) => {
        if (active) {
          setContext(data);
          setInput((previous) => ({
            ...previous,
            subjectName: data.course.name,
          }));
        }
      })
      .catch((err) => {
        if (active) setError(message(err));
      });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [courseId]);

  const leave = useCallback(
    async () =>
      !dirty ||
      (await confirm({
        title: translate("teachingPlan.leaveTitle"),
        message: uncertain ? translate("teachingPlan.leaveUncertainMsg") : translate("teachingPlan.leaveDirtyMsg"),
        confirmText: translate("teachingPlan.leaveConfirm"),
        tone: "warning",
      })),
    [dirty, uncertain, confirm],
  );
  const leaveRef = useRef(leave);
  const dirtyRef = useRef(dirty);
  const backGuardCleanup = useRef<(() => void) | null>(null);
  useEffect(() => {
    leaveRef.current = leave;
    dirtyRef.current = dirty;
    if (dirty && !backGuardCleanup.current) {
      backGuardCleanup.current = installTeachingPlanBackGuard(
        window,
        () => dirtyRef.current,
        () => leaveRef.current(),
      );
    }
  }, [dirty, leave]);
  useEffect(
    () => () => {
      backGuardCleanup.current?.();
      backGuardCleanup.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (
        !anchor ||
        anchor.target === "_blank" ||
        event.ctrlKey ||
        event.metaKey ||
        anchor.origin !== location.origin ||
        anchor.href === location.href
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      void leave().then((ok) => {
        if (ok) router.push(anchor.href);
      });
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, leave, router]);

  const plan = context?.plan;
  const locked = busy || uncertain || context?.course.status !== "ACTIVE";
  const displayModules = plan?.snapshot.modules ?? modules;
  const counts = displayModules
    .flatMap((m) => m.items)
    .reduce((n, i) => ({ ...n, [i.kind]: n[i.kind] + 1 }), {
      LESSON: 0,
      ASSIGNMENT: 0,
      QUIZ: 0,
    });
  void locale;
  const validation = modules.length ? planPreviewError(input, modules) : "";
  const itemIssues = plan
    ? []
    : modules.flatMap((m, mi) =>
        m.items.flatMap((item) => {
          const issue = planItemIssue(item);
          return issue ? [{ key: item.clientKey, title: item.title.trim(), module: mi + 1, issue }] : [];
        }),
      );

  function edit(next: TeachingPlanModule[]) {
    setModules(orderPlanModules(next));
    setDirty(true);
    setPending(null);
  }
  const [schedule, setSchedule] = useState({
    startDate: "",
    daysPerModule: 7,
    dueAfterDays: 7,
    overwrite: false,
  });
  const activityCount = modules.reduce((n, m) => n + m.items.filter((i) => i.kind !== "LESSON").length, 0);
  function updateItem(key: string, patch: Partial<TeachingPlanItem>) {
    edit(
      modules.map((m) => ({
        ...m,
        items: m.items.map((i) => (i.clientKey === key ? { ...i, ...patch } : i)),
      })),
    );
  }
  function changeInput(patch: Partial<TeachingPlanInput>) {
    setInput({ ...input, ...patch });
    setDirty(true);
    setPending(null);
  }
  function move(from: number, item: number | undefined, to: number, index?: number) {
    if (locked) return;
    const next = structuredClone(modules);
    if (item === undefined) {
      const [m] = next.splice(from, 1);
      next.splice(to, 0, m);
    } else {
      if (from !== to && next[to].items.length >= 20) return;
      const [i] = next[from].items.splice(item, 1);
      next[to].items.splice(index ?? next[to].items.length, 0, i);
    }
    edit(next);
  }

  async function propose(ai: boolean, refresh = false) {
    if (inFlight.current || locked) return;
    if (
      !input.subjectName.trim() ||
      !input.syllabus.trim() ||
      !input.learningObjectives.trim() ||
      !input.mainTopics.trim() ||
      !Number.isInteger(input.moduleCount) ||
      input.moduleCount < 1 ||
      input.moduleCount > 30
    ) {
      setError(t("teachingPlan.errMissingInput"));
      return;
    }
    if (ai && input.syllabus.replace(/\s/gu, "").length < 40) {
      setError(t("teachingPlan.errSyllabusShort"));
      return;
    }
    if (
      modules.length &&
      !(await confirm({
        title: t("teachingPlan.replacePreviewTitle"),
        message: refresh ? t("teachingPlan.replaceAiMsg") : t("teachingPlan.replaceManualMsg"),
        tone: "warning",
      }))
    )
      return;
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = ai ? await suggestTeachingPlan(courseId, input, refresh) : null;
      if (!alive.current) return;
      if (result) {
        setInput(result.input);
        setModules(orderPlanModules(structuredClone(result.proposal)));
        setProvenance(result);
      } else {
        setModules(
          Array.from({ length: input.moduleCount }, (_, i) => ({
            title: t("teachingPlan.defaultModuleTitle", { index: i + 1 }),
            items: [newPlanItem()],
          })),
        );
        setProvenance(undefined);
      }
      setDirty(true);
      setPending(null);
      const previousFiles = Object.values(files).flat();
      setFiles({});
      await Promise.allSettled(previousFiles.map((file) => deletePlanFile(courseId, file.token)));
    } catch (err) {
      if (alive.current) setError(`${message(err)}${t("teachingPlan.errManualFallbackSuffix")}`);
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function reconcile() {
    const latest = await fetchTeachingPlan(courseId);
    if (!alive.current) return false;
    setContext(latest);
    if (latest.plan) {
      setDirty(false);
      setPending(null);
      setUncertain(false);
      setError("");
      void reload();
      return true;
    }
    return false;
  }

  async function apply() {
    if (inFlight.current) return;
    if (!pending && (locked || validation)) {
      setError(validation || t("teachingPlan.errCourseInactive"));
      return;
    }
    const published = modules.flatMap((m) => m.items).filter((i) => i.status === "PUBLISHED").length;
    if (
      !pending &&
      !(await confirm({
        title: t("teachingPlan.applyConfirmTitle"),
        message: t("teachingPlan.applyConfirmMsg", {
          modules: modules.length,
          items: Object.values(counts).reduce((a, b) => a + b, 0),
          published,
        }),
        confirmText: t("teachingPlan.applyConfirmBtn"),
        tone: "primary",
      }))
    )
      return;
    const payload = pending ?? {
      input,
      modules,
      applyKey: crypto.randomUUID(),
      ...(provenance ? { provenance } : {}),
    };
    setPending(payload);
    inFlight.current = true;
    setBusy(true);
    setError("");
    setEditing(null);
    try {
      const result = await applyTeachingPlan(courseId, payload);
      if (alive.current) {
        setContext((previous) => (previous ? { ...previous, plan: result.plan } : previous));
        setPending(null);
        setDirty(false);
        setUncertain(false);
        void reload();
      }
    } catch (err) {
      if (alive.current) {
        setUncertain(true);
        setError(message(err));
        try {
          await reconcile();
        } catch {
          setError(`${message(err)}${t("teachingPlan.errUncertainSuffix")}`);
        }
      }
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function unlock() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (!(await reconcile())) {
        setUncertain(false);
        setPending(null);
        setError(t("teachingPlan.noSavedPlanNotice"));
      }
    } catch (err) {
      setError(message(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function upload(key: string, selectedFiles: File[]) {
    if (inFlight.current || locked) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await stagePlanFiles(courseId, key, selectedFiles);
      if (alive.current) {
        setFiles((previous) => ({
          ...previous,
          [key]: [...(previous[key] ?? []), ...result],
        }));
        const current = modules.flatMap((m) => m.items).find((i) => i.clientKey === key);
        updateItem(key, {
          fileTokens: [...(current?.fileTokens ?? []), ...result.map((f) => f.token)],
        });
      }
    } catch (err) {
      if (alive.current) setError(message(err));
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const selected = modules.flatMap((m) => m.items).find((i) => i.clientKey === editing);
  const onEditorUploadStateChange = useCallback((uploading: boolean) => {
    inFlight.current = uploading;
    setBusy(uploading);
  }, []);

  return (
    <CourseShell
      course={course}
      courseId={courseId}
      role="TEACHER"
      backHref="/teacher/content/courses"
      beforeNavigate={leave}
    >
      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: Route,
            primary: course?.name ?? context?.course.name ?? t("teachingPlan.fallbackCourse"),
            primaryHref: back,
            secondary: t("teachingPlan.eyebrowStructure"),
          }}
          title={plan ? t("teachingPlan.titleApplied") : t("teachingPlan.titlePropose")}
          brandTag={t("teachingPlan.brandPlan")}
          stats={[
            {
              dot: "sky",
              label: t("teachingPlan.statModules", {
                count: plan?.moduleCount ?? (Number.isFinite(input.moduleCount) ? input.moduleCount : "—"),
              }),
            },
            {
              dot: plan ? "emerald" : "amber",
              label: plan
                ? t("teachingPlan.statApplied")
                : modules.length
                  ? t("teachingPlan.statPreview")
                  : t("teachingPlan.statNoPreview"),
            },
          ]}
          actions={
            <HeroButton href={back}>
              <ArrowLeft className="h-4 w-4" />
              {t("teachingPlan.backToCourse")}
            </HeroButton>
          }
        />
        <p className="text-sm text-slate-500">
          {plan ? t("teachingPlan.leadApplied") : t("teachingPlan.leadPropose")}
        </p>
        {error && (!modules.length || !!plan) && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </p>
        )}
        {!context && !error && (
          <p role="status" className="text-sm text-slate-500">
            {t("teachingPlan.loading")}
          </p>
        )}
        {!context && error && (
          <button className={button} onClick={() => window.location.reload()}>
            {t("teachingPlan.reloadBtn")}
          </button>
        )}
        {busy && !aiWaiting && !modules.length && (
          <p role="status" className="text-sm text-brand">
            {t("teachingPlan.processing")}
          </p>
        )}
        {context && !plan && context.course.status !== "ACTIVE" && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            {t("teachingPlan.inactiveCourseNotice")}
          </p>
        )}
        {context && !plan && context.course.status === "ACTIVE" && (
          <fieldset
            disabled={locked}
            className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-2"
          >
            <legend className="sr-only">{t("teachingPlan.courseInfoHeading")}</legend>
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4 sm:col-span-2">
              <ClipboardList className="h-5 w-5 text-brand" />
              <h2 className="font-bold">{t("teachingPlan.courseInfoHeading")}</h2>
            </div>
            <label className="text-sm font-medium">
              {t("teachingPlan.subjectNameField")}
              {required}
              <input
                className={control}
                required
                maxLength={255}
                value={input.subjectName}
                onChange={(e) => changeInput({ subjectName: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.moduleCountField")}
              {required}
              <input
                className={control}
                required
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                readOnly={modules.length > 0}
                title={modules.length > 0 ? t("teachingPlan.moduleCountReadonlyTitle") : undefined}
                value={Number.isFinite(input.moduleCount) ? input.moduleCount : ""}
                onChange={(e) =>
                  /^\d*$/.test(e.target.value) &&
                  changeInput({
                    moduleCount: e.target.value === "" ? NaN : Number(e.target.value),
                  })
                }
              />
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.audienceField")}
              <input
                className={control}
                maxLength={500}
                value={input.audience}
                onChange={(e) => changeInput({ audience: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.descriptionField")}
              <textarea
                className={control}
                maxLength={2000}
                value={input.description}
                onChange={(e) => changeInput({ description: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.objectivesField")}
              {required}
              <textarea
                className={control}
                required
                rows={4}
                maxLength={2000}
                placeholder={t("teachingPlan.objectivesPlaceholder")}
                value={input.learningObjectives}
                onChange={(e) => changeInput({ learningObjectives: e.target.value })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {t("teachingPlan.charLimit2000", { count: input.learningObjectives.length })}
              </span>
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.mainTopicsField")}
              {required}
              <textarea
                className={control}
                required
                rows={4}
                maxLength={2000}
                placeholder={t("teachingPlan.mainTopicsPlaceholder")}
                value={input.mainTopics}
                onChange={(e) => changeInput({ mainTopics: e.target.value })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {t("teachingPlan.mainTopicsHint", { count: input.mainTopics.length })}
              </span>
            </label>
            <label className="text-sm font-medium sm:col-span-2">
              {t("teachingPlan.syllabusField")}
              {required}
              <textarea
                className={control}
                required
                rows={7}
                maxLength={12000}
                placeholder={t("teachingPlan.syllabusPlaceholder")}
                value={input.syllabus}
                onChange={(e) => changeInput({ syllabus: e.target.value })}
              />
              <span className="mt-1 block text-xs text-slate-500">
                {t("teachingPlan.syllabusHint", { count: input.syllabus.length })}
              </span>
            </label>
            <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-5 sm:col-span-2">
              <button className={primary} disabled={busy} onClick={() => void suggestWithAi(modules.length > 0)}>
                {aiWaiting && busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {aiWaiting && busy
                  ? t("teachingPlan.aiSuggestingBtn")
                  : modules.length > 0
                    ? t("teachingPlan.aiResuggestBtn")
                    : t("teachingPlan.aiSuggestBtn")}
              </button>
              <button className={button} disabled={busy} onClick={() => void propose(false)}>
                <Plus className="h-4 w-4" />
                {t("teachingPlan.manualFrameBtn")}
              </button>
              {aiWaiting && busy && (
                <p role="status" className="basis-full text-sm text-slate-600">
                  {aiSlow ? t("teachingPlan.aiSlowHint") : t("teachingPlan.aiWorkingHint")}
                </p>
              )}
            </div>
          </fieldset>
        )}
        {uncertain && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 p-4 text-sm">
            <p>{t("teachingPlan.uncertainBanner")}</p>
            <button className={button} disabled={busy} onClick={() => void apply()}>
              {t("teachingPlan.retryApplyBtn")}
            </button>
            <button className={button} disabled={busy} onClick={() => void unlock()}>
              {t("teachingPlan.checkResultBtn")}
            </button>
          </div>
        )}
        {!!displayModules.length && (
          <>
            <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="font-bold">{t("teachingPlan.overviewHeading")}</h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatTile label={t("teachingPlan.tileModules")} value={displayModules.length} tone="slate" />
                <StatTile label={t("teachingPlan.tileLessons")} value={counts.LESSON} tone="sky" />
                <StatTile label={t("teachingPlan.tileAssignments")} value={counts.ASSIGNMENT} tone="amber" />
                <StatTile label={t("teachingPlan.tileQuizzes")} value={counts.QUIZ} tone="violet" />
              </div>
              {!plan && <p className="text-sm text-slate-500">{t("teachingPlan.overviewHint")}</p>}
              {!plan && activityCount > 0 && (
                <fieldset className="rounded-xl border border-slate-200 bg-slate-50/70 p-4" disabled={locked}>
                  <legend className="px-1 text-sm font-bold text-slate-800">{t("teachingPlan.bulkScheduleLegend")}</legend>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <label className="text-sm font-medium">
                      {t("teachingPlan.firstModuleDate")}
                      <input
                        className={control}
                        type="date"
                        value={schedule.startDate}
                        onChange={(e) => setSchedule((s) => ({ ...s, startDate: e.target.value }))}
                      />
                    </label>
                    <label className="text-sm font-medium">
                      {t("teachingPlan.daysPerModuleField")}
                      <input
                        className={control}
                        type="number"
                        min={0}
                        max={60}
                        value={schedule.daysPerModule}
                        onChange={(e) => setSchedule((s) => ({ ...s, daysPerModule: Number(e.target.value) || 0 }))}
                      />
                    </label>
                    <label className="text-sm font-medium">
                      {t("teachingPlan.dueAfterDaysField")}
                      <input
                        className={control}
                        type="number"
                        min={0}
                        max={120}
                        value={schedule.dueAfterDays}
                        onChange={(e) => setSchedule((s) => ({ ...s, dueAfterDays: Number(e.target.value) || 0 }))}
                      />
                    </label>
                    <label className="flex items-end gap-2 pb-2 text-sm">
                      <input
                        type="checkbox"
                        checked={schedule.overwrite}
                        onChange={(e) => setSchedule((s) => ({ ...s, overwrite: e.target.checked }))}
                      />
                      {t("teachingPlan.overwriteSchedule")}
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      className={button}
                      disabled={!/^\d{4}-\d{2}-\d{2}$/.test(schedule.startDate)}
                      onClick={() => edit(schedulePlanActivities(modules, schedule))}
                    >
                      {t("teachingPlan.applyScheduleBtn", { count: activityCount })}
                    </button>
                    <span className="text-xs text-slate-500">{t("teachingPlan.scheduleTimezoneHint")}</span>
                  </div>
                </fieldset>
              )}
              {plan?.legacy && <p className="text-sm text-amber-700">{t("teachingPlan.legacyPlanNotice")}</p>}
              {provenance && !plan && (
                <button
                  className={button}
                  disabled={locked}
                  onClick={() => {
                    setProvenance(undefined);
                    setDirty(true);
                    setPending(null);
                  }}
                >
                  {t("teachingPlan.unlinkAiBtn")}
                </button>
              )}
            </section>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Layers3 className="h-5 w-5 text-brand" />
              {plan ? t("teachingPlan.appliedHeading") : t("teachingPlan.previewHeading")}
            </h2>
            {displayModules.map((m, mi) => (
              <fieldset
                key={mi}
                disabled={!plan && locked}
                className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const from = drag.current;
                  drag.current = null;
                  if (!plan && from) move(from.module, from.item, mi);
                }}
              >
                <legend className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-1.5 text-sm font-bold text-brand">
                  {t("teachingPlan.defaultModuleTitle", { index: mi + 1 })}
                </legend>
                {plan ? (
                  <h3 className="font-bold">
                    {m.title}
                    {plan.mappings.find((v) => v.kind === "MODULE" && v.moduleIndex === mi + 1)?.exists === false
                      ? t("teachingPlan.deletedSuffix")
                      : ""}
                  </h3>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className={button}
                        draggable={!locked}
                        onDragStart={() => {
                          drag.current = { module: mi };
                        }}
                      >
                        <GripVertical className="h-4 w-4" />
                        {t("teachingPlan.dragModuleBtn")}
                      </button>
                      <button className={button} disabled={mi === 0 || locked} onClick={() => move(mi, undefined, mi - 1)}>
                        {t("teachingPlan.moveUpBtn")}
                      </button>
                      <button
                        className={button}
                        disabled={mi === modules.length - 1 || locked}
                        onClick={() => move(mi, undefined, mi + 1)}
                      >
                        {t("teachingPlan.moveDownBtn")}
                      </button>
                      <button
                        className={button}
                        disabled={modules.length <= 1 || locked}
                        onClick={async () => {
                          if (
                            m.items.length &&
                            !(await confirm({
                              title: t("teachingPlan.deleteModuleTitle"),
                              message: t("teachingPlan.deleteModuleMsg", {
                                title: m.title || t("teachingPlan.defaultModuleTitle", { index: mi + 1 }),
                                count: m.items.length,
                              }),
                              tone: "warning",
                            }))
                          )
                            return;
                          edit(modules.filter((_, i) => i !== mi));
                          changeInput({ moduleCount: modules.length - 1 });
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                        {t("teachingPlan.deleteModuleBtn")}
                      </button>
                    </div>
                    <label className="block text-sm font-medium">
                      {t("teachingPlan.moduleTitleField")}
                      {required}
                      <input
                        className={control}
                        required
                        maxLength={255}
                        value={m.title}
                        onChange={(e) => edit(modules.map((v, i) => (i === mi ? { ...v, title: e.target.value } : v)))}
                      />
                    </label>
                  </>
                )}
                <div className="overflow-x-auto rounded-xl border border-slate-100">
                  <table className="w-full text-left text-sm max-md:block md:min-w-[680px]">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500 max-md:hidden">
                      <tr>
                        <th className="p-3">{t("teachingPlan.colKind")}</th>
                        <th className="p-3">{t("teachingPlan.colContent")}</th>
                        <th className="p-3">{t("teachingPlan.colStatusSchedule")}</th>
                        {!plan && <th className="p-3">{t("teachingPlan.colActions")}</th>}
                      </tr>
                    </thead>
                    <tbody className="max-md:block">
                      {m.items.map((item, ii) => {
                        const issue = plan ? "" : planItemIssue(item);
                        const openTime = localPlanTime(item.openAt).replace("T", " ");
                        const dueTime = localPlanTime(item.dueAt).replace("T", " ");
                        const published = item.status === "PUBLISHED";
                        const mapping = plan?.mappings.find(
                          (v) => v.clientKey === item.clientKey && v.kind === item.kind,
                        );
                        return (
                          <tr
                            key={item.clientKey}
                            className="border-t border-slate-100 align-top max-md:block max-md:space-y-2 max-md:p-3 max-md:first:border-t-0"
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              if (drag.current?.item === undefined) return;
                              e.preventDefault();
                              e.stopPropagation();
                              const from = drag.current;
                              drag.current = null;
                              if (!plan && from) move(from.module, from.item, mi, ii);
                            }}
                          >
                            <td className="p-3 max-md:block max-md:p-0">
                              <span
                                className={`inline-flex rounded-lg px-2 py-1 text-xs font-semibold ${
                                  item.kind === "LESSON"
                                    ? "bg-sky-50 text-sky-700"
                                    : item.kind === "ASSIGNMENT"
                                      ? "bg-pink-50 text-pink-700"
                                      : "bg-violet-50 text-violet-700"
                                }`}
                              >
                                {item.kind === "LESSON"
                                  ? LESSON_TYPE_META[item.lessonType ?? "PAGE"].label
                                  : kinds[item.kind]}
                              </span>
                            </td>
                            <td className="max-w-md space-y-2 p-3 max-md:block max-md:max-w-none max-md:p-0">
                              <p className={item.title.trim() ? "font-semibold" : "font-medium text-amber-800"}>
                                {item.title || t("teachingPlan.untitledItem")}
                              </p>
                              {issue && !!item.title.trim() && (
                                <p className="flex w-fit items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
                                  <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
                                  {issue}
                                </p>
                              )}
                              <p className="whitespace-pre-wrap text-slate-500">{item.summary}</p>
                              {plan ? (
                                mapping?.exists === false ? (
                                  <p className="text-amber-700">{t("teachingPlan.contentDeleted")}</p>
                                ) : (
                                  mapping && (
                                    <Link
                                      className="text-brand underline"
                                      href={`${back}/${item.kind === "LESSON" ? "lessons" : item.kind === "QUIZ" ? "quizzes" : "assignments"}/${mapping.id}`}
                                    >
                                      {t("teachingPlan.openCurrentItem")}
                                    </Link>
                                  )
                                )
                              ) : (
                                <button className={button} onClick={() => setEditing(item.clientKey)}>
                                  {t("teachingPlan.editBtn")}
                                </button>
                              )}
                            </td>
                            <td className="space-y-2 p-3 max-md:block max-md:p-0">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                                  published ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`size-1.5 rounded-full ${published ? "bg-emerald-600" : "bg-slate-400"}`}
                                />
                                {published
                                  ? plan
                                    ? t("teachingPlan.statusPublished")
                                    : t("teachingPlan.statusWillPublish")
                                  : t("teachingPlan.statusDraft")}
                              </span>
                              {item.kind !== "LESSON" &&
                                (!openTime && !dueTime ? (
                                  <p
                                    className={`flex w-fit items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                                      plan ? "bg-slate-50 text-slate-600" : "bg-amber-50 text-amber-900"
                                    }`}
                                  >
                                    <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
                                    {t("teachingPlan.unscheduled")}
                                  </p>
                                ) : (
                                  <dl className="grid w-fit grid-cols-[auto_1fr] gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs tabular-nums">
                                    <dt className="text-slate-600">{t("teachingPlan.openShort")}</dt>
                                    <dd className={openTime || plan ? "text-slate-700" : "font-medium text-amber-800"}>
                                      {openTime || t("teachingPlan.unsetShort")}
                                    </dd>
                                    <dt className="text-slate-600">{t("teachingPlan.dueShort")}</dt>
                                    <dd className={dueTime || plan ? "text-slate-700" : "font-medium text-amber-800"}>
                                      {dueTime || t("teachingPlan.unsetShort")}
                                    </dd>
                                  </dl>
                                ))}
                            </td>
                            {!plan && (
                              <td className="space-y-2 p-3 max-md:block max-md:p-0">
                                <div className="flex gap-1">
                                  <button
                                    aria-label={t("teachingPlan.moveItemUpAria", { title: item.title })}
                                    className={button}
                                    disabled={ii === 0 || locked}
                                    onClick={() => move(mi, ii, mi, ii - 1)}
                                  >
                                    ↑
                                  </button>
                                  <button
                                    aria-label={t("teachingPlan.moveItemDownAria", { title: item.title })}
                                    className={button}
                                    disabled={ii === m.items.length - 1 || locked}
                                    onClick={() => move(mi, ii, mi, ii + 1)}
                                  >
                                    ↓
                                  </button>
                                  <button
                                    aria-label={t("teachingPlan.dragItemAria", { title: item.title })}
                                    className={button}
                                    draggable={!locked}
                                    onDragStart={(e) => {
                                      e.stopPropagation();
                                      drag.current = { module: mi, item: ii };
                                    }}
                                  >
                                    <GripVertical className="h-4 w-4" />
                                  </button>
                                </div>
                                <label className="block text-xs">
                                  {t("teachingPlan.moveModuleLabel")}
                                  <select
                                    className={control}
                                    value={mi}
                                    onChange={(e) => move(mi, ii, Number(e.target.value))}
                                  >
                                    {modules.map((_, i) => (
                                      <option key={i} value={i}>
                                        {t("teachingPlan.defaultModuleTitle", { index: i + 1 })}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <button
                                  className={button}
                                  disabled={locked}
                                  onClick={async () => {
                                    const staged = files[item.clientKey] ?? [];
                                    const hasWork =
                                      staged.length > 0 ||
                                      !!item.content?.replace(/<[^>]*>/g, "").trim() ||
                                      !!item.externalUrl?.trim();
                                    if (
                                      hasWork &&
                                      !(await confirm({
                                        title: t("teachingPlan.deleteItemTitle"),
                                        message: t("teachingPlan.deleteItemMsg", {
                                          title: item.title || t("teachingPlan.untitledItem"),
                                        }),
                                        tone: "warning",
                                      }))
                                    )
                                      return;
                                    edit(
                                      modules.map((v, i) =>
                                        i === mi
                                          ? {
                                              ...v,
                                              items: v.items.filter((x) => x.clientKey !== item.clientKey),
                                            }
                                          : v,
                                      ),
                                    );
                                    if (staged.length) {
                                      setFiles((all) => {
                                        const next = { ...all };
                                        delete next[item.clientKey];
                                        return next;
                                      });
                                      void Promise.allSettled(staged.map((file) => deletePlanFile(courseId, file.token)));
                                    }
                                  }}
                                >
                                  {t("teachingPlan.deleteItemBtn")}
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {!plan && (
                  <div className="flex flex-wrap gap-2">
                    {(Object.keys(kinds) as TeachingPlanItem["kind"][]).map((kind) => (
                      <button
                        key={kind}
                        className={button}
                        disabled={
                          m.items.length >= 20 ||
                          Object.values(counts).reduce((a, b) => a + b, 0) >= 200
                        }
                        onClick={() =>
                          edit(
                            modules.map((v, i) =>
                              i === mi ? { ...v, items: [...v.items, newPlanItem(kind)] } : v,
                            ),
                          )
                        }
                      >
                        <Plus className="h-4 w-4" />
                        {kinds[kind]}
                      </button>
                    ))}
                  </div>
                )}
              </fieldset>
            ))}
            {!plan && (
              <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <button
                  className={button}
                  disabled={locked || modules.length >= 30}
                  onClick={() => {
                    edit([
                      ...modules,
                      {
                        title: t("teachingPlan.defaultModuleTitle", { index: modules.length + 1 }),
                        items: [newPlanItem()],
                      },
                    ]);
                    changeInput({ moduleCount: modules.length + 1 });
                  }}
                >
                  <Plus className="h-4 w-4" />
                  {t("teachingPlan.addModuleBtn")}
                </button>
                {itemIssues.length > 0 ? (
                  <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-amber-900">
                      {t("teachingPlan.issuesHeading", { count: itemIssues.length })}
                    </p>
                    <ul className="mt-2 space-y-1">
                      {itemIssues.slice(0, 5).map((it) => (
                        <li key={it.key} className="flex flex-wrap items-center gap-x-2 text-sm text-amber-900">
                          <button
                            type="button"
                            className="font-semibold text-brand underline-offset-2 hover:underline"
                            onClick={() => setEditing(it.key)}
                          >
                            {it.title || t("teachingPlan.untitledRef")}
                          </button>
                          <span className="text-amber-800">
                            {t("teachingPlan.defaultModuleTitle", { index: it.module })} · {it.issue}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {itemIssues.length > 5 && (
                      <p className="mt-1 text-xs text-amber-800">{t("teachingPlan.moreIssues", { count: itemIssues.length - 5 })}</p>
                    )}
                  </div>
                ) : (
                  validation && (
                    <p role="status" className="text-sm text-amber-700">
                      {validation}
                    </p>
                  )
                )}
                {error && (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {error}
                  </p>
                )}
                {busy && !aiWaiting && (
                  <p role="status" className="text-sm text-brand">
                    {t("teachingPlan.processing")}
                  </p>
                )}
                <button className={primary} disabled={locked || !!validation} onClick={() => void apply()}>
                  <CheckCircle2 className="h-4 w-4" />
                  {t("teachingPlan.applyToCourseBtn")}
                </button>
              </section>
            )}
          </>
        )}
      </main>
      {selected && (
        <PlanItemEditor
          key={selected.clientKey}
          courseId={courseId}
          item={selected}
          files={files[selected.clientKey] ?? []}
          locked={locked}
          onChange={(patch) => updateItem(selected.clientKey, patch)}
          onClose={() => setEditing(null)}
          onEditorUploadStateChange={onEditorUploadStateChange}
          onUpload={(list) => upload(selected.clientKey, list)}
          onRemoveFile={async (file) => {
            if (inFlight.current) return;
            inFlight.current = true;
            setBusy(true);
            try {
              await deletePlanFile(courseId, file.token);
              setFiles((previous) => ({
                ...previous,
                [selected.clientKey]: (previous[selected.clientKey] ?? []).filter((v) => v.token !== file.token),
              }));
              updateItem(selected.clientKey, {
                fileTokens: (selected.fileTokens ?? []).filter((tkn) => tkn !== file.token),
              });
            } catch (err) {
              setError(message(err));
            } finally {
              inFlight.current = false;
              setBusy(false);
            }
          }}
          error={error}
        />
      )}
    </CourseShell>
  );
}

function PlanItemEditor({
  courseId,
  item,
  files,
  locked,
  onChange,
  onClose,
  onUpload,
  onRemoveFile,
  onEditorUploadStateChange,
  error,
}: {
  courseId: string;
  item: TeachingPlanItem;
  files: StagedPlanFile[];
  locked: boolean;
  onChange: (patch: Partial<TeachingPlanItem>) => void;
  onClose: () => void;
  onUpload: (files: File[]) => Promise<void>;
  onRemoveFile: (file: StagedPlanFile) => Promise<void>;
  onEditorUploadStateChange: (uploading: boolean) => void;
  error: string;
}) {
  const { t, locale } = useI18n();
  const kinds = getKinds(t);
  const required = (
    <span className="ml-1 text-red-600" title={t("teachingPlan.requiredTitle")}>
      *
    </span>
  );

  const modal = useRef<HTMLDivElement>(null);
  useFocusTrap(modal, true);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [locked, onClose]);
  const fileType = item.lessonType === "FILE" || item.lessonType === "FOLDER";
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-slate-950/50 p-3 backdrop-blur-sm">
      <div
        ref={modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-item-title"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 id="plan-item-title" className="text-lg font-bold">
            {t("teachingPlan.editorTitle", { kind: kinds[item.kind].toLocaleLowerCase(locale) })}
          </h2>
          <button className={button} disabled={locked} aria-label={t("common.close")} onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <fieldset disabled={locked} className="min-w-0 space-y-5 p-6">
            <legend className="sr-only">{t("teachingPlan.contentInfoLegend")}</legend>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <label className="block text-sm font-medium">
              {t("teachingPlan.titleField")}
              {required}
              <input
                className={control}
                required
                maxLength={255}
                value={item.title}
                onChange={(e) => onChange({ title: e.target.value })}
              />
            </label>
            <label className="block text-sm font-medium">
              {t("teachingPlan.summaryField")}
              <textarea
                className={control}
                maxLength={2000}
                rows={3}
                value={item.summary}
                onChange={(e) => onChange({ summary: e.target.value })}
              />
            </label>
            {item.kind === "LESSON" ? (
              <>
                <label className="block text-sm font-medium">
                  {t("teachingPlan.lessonTypeField")}
                  {required}
                  <select
                    className={control}
                    value={item.lessonType ?? "PAGE"}
                    disabled={locked || files.length > 0}
                    onChange={(e) =>
                      onChange({
                        lessonType: e.target.value as LessonTypeKey,
                        content: "",
                        externalUrl: "",
                        fileTokens: [],
                      })
                    }
                  >
                    {LESSON_TYPE_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {LESSON_TYPE_META[key].label}
                      </option>
                    ))}
                  </select>
                  {files.length > 0 && (
                    <span className="mt-1 block text-xs text-slate-500">
                      {t("teachingPlan.removeFilesBeforeTypeChange")}
                    </span>
                  )}
                </label>
                {(item.lessonType === "PAGE" || item.lessonType === "LABEL") && (
                  <div>
                    <p className="mb-2 text-sm font-medium">
                      {t("teachingPlan.contentField")}
                      {required}
                    </p>
                    <div className={locked ? "pointer-events-none opacity-50" : ""}>
                      <RichTextEditor
                        onUploadStateChange={onEditorUploadStateChange}
                        value={item.content ?? ""}
                        onChange={(content) => onChange({ content })}
                        onUploadImage={(file) => uploadContentImage(courseId, file)}
                        onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
                      />
                    </div>
                  </div>
                )}
                {item.lessonType === "URL" && (
                  <label className="block text-sm font-medium">
                    {t("teachingPlan.urlField")}
                    {required}
                    <input
                      className={control}
                      required
                      maxLength={2048}
                      placeholder="https://…"
                      value={item.externalUrl ?? ""}
                      onChange={(e) => onChange({ externalUrl: e.target.value })}
                    />
                  </label>
                )}
                {fileType && (
                  <div className="space-y-3">
                    <label className="block text-sm font-medium">
                      {item.lessonType === "FILE" ? t("teachingPlan.singleFileField") : t("teachingPlan.multiFilesField")}
                      {required}
                      <input
                        className={`${control} file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1 file:text-blue-700`}
                        type="file"
                        multiple={item.lessonType === "FOLDER"}
                        disabled={locked || (item.lessonType === "FILE" && files.length > 0) || files.length >= 50}
                        onChange={(e) => {
                          const list = Array.from(e.target.files ?? []);
                          e.target.value = "";
                          if (list.length) void onUpload(item.lessonType === "FILE" ? list.slice(0, 1) : list);
                        }}
                      />
                    </label>
                    <p className="text-xs text-slate-500">{t("teachingPlan.stagedFileHint")}</p>
                    {files.map((file) => (
                      <div
                        key={file.token}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 text-sm"
                      >
                        <span className="break-all">{file.fileName}</span>
                        <button className={button} disabled={locked} onClick={() => void onRemoveFile(file)}>
                          <Trash2 className="h-4 w-4" />
                          {t("teachingPlan.removeFileBtn")}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  {(["openAt", "dueAt"] as const).map((field) => (
                    <label key={field} className="text-sm font-medium">
                      {field === "openAt" ? t("teachingPlan.openAtField") : t("teachingPlan.dueAtField")}
                      {required}
                      <input
                        className={control}
                        type="datetime-local"
                        required
                        value={localPlanTime(item[field])}
                        onChange={(e) =>
                          onChange({
                            [field]: e.target.value ? `${e.target.value}:00+07:00` : undefined,
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                {item.kind === "ASSIGNMENT" ? (
                  <label className="block text-sm font-medium">
                    {t("teachingPlan.maxScoreField")}
                    {required}
                    <input
                      className={control}
                      type="number"
                      min={0.01}
                      max={1000}
                      step={0.01}
                      value={item.maxScore ?? 10}
                      onChange={(e) => onChange({ maxScore: Number(e.target.value) })}
                    />
                  </label>
                ) : (
                  <>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={item.scoringEnabled ?? true}
                        onChange={(e) => onChange({ scoringEnabled: e.target.checked })}
                      />
                      {t("teachingPlan.scoringEnabledLabel")}
                    </label>
                    <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{t("teachingPlan.quizDraftNote")}</p>
                  </>
                )}
              </>
            )}
            <label className="block text-sm font-medium">
              {t("teachingPlan.initialStatusField")}
              {required}
              <select
                className={control}
                value={item.status}
                disabled={locked || item.kind === "QUIZ"}
                onChange={(e) =>
                  onChange({
                    status: e.target.value as TeachingPlanItem["status"],
                  })
                }
              >
                <option value="DRAFT">{t("teachingPlan.optionDraft")}</option>
                <option value="PUBLISHED">{t("teachingPlan.optionPublished")}</option>
              </select>
            </label>
            {item.status === "PUBLISHED" && (
              <p className="text-sm text-amber-800">{t("teachingPlan.publishNotice")}</p>
            )}
          </fieldset>
        </div>
        <div className="flex shrink-0 justify-end border-t border-slate-100 px-6 py-4">
          <button className={primary} disabled={locked} onClick={onClose}>
            {t("teachingPlan.doneEditingBtn")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
