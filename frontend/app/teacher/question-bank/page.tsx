"use client";

import QuestionContent, { QUESTION_MARKDOWN_HEADER, QUESTION_MARKDOWN_PREFIX } from "@/components/content/QuestionContent";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FileQuestion,
  History,
  RotateCcw,
  FolderOpen,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Target,
  Trash2,
  X,
} from "lucide-react";
import TeacherShell, { Toast } from "../components/TeacherShell";
import Modal from "../components/Modal";
import { AiGenerateModal, AiReviewList, TargetSetPicker } from "./AiQuestions";
import { BLOOM_META } from "@/lib/learning-objectives";
import {
  createQuestionBankQuestion,
  createQuestionSet,
  deleteQuestionBankQuestion,
  deleteQuestionSet,
  fetchAiQuestionDrafts,
  fetchQuestionBankPage,
  fetchQuestionObjectives,
  fetchQuestionSets,
  fetchQuestionVersions,
  renameQuestionSet,
  restoreQuestionBankQuestion,
  updateQuestionBankQuestion,
} from "@/lib/api/quiz-api";
import type {
  AiQuestionDraftDto,
  QuestionBankQuestionDto,
  QuestionObjectiveOptionDto,
  QuestionSetDto,
  QuestionTypeKey,
} from "@/lib/types/quiz";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

type FilterKey = "all" | "unfiled" | "ai-pending" | "hidden" | string;

const BANK_PAGE_SIZE = 30;

interface ChoiceDraft {
  content: string;
  isCorrect: boolean;
}

function bankErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message.trim() : "";
  if (!raw) return fallback;
  if (raw.includes("401")) return translate("questionBank.errSessionExpired");
  if (raw.includes("403")) return translate("questionBank.errForbidden");
  if (raw.includes("404")) return translate("questionBank.errNotFound");
  return raw;
}

function typeLabel(type: QuestionTypeKey, t: TranslateFn) {
  return type === "MULTIPLE" ? t("questionBank.typeMultiple") : t("questionBank.typeSingle");
}

