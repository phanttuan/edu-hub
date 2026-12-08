"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Plus, Search, Sparkles } from "lucide-react";
import QuestionContent from "@/components/content/QuestionContent";
import { Button, ConfirmDialog, Dialog } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { useShellPage } from "@/app/components/common/AppShell";
import { ApiError } from "@/lib/api/http-client";
import {
  createQuestionSet,
  deleteQuestionBankQuestion,
  deleteQuestionSet,
  renameQuestionSet,
  restoreQuestionBankQuestion,
} from "@/lib/api/quiz-api";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import type { QuestionBankQuestionDto, QuestionSetDto, QuestionTypeKey } from "@/lib/types/quiz";
import { AiGenerateModal, AiReviewList, TargetSetPicker } from "./AiQuestions";
import QuestionBankSidebar from "./QuestionBankSidebar";
import QuestionFormModal from "./QuestionFormModal";
import QuestionList from "./QuestionList";
import SetNameDialog from "./SetNameDialog";
import VersionsModal from "./VersionsModal";
import { aiGeneratedMessage, defaultSetIdFor, type FilterKey } from "./question-bank-utils";
import { useQuestionBankData } from "./useQuestionBankData";

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message.trim()) || fallback;

/**
 * Ngân hàng câu hỏi của giáo viên (CH-105): bộ câu hỏi, câu đã ẩn, câu AI chờ duyệt.
 * NC-C3: phần hiển thị tách sang các thành phần con; dữ liệu qua `useQuestionBankData` (TanStack Query, NC-C4).
 */
