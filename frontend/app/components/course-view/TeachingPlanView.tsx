"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Layers3 } from "lucide-react";
import CourseShell, { useCourseContent } from "./CourseShell";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { JobProgress } from "@/components/ui/JobProgress";
import { toast } from "@/components/ui/Toast";
import { queryKeys } from "@/lib/query/keys";
import { uploadContentImage } from "@/lib/api/learning-content-api";
import { resolvePendingImages } from "@/lib/editor/pending-images";
import {
  applyTeachingPlan,
  deletePlanFile,
  fetchTeachingPlan,
  requestTeachingPlanSuggestion,
} from "@/lib/api/teaching-plan-api";
import { newPlanItem, orderPlanModules, planPreviewError, schedulePlanActivities } from "@/lib/teaching-plan-utils";
import type {
  StagedPlanFile,
  TeachingPlanApply,
  TeachingPlanInput,
  TeachingPlanItem,
  TeachingPlanModule,
  TeachingPlanProvenance,
  TeachingPlanResponse,
} from "@/lib/types/teaching-plan";
import { translate, useI18n } from "@/lib/i18n";
import { aiJobStorageKey } from "./ai-job/ai-job-storage";
import { describeAiError } from "./ai-job/ai-errors";
import { useStoredAiJob } from "./ai-job/use-stored-ai-job";
import {
  MAX_PLAN_ITEMS,
  blankPlanModules,
  collectPlanIssues,
  countPlanActivities,
  countPlanItems,
  movePlanEntry,
  proposeInputError,
  totalPlanItems,
} from "./teaching-plan/plan-model";
import { planButton } from "./teaching-plan/plan-ui";
import { usePlanLeaveGuard } from "./teaching-plan/use-plan-leave-guard";
import { usePlanSourceUpload } from "./teaching-plan/use-plan-source-upload";
import type { PlanDragSource } from "./teaching-plan/PlanItemRow";
import { useTeachingPlanQuery } from "./teaching-plan/TeachingPlanLink";
import PlanHeader from "./teaching-plan/PlanHeader";
import PlanInputForm from "./teaching-plan/PlanInputForm";
import PlanOverview from "./teaching-plan/PlanOverview";
import PlanModuleList from "./teaching-plan/PlanModuleList";
import PlanApplyPanel from "./teaching-plan/PlanApplyPanel";
import PlanItemEditor from "./teaching-plan/PlanItemEditor";

const message = (error: unknown) => (error instanceof Error ? error.message : translate("teachingPlan.actionFailed"));
const isAbort = (error: unknown) => (error as { name?: unknown } | null)?.name === "AbortError";

export { TeachingPlanLink } from "./teaching-plan/TeachingPlanLink";