export default function QuestionBankPage() {
  const { t } = useI18n();
  const [sets, setSets] = useState<QuestionSetDto[]>([]);
  const [unfiledCount, setUnfiledCount] = useState(0);
  const [questions, setQuestions] = useState<QuestionBankQuestionDto[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [pageState, setPageState] = useState<{ sig: string; page: number }>({ sig: "", page: 1 });
  const [listMeta, setListMeta] = useState<{ total: number; totalPages: number }>({ total: 0, totalPages: 1 });
  const [draftWarning, setDraftWarning] = useState("");
  const [versionsOf, setVersionsOf] = useState<QuestionBankQuestionDto | null>(null);
  const [selectedKey, setSelectedKey] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | QuestionTypeKey>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [editor, setEditor] = useState<{ question: QuestionBankQuestionDto | null } | null>(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] = useState<QuestionBankQuestionDto | null>(null);
  const [deletingQuestion, setDeletingQuestion] = useState(false);

  const [setModal, setSetModal] = useState<{ mode: "create" | "rename"; set?: QuestionSetDto } | null>(null);
  const [setName, setSetName] = useState("");
  const [setSaving, setSetSaving] = useState(false);
  const [setModalError, setSetModalError] = useState("");
  const [deleteSetTarget, setDeleteSetTarget] = useState<QuestionSetDto | null>(null);
  const [deletingSet, setDeletingSet] = useState(false);

  const [drafts, setDrafts] = useState<AiQuestionDraftDto[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(true);
  const [generator, setGenerator] = useState<{ courseId?: string; lessonId?: string } | null>(null);
  const [targetSet, setTargetSet] = useState("");
  const [objectives, setObjectives] = useState<QuestionObjectiveOptionDto[]>([]);

  useEffect(() => {
    fetchQuestionObjectives().then(setObjectives).catch(() => undefined);
  }, []);

  const reviewing = selectedKey === "ai-pending";
  const showingHidden = selectedKey === "hidden";

  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2800);
  };
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const loadSets = useCallback(async () => {
    const [setsData, unfiled, hidden] = await Promise.all([
      fetchQuestionSets(),
      fetchQuestionBankPage(undefined, undefined, { unfiled: true }, 1, 1),
      fetchQuestionBankPage(undefined, undefined, { status: "HIDDEN" }, 1, 1),
    ]);
    setSets(setsData);
    setUnfiledCount(unfiled.total);
    setHiddenCount(hidden.total);
  }, []);

  const loadDrafts = useCallback(async () => {
    try {
      setDrafts(await fetchAiQuestionDrafts("PENDING"));
    } catch (err) {
      setError(bankErrorMessage(err, translate("questionBank.errLoadDrafts")));
    } finally {
      setDraftsLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadDrafts);
    const params = new URLSearchParams(window.location.search);
    const lessonId = params.get("generate");
    if (lessonId && /^\d+$/.test(lessonId)) {
      const courseId = params.get("course");
      void Promise.resolve().then(() =>
        setGenerator({ lessonId, courseId: courseId && /^\d+$/.test(courseId) ? courseId : undefined }),
      );
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [loadDrafts]);

  const loadSeq = useRef(0);
  const filterSig = `${selectedKey}|${search}|${typeFilter}`;
  const pageNo = pageState.sig === filterSig ? pageState.page : 1;
  const goToPage = (page: number) => setPageState({ sig: filterSig, page });

  const loadQuestions = useCallback(async () => {
    if (selectedKey === "ai-pending") return;
    const seq = ++loadSeq.current;
    setLoading(true);
    setError("");
    try {
      const data = await fetchQuestionBankPage(
        search,
        typeFilter === "ALL" ? undefined : typeFilter,
        selectedKey === "all"
          ? undefined
          : selectedKey === "hidden"
            ? { status: "HIDDEN" }
            : selectedKey === "unfiled"
              ? { unfiled: true }
              : { setId: selectedKey },
        pageNo,
        BANK_PAGE_SIZE,
      );
      if (seq !== loadSeq.current) return;
      setQuestions(data.items);
      setListMeta({ total: data.total, totalPages: data.totalPages });
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(bankErrorMessage(err, translate("questionBank.errLoadBank")));
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [search, selectedKey, typeFilter, pageNo]);

  useEffect(() => {
    void Promise.resolve()
      .then(() => loadSets())
      .catch((err) => setError(bankErrorMessage(err, translate("questionBank.errLoadSets"))));
  }, [loadSets]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadQuestions(), 250);
    return () => window.clearTimeout(timer);
  }, [loadQuestions]);

  const totalCount = useMemo(
    () => unfiledCount + sets.reduce((sum, set) => sum + set.questionCount, 0),
    [sets, unfiledCount],
  );

  const selectedSet = useMemo(() => sets.find((set) => set.id === selectedKey) ?? null, [sets, selectedKey]);

  const defaultSetId =
    selectedKey !== "all" && selectedKey !== "unfiled" && selectedKey !== "ai-pending" && selectedKey !== "hidden"
      ? selectedKey
      : null;

  const refreshAll = async () => {
    await Promise.all([loadSets(), loadQuestions()]);
  };

  const openCreateSet = () => {
    setSetModal({ mode: "create" });
    setSetName("");
    setSetModalError("");
  };

  const openRenameSet = (set: QuestionSetDto) => {
    setSetModal({ mode: "rename", set });
    setSetName(set.name);
    setSetModalError("");
  };

  const saveSet = async () => {
    if (!setModal) return;
    const name = setName.trim();
    if (!name) {
      setSetModalError(t("questionBank.errEmptySetName"));
      return;
    }

    setSetSaving(true);
    setSetModalError("");
    try {
      if (setModal.mode === "create") {
        const created = await createQuestionSet(name);
        await loadSets();
        setSelectedKey(created.id);
        showToast(t("questionBank.createdSetToast", { name: created.name }));
      } else if (setModal.set) {
        const updated = await renameQuestionSet(setModal.set.id, name);
        await loadSets();
        showToast(t("questionBank.renamedSetToast", { name: updated.name }));
      }
      setSetModal(null);
    } catch (err) {
      setSetModalError(bankErrorMessage(err, t("questionBank.errSaveSet")));
    } finally {
      setSetSaving(false);
    }
  };

  const confirmDeleteSet = async () => {
    if (!deleteSetTarget) return;
    setDeletingSet(true);
    try {
      await deleteQuestionSet(deleteSetTarget.id);
      if (selectedKey === deleteSetTarget.id) setSelectedKey("all");
      await refreshAll();
      showToast(t("questionBank.deletedSetToast", { name: deleteSetTarget.name }));
      setDeleteSetTarget(null);
    } catch (err) {
      setError(bankErrorMessage(err, t("questionBank.errDeleteSet")));
    } finally {
      setDeletingSet(false);
    }
  };

  const confirmDeleteQuestion = async () => {
    if (!deleteQuestionTarget) return;
    setDeletingQuestion(true);
    try {
      await deleteQuestionBankQuestion(deleteQuestionTarget.id, Boolean(draftWarning));
      await refreshAll();
      showToast(t("questionBank.hiddenQuestionToast"));
      setDeleteQuestionTarget(null);
      setDraftWarning("");
    } catch (err) {
      const message = bankErrorMessage(err, t("questionBank.errHideQuestion"));
      if (!draftWarning && message.includes("đề nháp")) setDraftWarning(message);
      else setError(message);
    } finally {
      setDeletingQuestion(false);
    }
  };

  const restoreQuestion = async (question: QuestionBankQuestionDto) => {
    try {
      await restoreQuestionBankQuestion(question.id);
      await refreshAll();
      showToast(t("questionBank.restoredQuestionToast"));
    } catch (err) {
      setError(bankErrorMessage(err, t("questionBank.errRestoreQuestion")));
    }
  };

  const handleQuestionSaved = async (message: string) => {
    setEditor(null);
    await refreshAll();
    showToast(message);
  };

  return (
    <TeacherShell
      activeId="question-bank"
      activeHref="/teacher/question-bank"
      searchPlaceholder={t("questionBank.searchTopbarPlaceholder")}
      searchValue={search}
      onSearchChange={setSearch}
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight text-slate-900">{t("questionBank.heading")}</h1>
          <p className="mt-1 text-[14px] text-slate-500">{t("questionBank.subheading")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGenerator({})}
            className="flex items-center gap-2 rounded-lg bg-brand text-white hover:bg-brand-hover px-4 py-2.5 text-[14px] font-semibold shadow-xs transition"
          >
            <Sparkles className="h-4 w-4" /> {t("questionBank.aiGenerateBtn")}
          </button>
          <button
            type="button"
            onClick={() => setEditor({ question: null })}
            className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" /> {t("questionBank.createQuestionBtn")}
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-medium text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError("")}
            aria-label={t("questionBank.closeAlertAria")}
            className="rounded p-0.5 text-red-500 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-104px)] lg:overflow-y-auto">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-slate-900">{t("questionBank.setsHeading")}</h2>
            <button
              type="button"
              onClick={openCreateSet}
              title={t("questionBank.createSetTitle")}
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-brand"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-1">
            <FilterButton
              active={selectedKey === "all"}
              icon={<Layers className="h-4 w-4" />}
              label={t("questionBank.filterAll")}
              count={totalCount}
              onClick={() => setSelectedKey("all")}
            />
            {sets.map((set) => (
              <div
                key={set.id}
                className={`group flex items-center rounded-lg transition ${
                  selectedKey === set.id ? "bg-blue-50 text-brand" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedKey(set.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-[13.5px] font-medium"
                >
                  <FolderOpen className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate" title={set.name}>
                    {set.name}
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                      selectedKey === set.id ? "bg-white/80 text-brand" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {set.questionCount}
                  </span>
                </button>
                <div className="flex shrink-0 items-center pr-1 opacity-100 transition focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => openRenameSet(set)}
                    title={t("questionBank.renameSetTitle")}
                    className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteSetTarget(set)}
                    title={t("questionBank.deleteSetTitle")}
                    className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            <FilterButton
              active={selectedKey === "unfiled"}
              icon={<FileQuestion className="h-4 w-4" />}
              label={t("questionBank.filterUnfiled")}
              count={unfiledCount}
              onClick={() => setSelectedKey("unfiled")}
            />
            <FilterButton
              active={showingHidden}
              icon={<EyeOff className="h-4 w-4" />}
              label={t("questionBank.filterHidden")}
              count={hiddenCount}
              onClick={() => setSelectedKey("hidden")}
            />
            <div className="my-2 border-t border-slate-100" />
            <FilterButton
              active={reviewing}
              icon={<Sparkles className="h-4 w-4" />}
              label={t("questionBank.filterAiPending")}
              count={drafts.length}
              onClick={() => setSelectedKey("ai-pending")}
            />
          </div>

          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2.5 text-[12px] leading-relaxed text-slate-500">
            {t("questionBank.sidebarNote")}
          </p>
        </aside>

        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-bold text-slate-900">
                  {reviewing
                    ? t("questionBank.titleAiPending")
                    : selectedKey === "all"
                      ? t("questionBank.titleAll")
                      : showingHidden
                        ? t("questionBank.titleHidden")
                        : selectedKey === "unfiled"
                          ? t("questionBank.titleUnfiled")
                          : selectedSet?.name || t("questionBank.titleFallback")}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-slate-500">
                  {reviewing
                    ? t("questionBank.subAiCount", { count: drafts.length })
                    : showingHidden
                      ? t("questionBank.subHiddenCount", { count: listMeta.total })
                      : t("questionBank.subActiveCount", { count: listMeta.total })}
                </p>
              </div>
              {reviewing && drafts.length > 0 && (
                <TargetSetPicker sets={sets} value={targetSet} onChange={setTargetSet} />
              )}
              {!reviewing && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder={t("questionBank.searchContentPlaceholder")}
                      className="h-9 w-full min-w-[220px] rounded-lg border border-slate-300 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                    />
                  </div>
                  <select
                    value={typeFilter}
                    onChange={(event) => setTypeFilter(event.target.value as "ALL" | QuestionTypeKey)}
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
                drafts={drafts}
                loading={draftsLoading}
                targetSet={sets.some((s) => s.id === targetSet) ? targetSet : ""}
                notify={showToast}
                onGenerate={() => setGenerator({})}
                onReviewed={(draftId, accepted) => {
                  setDrafts((list) => list.filter((d) => d.id !== draftId));
                  if (accepted) void loadSets();
                }}
              />
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-14 text-[13.5px] text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-brand" />
                {t("questionBank.loadingQuestions")}
              </div>
            ) : questions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-14 text-center">
                <FileQuestion className="mx-auto h-9 w-9 text-slate-400" />
                <p className="mt-3 text-[14px] font-semibold text-slate-700">
                  {showingHidden ? t("questionBank.emptyHiddenTitle") : t("questionBank.emptyActiveTitle")}
                </p>
                <p className="mt-1 text-[13px] text-slate-500">
                  {search.trim() || typeFilter !== "ALL" ? t("questionBank.emptyFilteredSub") : t("questionBank.emptyInitialSub")}
                </p>
                <button
                  type="button"
                  onClick={() => setEditor({ question: null })}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover"
                >
                  <Plus className="h-4 w-4" /> {t("questionBank.createQuestionBtn")}
                </button>
              </div>
            ) : (
              <ul className="space-y-3">
                {questions.map((question) => (
                  <li
                    key={question.id}
                    className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300 hover:shadow-xs"
                  >
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <QuestionContent content={question.content} className="text-[14px] font-semibold leading-relaxed text-slate-900" />
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11.5px] font-semibold text-brand">
                            {typeLabel(question.questionType, t)}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600">
                            {t("questionBank.pointsBadge", { score: question.defaultScore })}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600">
                            v{question.version}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600">
                            {t("questionBank.choicesBadge", { count: question.choices.length })}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
                              question.usageCount > 0 ? "bg-green-50 text-green-700" : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {question.usageCount > 0
                              ? t("questionBank.usedInQuizzesBadge", { count: question.usageCount })
                              : t("questionBank.unusedBadge")}
                          </span>
                          {question.sourceLesson && (
                            <span
                              title={t("questionBank.sourceLessonTitle", { title: question.sourceLesson.title })}
                              className="inline-flex max-w-[260px] items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600"
                            >
                              <Sparkles className="h-3 w-3 shrink-0 text-slate-500" />
                              <span className="truncate">{question.sourceLesson.title}</span>
                            </span>
                          )}
                          {question.objective && (
                            <span
                              title={t("questionBank.objectiveTitle", { content: question.objective.content })}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset ${BLOOM_META[question.objective.bloomLevel].badge}`}
                            >
                              <Target className="h-3 w-3 shrink-0" />
                              {BLOOM_META[question.objective.bloomLevel].label}
                            </span>
                          )}
                          {question.setName && (
                            <span className="rounded-full bg-purple-50 px-2 py-0.5 text-[11.5px] font-semibold text-purple-700">
                              {question.setName}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {question.version > 1 && (
                          <button
                            type="button"
                            onClick={() => setVersionsOf(question)}
                            title={t("questionBank.versionHistoryTitle")}
                            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-brand"
                          >
                            <History className="h-4 w-4" />
                          </button>
                        )}
                        {showingHidden ? (
                          <button
                            type="button"
                            onClick={() => void restoreQuestion(question)}
                            title={t("questionBank.restoreQuestionTitle")}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[12.5px] font-semibold text-brand hover:bg-blue-50"
                          >
                            <RotateCcw className="h-4 w-4" /> {t("questionBank.restoreBtn")}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditor({ question })}
                              title={t("questionBank.editQuestionTitle")}
                              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-brand"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDraftWarning("");
                                setDeleteQuestionTarget(question);
                              }}
                              title={t("questionBank.hideQuestionTitle")}
                              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!reviewing && !loading && listMeta.totalPages > 1 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[13px]">
                <button
                  type="button"
                  disabled={pageNo <= 1}
                  onClick={() => goToPage(pageNo - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" /> {t("questionBank.prevBtn")}
                </button>
                <span className="px-2 text-slate-500">
                  {t("questionBank.pageSummary", { page: pageNo, pages: listMeta.totalPages, total: listMeta.total })}
                </span>
                <button
                  type="button"
                  disabled={pageNo >= listMeta.totalPages}
                  onClick={() => goToPage(pageNo + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  {t("questionBank.nextBtn")} <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {generator && (
        <AiGenerateModal
          initialCourseId={generator.courseId}
          initialLessonId={generator.lessonId}
          onClose={() => setGenerator(null)}
          onGenerated={({ created, requested, partial, rateLimited }) => {
            setGenerator(null);
            setSelectedKey("ai-pending");
            setDraftsLoading(true);
            void loadDrafts();
            showToast(
              created >= requested
                ? t("questionBank.aiGeneratedFullToast", { created })
                : rateLimited
                  ? t("questionBank.aiGeneratedRateLimitedToast", { created, requested })
                  : partial
                    ? t("questionBank.aiGeneratedPartialToast", { created, requested })
                    : t("questionBank.aiGeneratedShortLessonToast", { created, requested }),
            );
          }}
        />
      )}

      {editor && (
        <QuestionFormModal
          key={editor.question?.id ?? "new-question"}
          question={editor.question}
          sets={sets}
          objectives={objectives}
          defaultSetId={defaultSetId}
          onClose={() => setEditor(null)}
          onSaved={handleQuestionSaved}
        />
      )}

      <Modal
        open={!!setModal}
        onClose={() => !setSaving && setSetModal(null)}
        title={setModal?.mode === "create" ? t("questionBank.createSetTitle") : t("questionBank.renameSetModalTitle")}
        widthClass="max-w-[440px]"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveSet();
          }}
          className="space-y-4"
        >
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{t("questionBank.setNameLabel")}</span>
            <input
              autoFocus
              value={setName}
              onChange={(event) => setSetName(event.target.value)}
              maxLength={255}
              placeholder={t("questionBank.setNamePlaceholder")}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
            />
          </label>
          {setModalError && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
              {setModalError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={setSaving}
              onClick={() => setSetModal(null)}
              className="rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={setSaving}
              className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {setSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              {setModal?.mode === "create" ? t("questionBank.createSetBtn") : t("questionBank.saveNameBtn")}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleteSetTarget}
        onClose={() => !deletingSet && setDeleteSetTarget(null)}
        title={t("questionBank.deleteSetConfirmTitle")}
        widthClass="max-w-[440px]"
      >
        <div className="space-y-4">
          <p className="text-[13.5px] leading-relaxed text-slate-600">
            {t("questionBank.deleteSetConfirmBody", { name: deleteSetTarget?.name ?? "" })}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deletingSet}
              onClick={() => setDeleteSetTarget(null)}
              className="rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              disabled={deletingSet}
              onClick={() => void confirmDeleteSet()}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {deletingSet && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("questionBank.deleteSetBtn")}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!deleteQuestionTarget}
        onClose={() => {
          if (deletingQuestion) return;
          setDeleteQuestionTarget(null);
          setDraftWarning("");
        }}
        title={t("questionBank.hideQuestionConfirmTitle")}
        widthClass="max-w-[480px]"
      >
        <div className="space-y-4">
          <p className="text-[13.5px] leading-relaxed text-slate-600">{t("questionBank.hideQuestionConfirmBody")}</p>
          {draftWarning && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {draftWarning}
            </p>
          )}
          {deleteQuestionTarget && (
            <QuestionContent content={deleteQuestionTarget.content} className="rounded-lg bg-slate-50 px-3 py-2.5 text-[13px] text-slate-700" />
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deletingQuestion}
              onClick={() => setDeleteQuestionTarget(null)}
              className="rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              {t("common.cancel")}
            </button>
            <button
              type="button"
              disabled={deletingQuestion}
              onClick={() => void confirmDeleteQuestion()}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {deletingQuestion && <Loader2 className="h-4 w-4 animate-spin" />}
              {draftWarning ? t("questionBank.hideAnywayBtn") : t("questionBank.hideQuestionBtn")}
            </button>
          </div>
        </div>
      </Modal>

      {versionsOf && <VersionsModal question={versionsOf} onClose={() => setVersionsOf(null)} />}

      <Toast message={toast} />
    </TeacherShell>
  );
}

function VersionsModal({ question, onClose }: { question: QuestionBankQuestionDto; onClose: () => void }) {
  const { t, intlLocale } = useI18n();
  const [versions, setVersions] = useState<QuestionBankQuestionDto[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchQuestionVersions(question.id)
      .then((rows) => active && setVersions(rows))
      .catch((err) => active && setError(bankErrorMessage(err, translate("questionBank.errLoadVersions"))));
    return () => {
      active = false;
    };
  }, [question.id]);
  return (
    <Modal open onClose={onClose} title={t("questionBank.versionHistoryTitle")} widthClass="max-w-[640px]">
      {error ? (
        <p className="text-[13.5px] text-red-600">{error}</p>
      ) : !versions ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-brand" />
        </div>
      ) : (
        <ol className="max-h-[60vh] space-y-3 overflow-y-auto">
          {versions.map((v) => (
            <li key={v.id} className="rounded-xl border border-slate-200 p-3">
              <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">v{v.version}</span>
                <span className={`rounded-full px-2 py-0.5 ${v.status === "ACTIVE" ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                  {v.status === "ACTIVE" ? t("questionBank.statusActive") : t("questionBank.statusReplacedHidden")}
                </span>
                <span className="text-slate-500">{new Date(v.createdAt).toLocaleString(intlLocale)}</span>
                {v.usageCount > 0 && (
                  <span className="text-slate-500">{t("questionBank.versionUsageSuffix", { count: v.usageCount })}</span>
                )}
              </div>
              <QuestionContent content={v.content} className="text-[13.5px] font-semibold text-slate-900" />
              <ul className="mt-1.5 space-y-0.5 text-[13px]">
                {v.choices.map((c, i) => (
                  <li key={c.id} className={c.isCorrect ? "font-semibold text-emerald-700" : "text-slate-600"}>
                    {String.fromCharCode(65 + i)}. {c.content}
                    {c.isCorrect && " ✓"}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
}

function FilterButton({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  count: number;
  onClick: () => void;
}) {
  const activeClass = "bg-blue-50 text-brand";
  const badgeClass = active ? "bg-white/80 text-brand" : "bg-slate-100 text-slate-500";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium transition ${
        active ? activeClass : "text-slate-600 hover:bg-slate-50"
      }`}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${badgeClass}`}>{count}</span>
    </button>
  );
}

function QuestionFormModal({
  question,
  sets,
  objectives,
  defaultSetId,
  onClose,
  onSaved,
}: {
  question: QuestionBankQuestionDto | null;
  sets: QuestionSetDto[];
  objectives: QuestionObjectiveOptionDto[];
  defaultSetId: string | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const [markdown, setMarkdown] = useState(() => QUESTION_MARKDOWN_HEADER.test(question?.content ?? ""));
  const [content, setContent] = useState(() => (question?.content ?? "").replace(QUESTION_MARKDOWN_HEADER, ""));
  const markdownPrefix = markdown ? QUESTION_MARKDOWN_PREFIX : "";
  const [questionType, setQuestionType] = useState<QuestionTypeKey>(question?.questionType ?? "SINGLE");
  const [defaultScore, setDefaultScore] = useState(question?.defaultScore ?? "1");
  const [setId, setSetId] = useState(question ? (question.setId ?? "") : (defaultSetId ?? ""));
  const [choices, setChoices] = useState<ChoiceDraft[]>(
    question
      ? question.choices.map((choice) => ({
          content: choice.content,
          isCorrect: choice.isCorrect,
        }))
      : [
          { content: "", isCorrect: true },
          { content: "", isCorrect: false },
        ],
  );
  const [explanation, setExplanation] = useState(question?.explanation ?? "");
  const [objectiveId, setObjectiveId] = useState(question?.objective?.id ?? "");

  const objectiveGroups = useMemo(() => {
    void locale;
    const groups = new Map<string, { label: string; items: { id: string; label: string }[] }>();
    for (const o of objectives) {
      const group = groups.get(o.moduleId) ?? { label: `${o.courseCode} · ${o.moduleTitle}`, items: [] };
      group.items.push({ id: o.id, label: `${BLOOM_META[o.bloomLevel].label} · ${o.content}` });
      groups.set(o.moduleId, group);
    }
    return [...groups.values()];
  }, [objectives, locale]);

  const attached = question?.objective && !objectives.some((o) => o.id === question.objective!.id) ? question.objective : null;
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const isUsed = (question?.usageCount ?? 0) > 0;

  const changeType = (next: QuestionTypeKey) => {
    setQuestionType(next);
    if (next === "SINGLE") {
      setChoices((prev) => {
        const firstCorrect = prev.findIndex((choice) => choice.isCorrect);
        const keep = firstCorrect >= 0 ? firstCorrect : 0;
        return prev.map((choice, index) => ({
          ...choice,
          isCorrect: index === keep,
        }));
      });
    }
  };

  const toggleCorrect = (index: number) => {
    setChoices((prev) =>
      prev.map((choice, choiceIndex) => {
        if (questionType === "SINGLE") {
          return { ...choice, isCorrect: choiceIndex === index };
        }
        return choiceIndex === index ? { ...choice, isCorrect: !choice.isCorrect } : choice;
      }),
    );
  };

  const submit = async () => {
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      setFormError(t("questionBank.errEmptyQuestion"));
      return;
    }
    if (choices.length < 2) {
      setFormError(t("questionBank.errMinChoices"));
      return;
    }
    const normalizedChoices = choices.map((choice) => ({
      content: choice.content.trim(),
      isCorrect: choice.isCorrect,
    }));
    if (normalizedChoices.some((choice) => !choice.content)) {
      setFormError(t("questionBank.errEmptyChoice"));
      return;
    }
    const correctCount = normalizedChoices.filter((choice) => choice.isCorrect).length;
    if (correctCount === 0) {
      setFormError(t("questionBank.errNoCorrect"));
      return;
    }
    if (questionType === "SINGLE" && correctCount !== 1) {
      setFormError(t("questionBank.errSingleExactOne"));
      return;
    }
    if (questionType === "MULTIPLE" && correctCount < 2) {
      setFormError(t("questionBank.errMultiMinTwo"));
      return;
    }
    if (questionType === "MULTIPLE" && correctCount === normalizedChoices.length) {
      setFormError(t("questionBank.errMultiNeedWrong"));
      return;
    }
    const seenChoices = new Map<string, number>();
    for (const [index, choice] of normalizedChoices.entries()) {
      const key = choice.content.replace(/\s+/g, " ").toLocaleLowerCase(locale);
      const first = seenChoices.get(key);
      if (first !== undefined) {
        setFormError(t("questionBank.errDuplicateChoice", { second: index + 1, first: first + 1 }));
        return;
      }
      seenChoices.set(key, index);
    }
    const score = Number(defaultScore);
    if (!Number.isFinite(score) || score < 0.01) {
      setFormError(t("questionBank.errMinDefaultScore"));
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      if (question) {
        const updated = await updateQuestionBankQuestion(question.id, {
          content: markdownPrefix + trimmedContent,
          questionType,
          defaultScore: score,
          setId: setId || null,
          explanation: explanation.trim(),
          objectiveId: objectiveId || null,
          choices: normalizedChoices,
        });
        await onSaved(
          updated.version > question.version
            ? t("questionBank.savedNewVersionToast", { version: updated.version })
            : t("questionBank.updatedQuestionToast"),
        );
      } else {
        await createQuestionBankQuestion({
          content: markdownPrefix + trimmedContent,
          questionType,
          defaultScore: score,
          ...(setId ? { setId } : {}),
          ...(explanation.trim() ? { explanation: explanation.trim() } : {}),
          ...(objectiveId ? { objectiveId } : {}),
          choices: normalizedChoices,
        });
        await onSaved(t("questionBank.addedQuestionToast"));
      }
    } catch (err) {
      setFormError(bankErrorMessage(err, t("questionBank.errSaveQuestion")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={question ? t("questionBank.editQuestionTitle") : t("questionBank.createQuestionModalTitle")}
      widthClass="max-w-[760px]"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="max-h-[72vh] space-y-4 overflow-y-auto pr-1"
      >
        {isUsed && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-800">
            {t("questionBank.usedQuestionBanner", { count: question?.usageCount ?? 0 })}
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
            {t("questionBank.questionContentLabel")} <span className="text-red-500">*</span>
          </span>
          <textarea
            autoFocus
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={3}
            maxLength={5000 - markdownPrefix.length}
            aria-describedby={markdown ? "question-format-help" : undefined}
            placeholder={t("questionBank.questionContentPlaceholder")}
            className="w-full resize-y rounded-lg border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={markdown} onChange={(event) => setMarkdown(event.target.checked)} className="accent-brand" />
          {t("questionBank.markdownLabel")}
        </label>
        {markdown && (
          <>
            <p id="question-format-help" className="text-xs text-slate-600">
              {t("questionBank.markdownHelp")}
            </p>
            {content.trim() && (
              <div className="rounded-lg border border-slate-200 p-3 text-sm">
                <p className="mb-2 font-semibold text-slate-700">{t("questionBank.previewHeading")}</p>
                <QuestionContent content={markdownPrefix + content} />
              </div>
            )}
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{t("questionBank.questionTypeLabel")}</span>
            <select
              value={questionType}
              onChange={(event) => changeType(event.target.value as QuestionTypeKey)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
            >
              <option value="SINGLE">{t("questionBank.typeSingle")}</option>
              <option value="MULTIPLE">{t("questionBank.typeMultiple")}</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{t("questionBank.defaultScoreLabel")}</span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={defaultScore}
              onChange={(event) => setDefaultScore(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{t("questionBank.questionSetLabel")}</span>
            <select
              value={setId}
              onChange={(event) => setSetId(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
            >
              <option value="">{t("questionBank.filterUnfiled")}</option>
              {sets.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] font-semibold text-slate-700">
                {t("questionBank.choicesHeading")} <span className="text-red-500">*</span>
              </p>
              <p className="mt-0.5 text-[12px] text-slate-500">
                {questionType === "SINGLE" ? t("questionBank.singleChoiceHint") : t("questionBank.multiChoiceHint")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setChoices((prev) => [...prev, { content: "", isCorrect: false }])}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> {t("questionBank.addChoiceBtn")}
            </button>
          </div>

          <div className="space-y-2">
            {choices.map((choice, index) => (
              <div
                key={index}
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2"
              >
                <input
                  type={questionType === "SINGLE" ? "radio" : "checkbox"}
                  name="correct-choice"
                  checked={choice.isCorrect}
                  onChange={() => toggleCorrect(index)}
                  title={t("questionBank.markCorrectTitle")}
                  className="h-4 w-4 shrink-0 accent-brand"
                />
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white text-[11.5px] font-bold text-slate-500">
                  {String.fromCharCode(65 + index)}
                </span>
                <input
                  value={choice.content}
                  onChange={(event) =>
                    setChoices((prev) =>
                      prev.map((item, choiceIndex) =>
                        choiceIndex === index ? { ...item, content: event.target.value } : item,
                      ),
                    )
                  }
                  placeholder={t("questionBank.choicePlaceholder", { letter: String.fromCharCode(65 + index) })}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                />
                {choice.isCorrect && (
                  <span className="hidden shrink-0 items-center gap-1 text-[11.5px] font-semibold text-green-700 sm:flex">
                    <Check className="h-3.5 w-3.5" /> {t("questionBank.correctBadge")}
                  </span>
                )}
                <button
                  type="button"
                  disabled={choices.length <= 2}
                  onClick={() => setChoices((prev) => prev.filter((_, choiceIndex) => choiceIndex !== index))}
                  title={t("questionBank.removeChoiceTitle")}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
            {t("questionBank.explanationLabel")} <span className="font-normal text-slate-400">{t("questionBank.optionalParen")}</span>
          </span>
          <textarea
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            rows={2}
            maxLength={1500}
            placeholder={t("questionBank.explanationPlaceholder")}
            className="w-full resize-y rounded-lg border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
          />
        </label>

        {(objectiveGroups.length > 0 || attached) && (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              {t("questionBank.objectiveLabel")} <span className="font-normal text-slate-400">{t("questionBank.optionalParen")}</span>
            </span>
            <select
              value={objectiveId}
              onChange={(event) => setObjectiveId(event.target.value)}
              className="h-10 w-full truncate rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
            >
              <option value="">{t("questionBank.noObjectiveOption")}</option>
              {attached && (
                <option value={attached.id}>
                  {BLOOM_META[attached.bloomLevel].label} · {attached.content}
                </option>
              )}
              {objectiveGroups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}

        {formError && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
            {formError}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {question ? t("questionBank.saveChangesBtn") : t("questionBank.createQuestionBtn")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