export default function QuestionBankPage() {
  const { t } = useI18n();
  usePageTitle(t("nav.questionBank"));
  const [selectedKey, setSelectedKey] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | QuestionTypeKey>("ALL");
  const [pageState, setPageState] = useState<{ sig: string; page: number }>({ sig: "", page: 1 });

  const [editor, setEditor] = useState<{ question: QuestionBankQuestionDto | null } | null>(null);
  const [versionsOf, setVersionsOf] = useState<QuestionBankQuestionDto | null>(null);
  const [hideTarget, setHideTarget] = useState<QuestionBankQuestionDto | null>(null);
  const [draftWarning, setDraftWarning] = useState("");
  const [hiding, setHiding] = useState(false);
  const [setModal, setSetModal] = useState<{ mode: "create" | "rename"; set?: QuestionSetDto } | null>(null);
  const [deleteSetTarget, setDeleteSetTarget] = useState<QuestionSetDto | null>(null);
  const [deletingSet, setDeletingSet] = useState(false);
  const [generator, setGenerator] = useState<{ courseId?: string; lessonId?: string } | null>(null);
  const [targetSet, setTargetSet] = useState("");

  // Đổi bộ lọc / từ khóa → về trang 1 (khóa trang theo chữ ký bộ lọc, không cần effect đặt lại)
  const filterSig = `${selectedKey}|${search.trim()}|${typeFilter}`;
  const page = pageState.sig === filterSig ? pageState.page : 1;
  const goToPage = (next: number) => setPageState({ sig: filterSig, page: next });

  const { sets, counts, list, drafts, objectives, refresh, refreshDrafts, removeDraft } = useQuestionBankData({
    selectedKey,
    search,
    typeFilter,
    page,
  });
  const setList = useMemo(() => sets.data ?? [], [sets.data]);
  const draftList = drafts.data ?? [];

  const reviewing = selectedKey === "ai-pending";
  const showingHidden = selectedKey === "hidden";
  const selectedSet = setList.find((set) => set.id === selectedKey) ?? null;
  const unfiledCount = counts.data?.unfiled ?? 0;
  const totalCount = useMemo(() => unfiledCount + setList.reduce((sum, set) => sum + set.questionCount, 0), [setList, unfiledCount]);
  const loadError = list.error ?? sets.error ?? drafts.error;

  // Mở sẵn hộp sinh câu hỏi khi đến từ trình soạn bài học (`?generate=<lessonId>&course=<courseId>`)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const lessonId = params.get("generate");
    if (!lessonId || !/^\d+$/.test(lessonId)) return;
    const courseId = params.get("course");
    void Promise.resolve().then(() => setGenerator({ lessonId, courseId: courseId && /^\d+$/.test(courseId) ? courseId : undefined }));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  useShellPage({
    activeId: "question-bank",
    searchPlaceholder: t("questionBank.searchTopbarPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  const saveSet = async (name: string) => {
    if (!setModal) return;
    if (setModal.mode === "create") {
      const created = await createQuestionSet(name);
      await refresh();
      setSelectedKey(created.id);
      toast.success(t("questionBank.createdSetToast", { name: created.name }));
    } else if (setModal.set) {
      const updated = await renameQuestionSet(setModal.set.id, name);
      await refresh();
      toast.success(t("questionBank.renamedSetToast", { name: updated.name }));
    }
    setSetModal(null);
  };

  const confirmDeleteSet = async () => {
    if (!deleteSetTarget) return;
    setDeletingSet(true);
    try {
      await deleteQuestionSet(deleteSetTarget.id);
      if (selectedKey === deleteSetTarget.id) setSelectedKey("all");
      await refresh();
      toast.success(t("questionBank.deletedSetToast", { name: deleteSetTarget.name }));
      setDeleteSetTarget(null);
    } catch (err) {
      toast.error(errorMessage(err, t("questionBank.errDeleteSet")));
    } finally {
      setDeletingSet(false);
    }
  };

  const closeHide = () => {
    if (hiding) return;
    setHideTarget(null);
    setDraftWarning("");
  };

  const confirmHide = async () => {
    if (!hideTarget) return;
    setHiding(true);
    try {
      await deleteQuestionBankQuestion(hideTarget.id, Boolean(draftWarning));
      await refresh();
      toast.success(t("questionBank.hiddenQuestionToast"));
      setHideTarget(null);
      setDraftWarning("");
    } catch (err) {
      const message = errorMessage(err, t("questionBank.errHideQuestion"));
      // 409 QUESTION_IN_DRAFT_QUIZ: câu nằm trong đề nháp → hỏi lại, lần sau gửi `force`
      if (!draftWarning && err instanceof ApiError && err.status === 409) setDraftWarning(message);
      else toast.error(message);
    } finally {
      setHiding(false);
    }
  };

  const restore = async (question: QuestionBankQuestionDto) => {
    try {
      await restoreQuestionBankQuestion(question.id);
      await refresh();
      toast.success(t("questionBank.restoredQuestionToast"));
    } catch (err) {
      toast.error(errorMessage(err, t("questionBank.errRestoreQuestion")));
    }
  };

  const heading = reviewing
    ? t("questionBank.titleAiPending")
    : selectedKey === "all"
      ? t("questionBank.titleAll")
      : showingHidden
        ? t("questionBank.titleHidden")
        : selectedKey === "unfiled"
          ? t("questionBank.titleUnfiled")
          : selectedSet?.name || t("questionBank.titleFallback");
  const listTotal = list.data?.meta.total ?? 0;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight text-slate-900">{t("questionBank.heading")}</h1>
          <p className="mt-1 text-[14px] text-muted">{t("questionBank.subheading")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AiQuotaBadge />
          <Button variant="ai" icon={Sparkles} onClick={() => setGenerator({})}>
            {t("questionBank.aiGenerateBtn")}
          </Button>
          <Button icon={Plus} onClick={() => setEditor({ question: null })}>
            {t("questionBank.createQuestionBtn")}
          </Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-danger-soft px-4 py-3 text-[13px] font-medium text-danger">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="flex-1">{errorMessage(loadError, t("questionBank.errLoadBank"))}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <QuestionBankSidebar
          sets={setList}
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          totalCount={totalCount}
          unfiledCount={unfiledCount}
          hiddenCount={counts.data?.hidden ?? 0}
          draftCount={draftList.length}
          onCreateSet={() => setSetModal({ mode: "create" })}
          onRenameSet={(set) => setSetModal({ mode: "rename", set })}
          onDeleteSet={setDeleteSetTarget}
        />

        <section aria-labelledby="question-bank-list-heading" className="min-w-0 rounded-2xl border border-line bg-white shadow-xs">
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="question-bank-list-heading" className="text-[16px] font-bold text-slate-900">
                  {heading}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-muted" aria-live="polite">
                  {reviewing
                    ? t("questionBank.subAiCount", { count: draftList.length })
                    : showingHidden
                      ? t("questionBank.subHiddenCount", { count: listTotal })
                      : t("questionBank.subActiveCount", { count: listTotal })}
                </p>
              </div>
              {reviewing && draftList.length > 0 && <TargetSetPicker sets={setList} value={targetSet} onChange={setTargetSet} />}
              {!reviewing && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      aria-label={t("questionBank.searchContentAria")}
                      placeholder={t("questionBank.searchContentPlaceholder")}
                      className="h-9 w-full min-w-[220px] rounded-lg border border-slate-300 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
                    />
                  </div>
                  <select
                    value={typeFilter}
                    onChange={(event) => setTypeFilter(event.target.value as "ALL" | QuestionTypeKey)}
                    aria-label={t("questionBank.typeFilterAria")}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-brand"
                  >
                    <option value="ALL">{t("questionBank.filterAllTypes")}</option>
                    <option value="SINGLE">{t("questionBank.typeSingle")}</option>
                    <option value="MULTIPLE">{t("questionBank.typeMultiple")}</option>
                  </select>
                </div>
              )}
            </div>
          </div>

          <div className="p-4">
            {reviewing ? (
              <AiReviewList
                drafts={draftList}
                loading={drafts.isPending}
                targetSet={setList.some((s) => s.id === targetSet) ? targetSet : ""}
                onGenerate={() => setGenerator({})}
                onReviewed={(draftId, accepted) => {
                  removeDraft(draftId);
                  if (accepted) void refresh();
                }}
              />
            ) : (
              <QuestionList
                data={list.data}
                loading={list.isPending}
                fetching={list.isFetching}
                showingHidden={showingHidden}
                filtered={!!search.trim() || typeFilter !== "ALL"}
                onPageChange={goToPage}
                onCreate={() => setEditor({ question: null })}
                onEdit={(question) => setEditor({ question })}
                onHide={(question) => {
                  setDraftWarning("");
                  setHideTarget(question);
                }}
                onRestore={(question) => void restore(question)}
                onShowVersions={setVersionsOf}
              />
            )}
          </div>
        </section>
      </div>

      {generator && (
        <AiGenerateModal
          initialCourseId={generator.courseId}
          initialLessonId={generator.lessonId}
          onClose={() => setGenerator(null)}
          onGenerated={(result, requested) => {
            setGenerator(null);
            setSelectedKey("ai-pending");
            void refreshDrafts();
            const summary = aiGeneratedMessage(result, requested);
            const text = t(summary.key, summary.params);
            if (summary.complete) toast.success(text);
            else toast.warning(text);
          }}
        />
      )}

      {editor && (
        <QuestionFormModal
          key={editor.question?.id ?? "new-question"}
          question={editor.question}
          sets={setList}
          objectives={objectives.data ?? []}
          defaultSetId={defaultSetIdFor(selectedKey)}
          onClose={() => setEditor(null)}
          onSaved={async (message) => {
            setEditor(null);
            await refresh();
            toast.success(message);
          }}
        />
      )}

      {setModal && <SetNameDialog mode={setModal.mode} set={setModal.set} onClose={() => setSetModal(null)} onSubmit={saveSet} />}

      <ConfirmDialog
        open={!!deleteSetTarget}
        tone="danger"
        title={t("questionBank.deleteSetConfirmTitle")}
        message={t("questionBank.deleteSetConfirmBody", { name: deleteSetTarget?.name ?? "" })}
        confirmText={t("questionBank.deleteSetBtn")}
        loading={deletingSet}
        onConfirm={() => void confirmDeleteSet()}
        onCancel={() => !deletingSet && setDeleteSetTarget(null)}
      />

      <Dialog
        open={!!hideTarget}
        onClose={closeHide}
        dismissible={!hiding}
        role="alertdialog"
        size="md"
        title={t("questionBank.hideQuestionConfirmTitle")}
        description={t("questionBank.hideQuestionConfirmBody")}
        footer={
          <>
            <Button variant="secondary" disabled={hiding} onClick={closeHide} data-autofocus>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={hiding} onClick={() => void confirmHide()}>
              {draftWarning ? t("questionBank.hideAnywayBtn") : t("questionBank.hideQuestionBtn")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {draftWarning && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-warning-soft px-3 py-2.5 text-[13px] text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {draftWarning}
            </p>
          )}
          {hideTarget && <QuestionContent content={hideTarget.content} className="rounded-lg bg-slate-50 px-3 py-2.5 text-[13px] text-slate-700" />}
        </div>
      </Dialog>

      {versionsOf && <VersionsModal question={versionsOf} onClose={() => setVersionsOf(null)} />}
    </>
  );
}
