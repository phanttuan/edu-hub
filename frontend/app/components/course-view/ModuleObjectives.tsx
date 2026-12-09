"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Pencil, Plus, Sparkles, Target, Trash2, X } from "lucide-react";
import { Button, Dialog, useConfirm } from "@/components/ui";
import { JobProgress } from "@/components/ui/JobProgress";
import { toast } from "@/components/ui/Toast";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { saveModuleObjectives, startObjectiveSuggestion } from "@/lib/api/learning-content-api";
import { useStoredAiJob } from "./ai-job/use-stored-ai-job";
import { aiJobStorageKey } from "./ai-job/ai-job-storage";
import { describeAiError } from "./ai-job/ai-errors";
import {
  BLOOM_LEVELS,
  BLOOM_META,
  MAX_OBJECTIVES_PER_MODULE,
  OBJECTIVE_MAX_LENGTH,
  OBJECTIVE_MIN_LENGTH,
  objectiveKey,
} from "@/lib/learning-objectives";
import type { BloomLevel, LearningObjectiveDto, ModuleDto, ObjectiveSuggestionsDto } from "@/lib/types/learning-content";
import { translate, useI18n } from "@/lib/i18n";

function BloomBadge({ level }: { level: BloomLevel }) {
  const meta = BLOOM_META[level];
  return (
    <span
      title={meta.hint}
      className={`inline-flex h-6 w-[78px] shrink-0 items-center justify-center rounded-md text-[11.5px] font-semibold ring-1 ring-inset ${meta.badge}`}
    >
      {meta.label}
    </span>
  );
}

/**
 * Mục tiêu học tập ở đầu một chủ đề (CH-166).
 * Học viên chỉ xem; giáo viên phụ trách mở hộp thoại để sửa, có thể nhờ AI gợi ý.
 * Không hiển thị gì với học viên khi chủ đề chưa có mục tiêu.
 */