export default function TeachingPlanView({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const { course, reload } = useCourseContent(courseId);
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const planKey = queryKeys.ai.teachingPlan(courseId);
  const planQuery = useTeachingPlanQuery(courseId);
  const context = planQuery.data ?? null;
  const loadError = planQuery.error ? message(planQuery.error) : "";

  const [input, setInput] = useState<TeachingPlanInput>({
    subjectName: "",
    description: "",
    audience: "",
    syllabus: "",
    learningObjectives: "",
    mainTopics: "",
    moduleCount: 4,
  });
  // Lần đầu có dữ liệu khóa học → điền sẵn tên khóa (điều chỉnh state ngay khi vẽ, không cần effect)
  const [seededCourse, setSeededCourse] = useState<string | null>(null);
  if (context && seededCourse !== context.course.id) {
    setSeededCourse(context.course.id);
    setInput((previous) => ({ ...previous, subjectName: context.course.name }));
  }
  const [modules, setModules] = useState<TeachingPlanModule[]>([]);
  const [provenance, setProvenance] = useState<TeachingPlanProvenance>();
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<TeachingPlanApply | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [files, setFiles] = useState<Record<string, StagedPlanFile[]>>({});
  const dragRef = useRef<PlanDragSource>(null);
  const alive = useRef(true);
  const back = `/teacher/content/courses/${courseId}`;
  const sourceUpload = usePlanSourceUpload(courseId);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const leave = usePlanLeaveGuard(dirty, uncertain);

  const plan = context?.plan;

  function discardStagedFiles() {
    const previous = Object.values(files).flat();
    setFiles({});
    return Promise.allSettled(previous.map((file) => deletePlanFile(courseId, file.token)));
  }

  // NC-D1: gợi ý bằng AI chạy qua hàng đợi; jobId nhớ theo khóa học để rời trang rồi quay lại vẫn nhận được kết quả
  const suggestion = useStoredAiJob<TeachingPlanProvenance>(aiJobStorageKey("teaching-plan", courseId), {
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: planKey });
      if (!alive.current || plan || !result?.proposal) return;
      setInput(result.input);
      setModules(orderPlanModules(structuredClone(result.proposal)));
      setProvenance(result);
      setDirty(true);
      setPending(null);
      setError("");
      void discardStagedFiles();
      toast.success(t("teachingPlan.aiSuggestionReady"));
    },
    onFailure: ({ message: reason, cancelled }) => {
      if (!alive.current) return;
      if (cancelled) toast.info(t("teachingPlan.aiCancelled"));
      else setError(`${reason}${t("teachingPlan.errManualFallbackSuffix")}`);
    },
  });
  const aiBusy = starting || suggestion.running;

  const locked = busy || aiBusy || uncertain || context?.course.status !== "ACTIVE";
  const displayModules = plan?.snapshot.modules ?? modules;
  const counts = countPlanItems(displayModules);
  const validation = modules.length ? planPreviewError(input, modules) : "";
  const itemIssues = plan ? [] : collectPlanIssues(modules);
  const activityCount = countPlanActivities(modules);

  function edit(next: TeachingPlanModule[]) {
    setModules(orderPlanModules(next));
    setDirty(true);
    setPending(null);
  }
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
    const next = movePlanEntry(modules, from, item, to, index);
    if (next) edit(next);
  }

  async function propose(ai: boolean, refresh = false) {
    if (inFlight.current || locked) return;
    const inputError = proposeInputError(input, ai);
    if (inputError) {
      setError(t(inputError === "missing" ? "teachingPlan.errMissingInput" : "teachingPlan.errSyllabusShort"));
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
    setError("");
    if (!ai) {
      setModules(blankPlanModules(input.moduleCount, (index) => t("teachingPlan.defaultModuleTitle", { index })));
      setProvenance(undefined);
      setDirty(true);
      setPending(null);
      inFlight.current = true;
      setBusy(true);
      try {
        await discardStagedFiles();
      } finally {
        inFlight.current = false;
        if (alive.current) setBusy(false);
      }
      return;
    }
    inFlight.current = true;
    setStarting(true);
    try {
      await suggestion.start(() => requestTeachingPlanSuggestion(courseId, input, refresh));
    } catch (err) {
      const info = describeAiError(err, t("teachingPlan.actionFailed"));
      if (info.kind === "quota") toast.error(info.message);
      else if (info.kind === "conflict") toast.warning(info.message);
      if (alive.current && info.kind !== "cancelled") setError(`${info.message}${t("teachingPlan.errManualFallbackSuffix")}`);
    } finally {
      inFlight.current = false;
      if (alive.current) setStarting(false);
    }
  }

  async function reconcile() {
    const latest = await queryClient.fetchQuery<TeachingPlanResponse>({
      queryKey: planKey,
      queryFn: ({ signal }) => fetchTeachingPlan(courseId, signal),
      staleTime: 0,
    });
    if (!alive.current) return false;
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
        message: t("teachingPlan.applyConfirmMsg", { modules: modules.length, items: totalPlanItems(counts), published }),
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
      const resolvedModules = await Promise.all(
        payload.modules.map(async (m) => ({
          ...m,
          items: await Promise.all(
            m.items.map(async (item) =>
              item.content
                ? { ...item, content: await resolvePendingImages(item.content, (file) => uploadContentImage(courseId, file)) }
                : item,
            ),
          ),
        })),
      );
      const result = await applyTeachingPlan(courseId, { ...payload, modules: resolvedModules });
      queryClient.setQueryData<TeachingPlanResponse>(planKey, (previous) => (previous ? { ...previous, plan: result.plan } : previous));
      if (alive.current) {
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
      const result = await sourceUpload.stage(key, selectedFiles);
      if (alive.current) {
        setFiles((previous) => ({ ...previous, [key]: [...(previous[key] ?? []), ...result] }));
        const current = modules.flatMap((m) => m.items).find((i) => i.clientKey === key);
        updateItem(key, { fileTokens: [...(current?.fileTokens ?? []), ...result.map((f) => f.token)] });
      }
    } catch (err) {
      if (isAbort(err)) toast.info(t("upload.cancelled"));
      else if (alive.current) setError(message(err));
    } finally {
      inFlight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  async function removeFile(clientKey: string, item: TeachingPlanItem, file: StagedPlanFile) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await deletePlanFile(courseId, file.token);
      setFiles((previous) => ({
        ...previous,
        [clientKey]: (previous[clientKey] ?? []).filter((v) => v.token !== file.token),
      }));
      updateItem(clientKey, { fileTokens: (item.fileTokens ?? []).filter((tkn) => tkn !== file.token) });
    } catch (err) {
      setError(message(err));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  // Hộp xác nhận xóa nằm ở PlanModuleList; ở đây chỉ cập nhật bản đề xuất và dọn tệp chờ
  function deleteModule(mi: number) {
    edit(modules.filter((_, i) => i !== mi));
    changeInput({ moduleCount: modules.length - 1 });
  }

  function deleteItem(mi: number, item: TeachingPlanItem) {
    const staged = files[item.clientKey] ?? [];
    edit(modules.map((v, i) => (i === mi ? { ...v, items: v.items.filter((x) => x.clientKey !== item.clientKey) } : v)));
    if (staged.length) {
      setFiles((all) => {
        const next = { ...all };
        delete next[item.clientKey];
        return next;
      });
      void Promise.allSettled(staged.map((file) => deletePlanFile(courseId, file.token)));
    }
  }

  function addModule() {
    edit([...modules, { title: t("teachingPlan.defaultModuleTitle", { index: modules.length + 1 }), items: [newPlanItem()] }]);
    changeInput({ moduleCount: modules.length + 1 });
  }

  const selected = modules.flatMap((m) => m.items).find((i) => i.clientKey === editing);
  const onEditorUploadStateChange = useCallback((uploading: boolean) => {
    inFlight.current = uploading;
    setBusy(uploading);
  }, []);

  const shownError = error || loadError;
  return (
    <CourseShell course={course} courseId={courseId} role="TEACHER" backHref="/teacher/content/courses" beforeNavigate={leave} pageTitle={plan ? t("teachingPlan.titleApplied") : t("teachingPlan.titlePropose")}>
      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-4 sm:px-6 lg:px-8">
        <PlanHeader
          courseName={course?.name}
          courseHref={back}
          context={context}
          moduleCount={input.moduleCount}
          hasPreview={modules.length > 0}
          error={shownError}
          loadFailed={!!loadError}
          processing={busy}
          onReload={() => void planQuery.refetch()}
        />
        {context && !plan && context.course.status === "ACTIVE" && (
          <PlanInputForm
            input={input}
            hasPreview={modules.length > 0}
            locked={locked}
            busy={busy || aiBusy}
            aiRunning={aiBusy}
            onChange={changeInput}
            onSuggest={(refresh) => void propose(true, refresh)}
            onManual={() => void propose(false)}
          />
        )}
        {suggestion.running && (
          <JobProgress
            status={suggestion.job.status}
            progress={suggestion.job.progress}
            error={suggestion.job.error}
            label={t("teachingPlan.aiWorkingHint")}
            cancelling={suggestion.job.cancelling}
            onCancel={() => void suggestion.job.cancel().catch((err) => toast.fromError(err, t("jobs.cancelFailed")))}
          />
        )}
        {uncertain && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-warning-soft p-4 text-sm">
            <p>{t("teachingPlan.uncertainBanner")}</p>
            <button type="button" className={planButton} disabled={busy} onClick={() => void apply()}>
              {t("teachingPlan.retryApplyBtn")}
            </button>
            <button type="button" className={planButton} disabled={busy} onClick={() => void unlock()}>
              {t("teachingPlan.checkResultBtn")}
            </button>
          </div>
        )}
        {!!displayModules.length && (
          <>
            <PlanOverview
              moduleCount={displayModules.length}
              counts={counts}
              applied={!!plan}
              legacy={!!plan?.legacy}
              activityCount={activityCount}
              locked={locked}
              hasProvenance={!!provenance}
              onApplySchedule={(schedule) => edit(schedulePlanActivities(modules, schedule))}
              onUnlinkAi={() => {
                setProvenance(undefined);
                setDirty(true);
                setPending(null);
              }}
            />
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Layers3 className="h-5 w-5 text-brand" aria-hidden />
              {plan ? t("teachingPlan.appliedHeading") : t("teachingPlan.previewHeading")}
            </h2>
            <PlanModuleList
              modules={displayModules}
              plan={plan}
              courseHref={back}
              locked={locked}
              addDisabled={totalPlanItems(counts) >= MAX_PLAN_ITEMS}
              dragRef={dragRef}
              onMove={move}
              onRename={(mi, title) => edit(modules.map((v, i) => (i === mi ? { ...v, title } : v)))}
              stagedCount={(key) => files[key]?.length ?? 0}
              onDelete={deleteModule}
              onAddItem={(mi, kind) => edit(modules.map((v, i) => (i === mi ? { ...v, items: [...v.items, newPlanItem(kind)] } : v)))}
              onEditItem={setEditing}
              onDeleteItem={deleteItem}
            />
            {!plan && (
              <PlanApplyPanel
                moduleCount={modules.length}
                issues={itemIssues}
                validation={validation}
                error={error}
                processing={busy}
                locked={locked}
                onAddModule={addModule}
                onOpenIssue={setEditing}
                onApply={() => void apply()}
              />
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
          upload={sourceUpload.upload}
          onCancelUpload={sourceUpload.cancel}
          onChange={(patch) => updateItem(selected.clientKey, patch)}
          onClose={() => setEditing(null)}
          onEditorUploadStateChange={onEditorUploadStateChange}
          onUpload={(list) => upload(selected.clientKey, list)}
          onRemoveFile={(file) => removeFile(selected.clientKey, selected, file)}
          error={error}
        />
      )}
    </CourseShell>
  );
}