export default function ModuleObjectives({
  courseId,
  module,
  canEdit,
  onSaved,
}: {
  courseId: string;
  module: ModuleDto;
  canEdit: boolean;
  onSaved: () => void | Promise<unknown>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const objectives = module.learningObjectives ?? [];

  if (!objectives.length && !canEdit) return null;

  return (
    <div className="mx-3 mt-3 mb-1 rounded-xl border border-brand/15 bg-brand-soft/40 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[13px] font-bold text-slate-800">
          <Target className="h-4 w-4 text-brand" aria-hidden />
          {t("moduleObjectives.heading")}
          {objectives.length > 0 && <span className="font-medium text-slate-500">({objectives.length})</span>}
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            {objectives.length ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {objectives.length ? t("moduleObjectives.editBtn") : t("moduleObjectives.addBtn")}
          </button>
        )}
      </div>

      {objectives.length > 0 ? (
        <>
          <p className="mt-1.5 text-[12.5px] text-slate-500">{t("moduleObjectives.intro")}</p>
          <ol className="mt-1.5 space-y-1.5">
            {objectives.map((objective, index) => (
              <li key={objective.id} className="flex items-center gap-2.5 text-[13.5px] leading-relaxed text-slate-700">
                <span className="w-5 shrink-0 text-right font-semibold tabular-nums text-slate-500">{index + 1}.</span>
                <span className="min-w-0 flex-1">{objective.content}</span>
                <BloomBadge level={objective.bloomLevel} />
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="mt-1.5 text-[12.5px] text-slate-500">{t("moduleObjectives.empty")}</p>
      )}

      {open && (
        <ObjectivesEditor
          courseId={courseId}
          module={module}
          initial={objectives}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            try {
              await onSaved();
            } finally {
              setOpen(false);
              toast.success(translate("moduleObjectives.savedToast"));
            }
          }}
        />
      )}
    </div>
  );
}

type Draft = { key: string; id?: string; content: string; bloomLevel: BloomLevel; aiRequestId?: string };
type Suggestion = { content: string; bloomLevel: BloomLevel; requestId: string };

let keySeed = 0;
const nextKey = () => `obj-${++keySeed}`;

function ObjectivesEditor({
  courseId,
  module,
  initial,
  onClose,
  onSaved,
}: {
  courseId: string;
  module: ModuleDto;
  initial: LearningObjectiveDto[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { t } = useI18n();
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    initial.map((o) => ({ key: nextKey(), id: o.id, content: o.content, bloomLevel: o.bloomLevel })),
  );
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [aiError, setAiError] = useState("");
  /** Đang gửi yêu cầu khởi chạy (trước khi máy chủ trả jobId) */
  const [starting, setStarting] = useState(false);
  /**
   * Gợi ý mục tiêu chạy qua hàng đợi (NC-A3 / NC-D1): máy chủ trả 202 + jobId; jobId được nhớ theo chủ đề trong
   * sessionStorage nên đóng hộp thoại / rời trang rồi mở lại vẫn theo dõi tiếp và nhận kết quả.
   */
  const aiJob = useStoredAiJob<ObjectiveSuggestionsDto>(aiJobStorageKey("objective-suggest", courseId, module.id), {
    onSuccess: ({ suggestions: items, requestId }) => {
      setAiError(items.length ? "" : translate("moduleObjectives.errNoNewAi"));
      setSuggestions(items.map((item) => ({ ...item, requestId })));
    },
    onFailure: ({ message, cancelled }) => setAiError(cancelled ? translate("moduleObjectives.aiCancelled") : message),
  });
  const suggesting = starting || aiJob.running;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!suggesting) return;
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [suggesting]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();

  const full = drafts.length >= MAX_OBJECTIVES_PER_MODULE;
  const takenKeys = useMemo(() => new Set(drafts.map((d) => objectiveKey(d.content))), [drafts]);
  const visibleSuggestions = suggestions.filter((s) => !takenKeys.has(objectiveKey(s.content)));

  const rowErrors = useMemo(() => {
    const seen = new Set<string>();
    return drafts.map((d) => {
      const text = d.content.trim();
      if (text.length < OBJECTIVE_MIN_LENGTH) return t("moduleObjectives.errMinChars", { min: OBJECTIVE_MIN_LENGTH });
      const key = objectiveKey(text);
      if (seen.has(key)) return t("moduleObjectives.errDuplicate");
      seen.add(key);
      return "";
    });
  }, [drafts, t]);

  const update = (key: string, patch: Partial<Draft>) =>
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const addRow = (row?: Omit<Draft, "key">) => {
    if (full) return;
    setDrafts((list) => [...list, { key: nextKey(), content: "", bloomLevel: "UNDERSTAND", ...row }]);
    requestAnimationFrame(() => listEnd.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  const askAi = async () => {
    setStarting(true);
    setAiError("");
    try {
      await aiJob.start(() => startObjectiveSuggestion(courseId, module.id));
    } catch (err) {
      const info = describeAiError(err, translate("moduleObjectives.errAiFailed"));
      setAiError(info.message);
      // Hết lượt AI trong ngày (429 AI_QUOTA_EXCEEDED) → báo rõ bằng thông báo nổi
      if (info.kind === "quota") toast.error(translate("moduleObjectives.aiQuotaTitle"), info.message);
    } finally {
      setStarting(false);
    }
  };

  const accept = (s: Suggestion) => addRow({ content: s.content, bloomLevel: s.bloomLevel, aiRequestId: s.requestId });
  const acceptAll = () => {
    const room = MAX_OBJECTIVES_PER_MODULE - drafts.length;
    setDrafts((list) => [
      ...list,
      ...visibleSuggestions
        .slice(0, room)
        .map((s) => ({ key: nextKey(), content: s.content, bloomLevel: s.bloomLevel, aiRequestId: s.requestId })),
    ]);
  };

  const dirty =
    drafts.length !== initial.length ||
    drafts.some((d, i) => d.id !== initial[i]?.id || d.content !== initial[i]?.content || d.bloomLevel !== initial[i]?.bloomLevel);
  const close = async () => {
    if (saving) return;
    if (
      dirty &&
      !(await confirm({
        title: t("moduleObjectives.discardTitle"),
        message: t("moduleObjectives.discardMessage"),
        confirmText: t("moduleObjectives.discardConfirm"),
        tone: "warning",
      }))
    )
      return;
    onClose();
  };

  const save = async () => {
    setShowErrors(true);
    if (rowErrors.some(Boolean)) {
      setError(t("moduleObjectives.errFixHighlighted"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await saveModuleObjectives(
        courseId,
        module.id,
        drafts.map((d) => ({
          ...(d.id ? { id: d.id } : {}),
          content: d.content.trim().replace(/\s+/g, " "),
          bloomLevel: d.bloomLevel,
          ...(d.aiRequestId ? { aiRequestId: d.aiRequestId } : {}),
        })),
      );
      await onSaved();
    } catch (err) {
      setError((err as Error)?.message || translate("moduleObjectives.errSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      size="lg"
      title={t("moduleObjectives.modalTitle", { title: module.title })}
      footer={
        <>
          <Button variant="ghost" icon={X} onClick={close} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button onClick={save} loading={saving}>
            {saving ? t("moduleObjectives.savingBtn") : t("moduleObjectives.saveBtn")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-slate-500">{t("moduleObjectives.modalGuide")}</p>

        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
              <Sparkles className="h-4 w-4 text-brand" aria-hidden />
              {t("moduleObjectives.aiSectionTitle")}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <AiQuotaBadge />
              <Button
                variant="ai"
                size="sm"
                icon={Sparkles}
                onClick={askAi}
                loading={suggesting}
                disabled={saving || full}
                title={full ? t("moduleObjectives.maxReachedTitle") : undefined}
              >
                {suggesting ? t("moduleObjectives.suggestingBtn") : suggestions.length ? t("moduleObjectives.resuggestBtn") : t("moduleObjectives.suggestBtn")}
              </Button>
            </div>
          </div>

          {suggesting && (
            <JobProgress
              className="mt-3"
              status={aiJob.job.status ?? "PENDING"}
              progress={aiJob.job.progress}
              label={slow ? t("moduleObjectives.aiSlowHint") : t("moduleObjectives.aiReadingHint")}
              onCancel={aiJob.running ? () => void aiJob.job.cancel() : undefined}
              cancelling={aiJob.job.cancelling}
            />
          )}
          {suggesting && (
            <ul className="mt-3 space-y-2" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <li key={i} className="h-9 animate-pulse rounded-lg bg-slate-200/70" />
              ))}
            </ul>
          )}

          {!suggesting && aiError && <p className="mt-2 text-[12.5px] text-rose-600">{aiError}</p>}

          {!suggesting && visibleSuggestions.length > 0 && (
            <>
              <ul className="mt-3 space-y-1.5">
                {visibleSuggestions.map((s) => (
                  <li key={s.content} className="flex items-center gap-2.5 rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
                    <span className="min-w-0 flex-1 text-[13px] leading-relaxed text-slate-700">{s.content}</span>
                    <BloomBadge level={s.bloomLevel} />
                    <button
                      type="button"
                      onClick={() => accept(s)}
                      disabled={full}
                      className="flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-semibold text-brand transition hover:bg-brand-soft disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> {t("moduleObjectives.addSingleBtn")}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-[11.5px] text-slate-500">{t("moduleObjectives.aiReviewHint")}</p>
                <button
                  type="button"
                  onClick={acceptAll}
                  disabled={full}
                  className="flex items-center gap-1 text-[12px] font-semibold text-brand hover:underline disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5" /> {t("moduleObjectives.addAllBtn")}
                </button>
              </div>
            </>
          )}
        </section>

        <section>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[13px] font-bold text-slate-800">
              {t("moduleObjectives.listTitle")} <span className="font-medium text-slate-500">{drafts.length}/{MAX_OBJECTIVES_PER_MODULE}</span>
            </p>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-[13px] text-slate-500">
              {t("moduleObjectives.emptyDrafts")}
            </div>
          ) : (
            <ol className="space-y-2">
              {drafts.map((d, index) => {
                const rowError = showErrors ? rowErrors[index] : "";
                return (
                  <li key={d.key}>
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                      <span className="w-5 shrink-0 text-right text-[13px] font-semibold tabular-nums text-slate-500">{index + 1}.</span>
                      <textarea
                        style={{ flexBasis: "calc(100% - 28px)" }}
                        aria-label={t("moduleObjectives.objectiveInputAria", { index: index + 1 })}
                        value={d.content}
                        onChange={(e) => update(d.key, { content: e.target.value })}
                        rows={2}
                        maxLength={OBJECTIVE_MAX_LENGTH}
                        placeholder={t("moduleObjectives.objectivePlaceholder")}
                        aria-invalid={!!rowError}
                        className={`min-w-0 flex-1 resize-none rounded-lg border px-3 py-2 text-[13.5px] leading-relaxed outline-none transition focus:ring-4 ${
                          rowError
                            ? "border-rose-300 bg-rose-50/40 focus:border-rose-400 focus:ring-rose-100"
                            : "border-slate-200 focus:border-brand focus:ring-brand/15"
                        }`}
                      />
                      <select
                        value={d.bloomLevel}
                        onChange={(e) => update(d.key, { bloomLevel: e.target.value as BloomLevel })}
                        aria-label={t("moduleObjectives.bloomSelectAria")}
                        title={BLOOM_META[d.bloomLevel].hint}
                        className="h-10 w-[118px] shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[13px] outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
                      >
                        {BLOOM_LEVELS.map((level) => (
                          <option key={level} value={level}>
                            {BLOOM_META[level].label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setDrafts((list) => list.filter((x) => x.key !== d.key))}
                        aria-label={t("moduleObjectives.deleteObjectiveAria", { index: index + 1 })}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    {rowError && <p className="mt-1 ml-7 text-[11.5px] text-rose-600">{rowError}</p>}
                  </li>
                );
              })}
            </ol>
          )}
          <div ref={listEnd} />

          <button
            type="button"
            onClick={() => addRow()}
            disabled={full}
            className="mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-4 w-4" /> {t("moduleObjectives.addBtn")}
          </button>
        </section>
      </div>

      {error && (
        <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
