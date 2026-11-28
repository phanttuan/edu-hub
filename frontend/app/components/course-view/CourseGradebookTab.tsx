"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ArrowUpDown,
  Award,
  CheckCircle2,
  CheckSquare,
  ClipboardList,
  Download,
  FileSpreadsheet,
  History,
  Info,
  Loader2,
  Pencil,
  Search,
  Settings,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import {
  downloadCourseGradebook,
  fetchCourseGradebook,
  deleteCourseGrade,
  fillMissingWithZero,
  fetchGradeHistory,
  updateCourseGrade,
  updateCourseGradeConfig,
} from "@/lib/api/gradebook-api";
import type {
  GradebookExportFormat,
  GradebookItemDto,
  GradebookMatrixResponse,
  GradebookStudentRowDto,
  GradeHistoryEntryDto,
} from "@/lib/types/gradebook";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { formatDateTime } from "@/lib/assignment-utils";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

function htmlToText(html: string): string {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n");
  if (typeof document === "undefined") return withBreaks.replace(/<[^>]+>/g, "").trim();
  const el = document.createElement("textarea");
  el.innerHTML = withBreaks.replace(/<[^>]+>/g, "");
  return el.value.replace(/\n{3,}/g, "\n\n").trim();
}

interface CourseGradebookTabProps {
  courseId: string;
  coursePath: string;
  isArchived: boolean;
  onToast: (msg: string) => void;
}

type CategoryFilter = "ALL" | "ASSIGNMENT" | "QUIZ";

interface EditingCell {
  item: GradebookItemDto;
  row: GradebookStudentRowDto;
}

function scoreToneClass(scoreOn10Str: string | null | undefined): string {
  if (!scoreOn10Str) return "text-slate-400";
  const val = Number(scoreOn10Str);
  if (Number.isNaN(val)) return "text-slate-700";
  if (val >= 8) return "text-emerald-700";
  if (val >= 5) return "text-slate-800";
  return "text-rose-600";
}

function finalBadgeClass(scoreOn10Str: string | null | undefined): string {
  if (!scoreOn10Str) return "text-slate-400";
  const val = Number(scoreOn10Str);
  if (Number.isNaN(val)) return "bg-slate-100 text-slate-700";
  if (val >= 8) return "bg-emerald-50 text-emerald-700 border border-emerald-200";
  if (val >= 5) return "bg-blue-50 text-brand border border-blue-200";
  return "bg-rose-50 text-rose-700 border border-rose-200";
}

function formulaText(config: GradebookMatrixResponse["config"], t: TranslateFn): string {
  const group =
    config.aggregation === "TOTAL_POINTS" ? t("gradebook.formulaTotalPoints") : t("gradebook.formulaMeanPercent");
  const missing = config.missingAsZero ? t("gradebook.formulaMissingZero") : t("gradebook.formulaGradedOnly");
  return `${group}; ${missing}.`;
}

export default function CourseGradebookTab({
  courseId,
  coursePath,
  isArchived,
  onToast,
}: CourseGradebookTabProps) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const [data, setData] = useState<GradebookMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [fillingItemId, setFillingItemId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [sortAsc, setSortAsc] = useState(true);
  const [exporting, setExporting] = useState<GradebookExportFormat | null>(null);

  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [assignmentWeightInput, setAssignmentWeightInput] = useState("50");
  const [quizWeightInput, setQuizWeightInput] = useState("50");
  const [missingAsZeroInput, setMissingAsZeroInput] = useState(false);
  const [aggregationInput, setAggregationInput] = useState<GradebookMatrixResponse["config"]["aggregation"]>("MEAN_OF_PERCENT");
  const [configError, setConfigError] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [scoreInput, setScoreInput] = useState("");
  const [feedbackInput, setFeedbackInput] = useState("");
  const [feedbackDirty, setFeedbackDirty] = useState(false);
  const openCellRef = useRef<string | null>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [editError, setEditError] = useState("");
  const [savingGrade, setSavingGrade] = useState(false);
  const [history, setHistory] = useState<GradeHistoryEntryDto[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyFailed, setHistoryFailed] = useState(false);

  const loadGradebook = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchCourseGradebook(courseId);
      setData(res);
    } catch (err) {
      setForbidden(isForbiddenError(err));
      setError(err instanceof Error ? err.message : translate("gradebook.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void Promise.resolve().then(loadGradebook);
  }, [loadGradebook]);

  const openConfigModal = () => {
    if (!data) return;
    setAssignmentWeightInput(String(Number(data.config.assignmentWeight)));
    setQuizWeightInput(String(Number(data.config.quizWeight)));
    setMissingAsZeroInput(Boolean(data.config.missingAsZero));
    setAggregationInput(data.config.aggregation ?? "MEAN_OF_PERCENT");
    setConfigError("");
    setConfigModalOpen(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const wA = Number(assignmentWeightInput);
    const wQ = Number(quizWeightInput);
    if (!Number.isFinite(wA) || !Number.isFinite(wQ) || wA < 0 || wQ < 0) {
      setConfigError(t("gradebook.errWeightNegative"));
      return;
    }
    const sum = Math.round((wA + wQ) * 100) / 100;
    if (sum !== 100) {
      setConfigError(t("gradebook.errWeightSum", { sum: sum.toFixed(2) }));
      return;
    }

    setSavingConfig(true);
    setConfigError("");
    try {
      await updateCourseGradeConfig(courseId, {
        assignmentWeight: wA,
        quizWeight: wQ,
        missingAsZero: missingAsZeroInput,
        aggregation: aggregationInput,
      });
      setConfigModalOpen(false);
      onToast(t("gradebook.configSavedToast"));
      await loadGradebook();
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : t("gradebook.configSaveFailed"));
    } finally {
      setSavingConfig(false);
    }
  };

  const canEdit = !isArchived && data?.course.status !== "ARCHIVED";

  const openEditCell = (item: GradebookItemDto, row: GradebookStudentRowDto) => {
    if (!canEdit) return;
    const cell = row.grades[item.id];
    const key = `${item.id}:${row.student.id}`;
    openCellRef.current = key;
    setEditing({ item, row });
    setScoreInput(cell ? cell.score : "");
    setFeedbackInput("");
    setHistoryFailed(false);
    setFeedbackDirty(false);
    setReasonInput("");
    setEditError("");
    setHistory(null);
    setHistoryLoading(true);
    fetchGradeHistory(courseId, item.id, row.student.id)
      .then((res) => {
        if (openCellRef.current !== key) return;
        setHistory(res.history);
        setFeedbackInput(res.current?.feedback ? htmlToText(res.current.feedback) : "");
      })
      .catch(() => {
        if (openCellRef.current !== key) return;
        setHistory([]);
        setHistoryFailed(true);
      })
      .finally(() => {
        if (openCellRef.current === key) setHistoryLoading(false);
      });
  };

  const closeEdit = () => {
    if (savingGrade) return;
    setEditing(null);
  };

  const isEditing = editing !== null;
  const editDialogRef = useDialogFocus(isEditing);
  const configDialogRef = useDialogFocus(configModalOpen);
  useEffect(() => {
    if (!isEditing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingGrade) setEditing(null);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [isEditing, savingGrade]);

  useEffect(() => {
    if (!configModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingConfig) setConfigModalOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [configModalOpen, savingConfig]);

  const handleDeleteGrade = async () => {
    if (!editing) return;
    const isQuiz = editing.item.category === "QUIZ";
    const ok = await confirm(
      isQuiz
        ? {
            tone: "warning",
            title: t("gradebook.restoreAutoTitle"),
            message: t("gradebook.restoreAutoBody", { name: editing.row.student.fullName }),
            confirmText: t("gradebook.restoreAutoBtn"),
          }
        : {
            tone: "danger",
            title: t("gradebook.deleteGradeTitle"),
            message: t("gradebook.deleteGradeBody", { name: editing.row.student.fullName }),
            confirmText: t("gradebook.deleteGradeBtn"),
          },
    );
    if (!ok) return;
    setSavingGrade(true);
    setEditError("");
    try {
      await deleteCourseGrade(courseId, editing.item.id, editing.row.student.id, reasonInput);
      onToast(
        isQuiz
          ? t("gradebook.restoredAutoToast", { name: editing.row.student.fullName })
          : t("gradebook.deletedGradeToast", { name: editing.row.student.fullName }),
      );
      setEditing(null);
      await loadGradebook();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("gradebook.deleteGradeFailed"));
    } finally {
      setSavingGrade(false);
    }
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const max = Number(editing.item.maxScore);
    const parsed = Number(scoreInput.trim().replace(",", "."));
    if (scoreInput.trim() === "" || !Number.isFinite(parsed)) {
      setEditError(t("gradebook.errInvalidScore"));
      return;
    }
    if (parsed < 0 || parsed > max) {
      setEditError(t("gradebook.errScoreRange", { max: Number(editing.item.maxScore) }));
      return;
    }
    setSavingGrade(true);
    setEditError("");
    try {
      const saved = await updateCourseGrade(courseId, editing.item.id, editing.row.student.id, {
        score: Math.round(parsed * 100) / 100,
        ...(feedbackDirty ? { feedback: feedbackInput.trim() === "" ? null : feedbackInput } : {}),
        ...(reasonInput.trim() ? { reason: reasonInput.trim() } : {}),
      });
      onToast(
        t("gradebook.savedGradeToast", {
          score: saved.score,
          max: saved.maxScore,
          name: editing.row.student.fullName,
        }) + (saved.overridden ? t("gradebook.overriddenSuffix") : ""),
      );
      setEditing(null);
      await loadGradebook();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : t("gradebook.saveGradeFailed"));
    } finally {
      setSavingGrade(false);
    }
  };

  const handleFillMissing = async (item: GradebookItemDto) => {
    const missingCount = (data?.rows ?? []).filter((r) => r.missingItemIds?.includes(item.id) && !r.pendingItemIds?.includes(item.id)).length;
    const ok = await confirm({
      tone: "warning",
      title: t("gradebook.fillZeroTitle"),
      message: t("gradebook.fillZeroBody", { count: missingCount, title: item.title }),
      confirmText: t("gradebook.fillZeroConfirm"),
    });
    if (!ok) return;
    setFillingItemId(item.id);
    try {
      const res = await fillMissingWithZero(courseId, item.id);
      onToast(res.created > 0 ? t("gradebook.filledZeroToast", { count: res.created }) : t("gradebook.fillZeroNoneToast"));
      await loadGradebook();
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("gradebook.fillZeroFailed"));
    } finally {
      setFillingItemId(null);
    }
  };

  const handleExport = async (format: GradebookExportFormat) => {
    if (exporting) return;
    setExporting(format);
    try {
      const fileName = await downloadCourseGradebook(courseId, format);
      onToast(t("gradebook.downloadedToast", { fileName }));
    } catch (err) {
      onToast(err instanceof Error ? err.message : t("gradebook.exportFailed"));
    } finally {
      setExporting(null);
    }
  };

  const assignmentItems = useMemo(
    () => (data?.items ?? []).filter((i) => i.category === "ASSIGNMENT"),
    [data],
  );
  const quizItems = useMemo(
    () => (data?.items ?? []).filter((i) => i.category === "QUIZ"),
    [data],
  );

  const showAssignments =
    assignmentItems.length > 0 && (categoryFilter === "ALL" || categoryFilter === "ASSIGNMENT");
  const showQuizzes = quizItems.length > 0 && (categoryFilter === "ALL" || categoryFilter === "QUIZ");
  const hasBothCategories = assignmentItems.length > 0 && quizItems.length > 0;
  const groupWeight = (cat: "ASSIGNMENT" | "QUIZ") => {
    const configured = Number(cat === "ASSIGNMENT" ? data?.config.assignmentWeight : data?.config.quizWeight);
    return hasBothCategories ? configured : configured > 0 ? 100 : 0;
  };

  const filteredRows = useMemo(() => {
    const rows = [...(data?.rows ?? [])];
    const q = searchQuery.trim().toLowerCase();
    const searched = q
      ? rows.filter(
          (r) =>
            r.student.fullName.toLowerCase().includes(q) ||
            r.student.email.toLowerCase().includes(q),
        )
      : rows;
    const matched = pendingOnly ? searched.filter((r) => (r.pendingItemIds?.length ?? 0) > 0) : searched;

    matched.sort((a, b) => {
      const cmp = a.student.fullName.localeCompare(b.student.fullName, locale);
      return sortAsc ? cmp : -cmp;
    });
    return matched;
  }, [data, searchQuery, sortAsc, pendingOnly, locale]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-brand" />
        <p className="text-sm font-medium text-slate-600">{t("gradebook.loadingGradebook")}</p>
      </div>
    );
  }

  if (error && forbidden) {
    return <AccessDenied variant="inline" message={error} onRetry={() => void loadGradebook()} />;
  }
  if (error || !data) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-xs">
        <p className="font-semibold text-rose-600">{error || t("gradebook.cannotDisplay")}</p>
        <button
          type="button"
          onClick={() => void loadGradebook()}
          className="mt-3 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
        >
          {t("common.retry")}
        </button>
      </div>
    );
  }

  const renderItemLink = (item: GradebookItemDto) => {
    const href =
      item.category === "ASSIGNMENT"
        ? `${coursePath}/assignments/${item.sourceId}`
        : `${coursePath}/quizzes/${item.sourceId}`;
    return (
      <>
        <Link href={href} className="line-clamp-1 font-semibold text-brand hover:underline" title={item.title}>
          {item.title}
        </Link>
        {item.gradesHidden && (
          <span
            className="mt-0.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700"
            title={t("gradebook.hiddenTitle")}
          >
            {t("gradebook.hiddenBadge")}
          </span>
        )}
        {canEdit && data?.rows.some((r) => r.missingItemIds?.includes(item.id) && !r.grades[item.id]) && (
          <button
            type="button"
            onClick={() => void handleFillMissing(item)}
            disabled={fillingItemId !== null}
            className="mt-0.5 block w-full text-right text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-60"
            title={t("gradebook.fillZeroColTitle")}
          >
            {fillingItemId === item.id ? t("gradebook.fillingZero") : t("gradebook.fillZeroBtn")}
          </button>
        )}
      </>
    );
  };

  const renderGradeCell = (item: GradebookItemDto, row: GradebookStudentRowDto) => {
    const cell = row.grades[item.id];
    const overridden = item.category === "QUIZ" && cell?.gradingMethod === "MANUAL";
    const pending = !cell && row.pendingItemIds?.includes(item.id);
    const missing = !cell && !pending && row.missingItemIds?.includes(item.id);
    const content = cell ? (
      <span className="inline-flex items-center gap-1">
        {overridden && (
          <span title={t("gradebook.overriddenDotTitle")} className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
        )}
        <span className={`font-semibold ${scoreToneClass(cell.scoreOn10)}`}>{cell.score}</span>
        <span className="text-[11px] text-slate-600">/ {Number(item.maxScore)}</span>
      </span>
    ) : pending ? (
      <span className="text-[12px] font-semibold text-amber-700" title={t("gradebook.pendingCellTitle")}>
        {t("gradebook.pendingCell")}
      </span>
    ) : missing ? (
      <span
        className="text-[12px] font-semibold text-rose-600"
        title={data.config.missingAsZero ? t("gradebook.missingZeroTitle") : t("gradebook.missingTitle")}
      >
        {t("gradebook.missingCell")}
        {data.config.missingAsZero ? " (0)" : ""}
      </span>
    ) : (
      <span className="text-slate-400">-</span>
    );
    if (!canEdit) {
      return (
        <td key={item.id} className="border-r border-slate-100 px-3 py-3 text-right tabular-nums">
          {content}
        </td>
      );
    }
    return (
      <td key={item.id} className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">
        <button
          type="button"
          onClick={() => openEditCell(item, row)}
          title={cell ? t("gradebook.clickToEdit") : t("gradebook.clickToEnter")}
          aria-label={
            cell
              ? t("gradebook.cellAriaEdit", { item: item.title, student: row.student.fullName })
              : t("gradebook.cellAriaEnter", { item: item.title, student: row.student.fullName })
          }
          className={`group/cell inline-flex min-w-[112px] items-center whitespace-nowrap justify-end gap-1.5 rounded-lg border px-2.5 py-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-200 ${
            cell
              ? "border-slate-200 bg-white hover:border-brand hover:bg-blue-50"
              : "border-dashed border-slate-300 bg-slate-50/60 text-slate-400 hover:border-brand hover:bg-blue-50 hover:text-brand"
          }`}
        >
          {cell || pending || missing ? content : <span className="text-[12px] font-medium">{t("gradebook.enterScoreLabel")}</span>}
          <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover/cell:text-brand" />
        </button>
      </td>
    );
  };

  const liveSum =
    Math.round(
      ((Number(assignmentWeightInput) || 0) + (Number(quizWeightInput) || 0)) *
        100,
    ) / 100;

  const editingCell = editing ? editing.row.grades[editing.item.id] : null;

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-brand" />
            <h3 className="text-[18px] font-bold text-slate-900">{t("gradebook.heading")}</h3>
          </div>

          <div className="relative min-w-[230px] sm:min-w-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("gradebook.searchPlaceholder")}
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-[13px] text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {hasBothCategories && (
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
              aria-label={t("gradebook.filterCategoryAria")}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none focus:border-brand"
            >
              <option value="ALL">{t("gradebook.filterAllItems")}</option>
              <option value="ASSIGNMENT">{t("gradebook.filterAssignmentsOnly", { count: assignmentItems.length })}</option>
              <option value="QUIZ">{t("gradebook.filterQuizzesOnly", { count: quizItems.length })}</option>
            </select>
          )}

          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={pendingOnly}
              onChange={(e) => setPendingOnly(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            {t("gradebook.pendingOnlyFilter", { count: data.rows.filter((r) => (r.pendingItemIds?.length ?? 0) > 0).length })}
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openConfigModal}
            disabled={!canEdit}
            title={!canEdit ? t("gradebook.configArchivedTitle") : t("gradebook.configBtnTitle")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand bg-white px-3 text-[13px] font-semibold text-brand transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Settings className="h-4 w-4" />
            <span>{t("gradebook.configBtn")}</span>
          </button>

          <div className="inline-flex overflow-hidden rounded-lg border border-brand">
            <button
              type="button"
              onClick={() => void handleExport("csv")}
              disabled={exporting !== null}
              className="inline-flex h-9 items-center gap-1.5 bg-brand px-3.5 text-[13px] font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60"
            >
              {exporting === "csv" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>{t("gradebook.exportCsv")}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport("xlsx")}
              disabled={exporting !== null}
              className="inline-flex h-9 items-center gap-1.5 border-l border-white/30 bg-brand px-3.5 text-[13px] font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60"
            >
              {exporting === "xlsx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              <span>{t("gradebook.exportExcel")}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2 text-[12.5px] text-slate-600">
        <span className="flex items-center gap-1.5">
          {canEdit ? <Pencil className="h-3.5 w-3.5 shrink-0 text-brand" /> : <Info className="h-3.5 w-3.5 shrink-0 text-brand" />}
          <span>
            {canEdit && data.items.length > 0 && <>{t("gradebook.clickCellHint")}</>}
            {formulaText(data.config, t)}
          </span>
        </span>
        <span className="font-medium text-slate-500">
          {t("gradebook.enrollmentCount")} <strong className="text-slate-800">{data.summary.studentCount}</strong>
        </span>
      </div>

      {data.items.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">{t("gradebook.emptyTitle")}</p>
          <p className="mt-1 text-[13px] text-slate-500">{t("gradebook.emptySub")}</p>
        </div>
      ) : (
        <div className="mt-4 max-h-[75vh] overflow-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-[13px] [&_td]:border-b [&_td]:border-slate-200 [&_tfoot_td]:border-b-0 [&_tfoot_td]:border-t [&_th]:border-b [&_th]:border-slate-200">
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-slate-200 bg-slate-100 text-[12px] font-bold text-slate-700">
                <th className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-4 py-2.5 text-slate-600">
                  {t("gradebook.colStudentsCount", { count: filteredRows.length })}
                </th>
                {showAssignments && (
                  <th colSpan={assignmentItems.length + 1} className="border-r border-slate-200 bg-pink-50 px-3 py-2.5 text-pink-800">
                    <div className="flex items-center gap-1.5">
                      <ClipboardList className="h-3.5 w-3.5 text-pink-600" />
                      <span>{t("gradebook.groupAssignments")} · {groupWeight("ASSIGNMENT")}%</span>
                    </div>
                  </th>
                )}
                {showQuizzes && (
                  <th colSpan={quizItems.length + 1} className="border-r border-slate-200 bg-violet-50 px-3 py-2.5 text-violet-800">
                    <div className="flex items-center gap-1.5">
                      <CheckSquare className="h-3.5 w-3.5 text-violet-600" />
                      <span>{t("gradebook.groupQuizzes")} · {groupWeight("QUIZ")}%</span>
                    </div>
                  </th>
                )}
                <th className="z-10 sm:sticky sm:right-0 border-l border-slate-200 bg-[#f1f6fc] px-4 py-2.5 text-right text-brand shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                  {t("gradebook.colFinal")}
                </th>
              </tr>

              <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
                <th className="sticky left-0 z-10 min-w-[160px] sm:min-w-[240px] border-r border-slate-200 bg-slate-50 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setSortAsc((prev) => !prev)}
                    className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-brand"
                  >
                    <span>{t("gradebook.colNameEmail")}</span>
                    <ArrowUpDown className="h-3.5 w-3.5 text-brand" />
                  </button>
                </th>

                {showAssignments && (
                  <>
                    {assignmentItems.map((item) => (
                      <th key={item.id} className="min-w-[140px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-right">
                        {renderItemLink(item)}
                        <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                          {t("gradebook.maxScale", { max: Number(item.maxScore) })}
                        </span>
                      </th>
                    ))}
                    <th className="min-w-[130px] border-r border-slate-200 bg-[#fcf5f9] px-3 py-2.5 text-right font-bold text-pink-800">
                      <span className="block">{t("gradebook.avgAssignments")}</span>
                      <span className="mt-0.5 block text-[11px] font-normal text-pink-600/80">
                        {t("gradebook.scale10Weight", { weight: groupWeight("ASSIGNMENT") })}
                      </span>
                    </th>
                  </>
                )}

                {showQuizzes && (
                  <>
                    {quizItems.map((item) => (
                      <th key={item.id} className="min-w-[140px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-right">
                        {renderItemLink(item)}
                        <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                          {t("gradebook.maxScale", { max: Number(item.maxScore) })}
                        </span>
                      </th>
                    ))}
                    <th className="min-w-[130px] border-r border-slate-200 bg-[#f8f6fd] px-3 py-2.5 text-right font-bold text-violet-800">
                      <span className="block">{t("gradebook.avgQuizzes")}</span>
                      <span className="mt-0.5 block text-[11px] font-normal text-violet-600/80">
                        {t("gradebook.scale10Weight", { weight: groupWeight("QUIZ") })}
                      </span>
                    </th>
                  </>
                )}

                <th className="z-10 min-w-[130px] sm:sticky sm:right-0 sm:min-w-[155px] border-l border-slate-200 bg-[#f1f6fc] px-4 py-2.5 text-right font-bold text-brand shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                  <span className="block">{t("gradebook.finalScoreHeader")}</span>
                  <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                    {data.config.missingAsZero ? t("gradebook.officialScale10") : t("gradebook.scale10")}
                  </span>
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200/80">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={
                      2 +
                      (showAssignments ? assignmentItems.length + 1 : 0) +
                      (showQuizzes ? quizItems.length + 1 : 0)
                    }
                    className="px-4 py-10 text-center text-sm text-slate-400"
                  >
                    {searchQuery.trim() ? t("gradebook.noSearchMatch") : t("gradebook.noEnrolledStudents")}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row: GradebookStudentRowDto) => (
                  <tr key={row.student.id} className="transition hover:bg-slate-50/90">
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                          {row.student.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={row.student.avatarUrl} alt={row.student.fullName} className="h-full w-full object-cover" />
                          ) : (
                            row.student.fullName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-brand">{row.student.fullName}</span>
                          <span className="hidden truncate text-[11.5px] text-slate-500 sm:block">{row.student.email}</span>
                        </span>
                      </div>
                    </td>

                    {showAssignments && (
                      <>
                        {assignmentItems.map((item) => renderGradeCell(item, row))}
                        <td className="border-r border-slate-200 bg-pink-50/20 px-3 py-3 text-right font-bold tabular-nums">
                          {row.assignmentAvg ? (
                            <span className={scoreToneClass(row.assignmentAvg)}>{row.assignmentAvg}</span>
                          ) : (
                            <span className="font-normal text-slate-400">-</span>
                          )}
                        </td>
                      </>
                    )}

                    {showQuizzes && (
                      <>
                        {quizItems.map((item) => renderGradeCell(item, row))}
                        <td className="border-r border-slate-200 bg-violet-50/20 px-3 py-3 text-right font-bold tabular-nums">
                          {row.quizAvg ? (
                            <span className={scoreToneClass(row.quizAvg)}>{row.quizAvg}</span>
                          ) : (
                            <span className="font-normal text-slate-400">-</span>
                          )}
                        </td>
                      </>
                    )}

                    <td className="z-10 sm:sticky sm:right-0 border-l border-slate-200 bg-white px-4 py-3 text-right tabular-nums shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                      {row.finalScore ? (
                        <div className="inline-flex flex-col items-end">
                          <span className={`rounded-md px-2 py-0.5 text-[13px] font-bold ${finalBadgeClass(row.finalScore)}`}>
                            {row.finalScore}
                          </span>
                          {data.config.missingAsZero && row.provisional?.finalScore && row.provisional.finalScore !== row.finalScore && (
                            <span className="mt-0.5 text-[10.5px] font-medium text-slate-500" title={t("gradebook.provisionalTitle")}>
                              {t("gradebook.provisionalShort", { score: row.provisional.finalScore })}
                            </span>
                          )}
                          {row.weightNormalized && hasBothCategories && (
                            <span title={t("gradebook.normalizedTitle")} className="mt-0.5 text-[10.5px] font-medium text-amber-700">
                              {t("gradebook.normalizedBadge")}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>

            <tfoot className="sticky bottom-0 z-20">
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-800">
                <td className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 whitespace-nowrap px-4 py-3 text-right text-[13px]">
                  {t("gradebook.classAverageRow")}
                </td>

                {showAssignments && (
                  <>
                    {assignmentItems.map((item) => (
                      <td key={item.id} className="border-r border-slate-200 bg-slate-50 px-3 py-3 text-right tabular-nums">
                        {data.averages.items[item.id] ?? "-"}
                      </td>
                    ))}
                    <td className="border-r border-slate-200 bg-[#fbf3f8] px-3 py-3 text-right tabular-nums text-pink-800">
                      {data.averages.assignmentAvg ?? "-"}
                    </td>
                  </>
                )}

                {showQuizzes && (
                  <>
                    {quizItems.map((item) => (
                      <td key={item.id} className="border-r border-slate-200 bg-slate-50 px-3 py-3 text-right tabular-nums">
                        {data.averages.items[item.id] ?? "-"}
                      </td>
                    ))}
                    <td className="border-r border-slate-200 bg-[#f6f3fd] px-3 py-3 text-right tabular-nums text-violet-800">
                      {data.averages.quizAvg ?? "-"}
                    </td>
                  </>
                )}

                <td className="z-10 sm:sticky sm:right-0 border-l border-slate-200 bg-[#f1f6fc] px-4 py-3 text-right tabular-nums text-brand shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                  {data.averages.finalScore ?? "-"}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {data.rows.some((r) => quizItems.some((q) => r.grades[q.id]?.gradingMethod === "MANUAL")) && (
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-500">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />
          {t("gradebook.manualQuizLegend")}
        </p>
      )}

      {editing &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const max = Number(editing.item.maxScore);
            const parsed = Number(scoreInput.trim().replace(",", "."));
            const valid = scoreInput.trim() !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= max;
            const previewOn10 = valid && max > 0 ? (parsed / max) * 10 : null;
            const delta = valid && editingCell ? parsed - Number(editingCell.score) : null;
            const step = (d: number) => {
              const base = Number.isFinite(parsed) && scoreInput.trim() !== "" ? parsed : 0;
              const next = Math.min(max, Math.max(0, Math.round((base + d) * 100) / 100));
              setScoreInput(next.toFixed(2));
              setEditError("");
            };
            const isQuiz = editing.item.category === "QUIZ";
            const student = editing.row.student;
            return (
              <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
                <button
                  type="button"
                  aria-label={t("common.close")}
                  tabIndex={-1}
                  onClick={closeEdit}
                  className="absolute inset-0 animate-[confirmFade_150ms_ease-out] cursor-default bg-slate-900/50 backdrop-blur-[3px]"
                />
                <div
                  ref={editDialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="edit-grade-title"
                  className="relative flex max-h-[92vh] w-full max-w-xl animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/25"
                >
                  <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
                    <span
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                        isQuiz ? "bg-violet-50 text-violet-600" : "bg-pink-50 text-pink-600"
                      }`}
                    >
                      {isQuiz ? <CheckSquare className="h-5 w-5" /> : <ClipboardList className="h-5 w-5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 id="edit-grade-title" className="text-[16px] font-bold leading-snug text-slate-900">
                        {editingCell ? t("gradebook.editGradeTitle") : t("gradebook.enterGradeTitle")}
                      </h4>
                      <p className="mt-0.5 truncate text-[12.5px] text-slate-500" title={editing.item.title}>
                        {isQuiz ? t("gradebook.groupQuizzes") : t("gradebook.groupAssignments")} · {editing.item.title}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeEdit}
                      aria-label={t("common.close")}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <form onSubmit={handleSaveGrade} className="flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                          {student.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={student.avatarUrl} alt={student.fullName} className="h-full w-full object-cover" />
                          ) : (
                            student.fullName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-semibold text-slate-900">{student.fullName}</p>
                          <p className="truncate text-[12px] text-slate-500">{student.email}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11.5px] font-semibold text-slate-500">{t("gradebook.currentScoreLabel")}</p>
                          {editingCell ? (
                            <>
                              <p className="text-[16px] font-extrabold tabular-nums text-slate-800">
                                {editingCell.score}
                                <span className="text-[12px] font-semibold text-slate-600"> / {Number(editing.item.maxScore)}</span>
                              </p>
                              <p className="text-[11px] text-slate-600">
                                {editingCell.gradingMethod === "AUTO" ? t("gradebook.methodAuto") : t("gradebook.methodManual")} ·{" "}
                                {formatDateTime(editingCell.gradedAt)}
                              </p>
                            </>
                          ) : (
                            <p className="text-[13px] font-semibold text-slate-400">{t("gradebook.noScoreYet")}</p>
                          )}
                        </div>
                      </div>

                      <div>
                        <label htmlFor="grade-score-input" className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                          {t("gradebook.newScoreLabel")} <span className="text-rose-500">*</span>
                        </label>
                        <div className="flex items-stretch gap-2">
                          <button
                            type="button"
                            onClick={() => step(-0.25)}
                            aria-label={t("gradebook.decreaseQuarterAria")}
                            className="grid w-11 shrink-0 place-items-center rounded-xl border border-slate-200 text-[18px] font-bold text-slate-600 transition hover:bg-slate-50"
                          >
                            −
                          </button>
                          <div
                            className={`flex flex-1 items-center rounded-xl border bg-white px-3.5 transition focus-within:ring-2 ${
                              editError ? "border-rose-300 focus-within:ring-rose-100" : "border-slate-300 focus-within:border-brand focus-within:ring-blue-100"
                            }`}
                          >
                            <input
                              id="grade-score-input"
                              type="number"
                              inputMode="decimal"
                              step="0.25"
                              min="0"
                              max={editing.item.maxScore}
                              value={scoreInput}
                              autoFocus
                              onChange={(e) => {
                                setScoreInput(e.target.value);
                                setEditError("");
                              }}
                              className="h-12 w-full min-w-0 bg-transparent text-[22px] font-extrabold tabular-nums text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <span className="shrink-0 text-[15px] font-semibold text-slate-400">/ {Number(editing.item.maxScore)}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => step(0.25)}
                            aria-label={t("gradebook.increaseQuarterAria")}
                            className="grid w-11 shrink-0 place-items-center rounded-xl border border-slate-200 text-[18px] font-bold text-slate-600 transition hover:bg-slate-50"
                          >
                            +
                          </button>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                          <span className="text-slate-500">
                            {t("gradebook.convertedOn10")}{" "}
                            <strong className={`tabular-nums ${previewOn10 !== null ? scoreToneClass(previewOn10.toFixed(2)) : "text-slate-400"}`}>
                              {previewOn10 !== null ? previewOn10.toFixed(2) : "–"}
                            </strong>
                            {delta !== null && delta !== 0 && (
                              <span
                                className={`ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                                  delta > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                }`}
                              >
                                {t("gradebook.deltaVsCurrent", { delta: `${delta > 0 ? "+" : ""}${delta.toFixed(2)}` })}
                              </span>
                            )}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setScoreInput("0.00");
                                setEditError("");
                              }}
                              className="rounded-md border border-slate-200 px-2 py-0.5 font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                              0
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setScoreInput(max.toFixed(2));
                                setEditError("");
                              }}
                              className="rounded-md border border-slate-200 px-2 py-0.5 font-semibold text-slate-600 transition hover:bg-slate-50"
                            >
                              {t("gradebook.maxBtn")}
                            </button>
                          </span>
                        </div>
                      </div>

                      {isQuiz && (
                        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800">
                          <Info className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>{t("gradebook.quizOverrideWarning")}</span>
                        </p>
                      )}

                      <div>
                        <label className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-slate-700">
                          {t("gradebook.feedbackField")}
                          <span className="text-[11.5px] font-normal text-slate-600">{t("gradebook.visibleToStudent")}</span>
                        </label>
                        <textarea
                          value={feedbackInput}
                          onChange={(e) => {
                            setFeedbackInput(e.target.value);
                            setFeedbackDirty(true);
                          }}
                          rows={3}
                          disabled={historyLoading || historyFailed}
                          placeholder={historyFailed ? t("gradebook.feedbackLoadFailedPlaceholder") : t("gradebook.feedbackPlaceholder")}
                          className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                        />
                      </div>

                      {editingCell && (
                        <div>
                          <label className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-slate-700">
                            {t("gradebook.editReasonField")}
                            <span className="text-[11.5px] font-normal text-slate-600">{t("gradebook.savedToHistory")}</span>
                          </label>
                          <input
                            type="text"
                            value={reasonInput}
                            maxLength={255}
                            onChange={(e) => setReasonInput(e.target.value)}
                            placeholder={t("gradebook.editReasonPlaceholder")}
                            className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-[13.5px] text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100"
                          />
                        </div>
                      )}

                      {(editingCell || historyLoading || (history?.length ?? 0) > 0) && (
                        <div>
                          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                            <History className="h-4 w-4 text-brand" />
                            {t("gradebook.historyHeading")}
                            {history && <span className="font-normal text-slate-400">({history.length})</span>}
                          </p>
                          {historyLoading ? (
                            <p className="flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-3 text-[12.5px] text-slate-600">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t("common.loading")}
                            </p>
                          ) : !history || history.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-slate-200 px-3.5 py-3 text-center text-[12.5px] text-slate-600">
                              {t("gradebook.noChangesYet")}
                            </p>
                          ) : (
                            <div className="max-h-52 overflow-y-auto pl-2 pr-1">
                              <ol className="relative ml-1 space-y-2 border-l-2 border-slate-100 py-0.5 pl-4">
                                {history.map((h, idx) => {
                                  const removed = h.newScore === null;
                                  const first = h.oldScore === null;
                                  const d = first || removed ? null : Number(h.newScore) - Number(h.oldScore);
                                  return (
                                    <li key={h.id} className="relative">
                                      <span
                                        className={`absolute -left-[23px] top-3 h-2.5 w-2.5 rounded-full border-2 border-white ring-2 ${
                                          idx === 0 ? "bg-brand ring-blue-100" : "bg-slate-300 ring-slate-100"
                                        }`}
                                      />
                                      <div className="rounded-xl border border-slate-200 px-3 py-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <span className="flex items-center gap-1.5 text-[13px] font-bold tabular-nums text-slate-800">
                                            {removed ? (
                                              <>
                                                <span className="text-slate-400 line-through decoration-slate-300">{h.oldScore}</span>
                                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-600">
                                                  {t("gradebook.scoreRemovedBadge")}
                                                </span>
                                              </>
                                            ) : first ? (
                                              <>{t("gradebook.firstGradedPrefix", { score: h.newScore ?? "" })}</>
                                            ) : (
                                              <>
                                                <span className="text-slate-400 line-through decoration-slate-300">{h.oldScore}</span>
                                                <span className="text-slate-300">→</span>
                                                {h.newScore}
                                              </>
                                            )}
                                            {d !== null && d !== 0 && (
                                              <span
                                                className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-bold ${
                                                  d > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                                }`}
                                              >
                                                {d > 0 ? "+" : ""}
                                                {d.toFixed(2)}
                                              </span>
                                            )}
                                          </span>
                                          <span className="text-[11.5px] tabular-nums text-slate-600">{formatDateTime(h.changedAt)}</span>
                                        </div>
                                        <p className="mt-0.5 text-[12px] text-slate-500">
                                          <span className="font-semibold text-slate-600">{h.actorName}</span>
                                          {h.reason ? ` · ${h.reason}` : ""}
                                        </p>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ol>
                            </div>
                          )}
                        </div>
                      )}

                      {editError && (
                        <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-[12.5px] font-medium text-rose-600">{editError}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3">
                      {editingCell && !(editing.item.category === "QUIZ" && editingCell.gradingMethod === "AUTO") && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteGrade()}
                          disabled={savingGrade}
                          className={`mr-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold transition disabled:opacity-60 ${
                            editing.item.category === "QUIZ" ? "text-amber-700 hover:bg-amber-50" : "text-rose-600 hover:bg-rose-50"
                          }`}
                        >
                          {editing.item.category === "QUIZ" ? (
                            <>
                              <RotateCcw className="h-4 w-4" /> {t("gradebook.restoreAutoBtnFull")}
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-4 w-4" /> {t("gradebook.deleteGradeBtn")}
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={closeEdit}
                        className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        {t("common.cancel")}
                      </button>
                      <button
                        type="submit"
                        disabled={savingGrade || historyLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-5 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {savingGrade ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        {t("gradebook.saveGradeBtn")}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            );
          })(),
          document.body,
        )}

      {configModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
            onClick={() => {
              if (!savingConfig) setConfigModalOpen(false);
            }}
          >
            <div
              className="w-full max-w-md animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
              ref={configDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={t("gradebook.configModalTitle")}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h4 className="text-[16px] font-bold text-slate-900">{t("gradebook.configModalTitle")}</h4>
                <button
                  type="button"
                  onClick={() => setConfigModalOpen(false)}
                  aria-label={t("common.close")}
                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveConfig} className="mt-4 space-y-4">
                <p className="text-[12.5px] text-slate-500">{t("gradebook.configDesc")}</p>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">{t("gradebook.quickPresets")}</span>
                  {[
                    [50, 50],
                    [40, 60],
                    [30, 70],
                  ].map(([a, q]) => (
                    <button
                      key={`${a}-${q}`}
                      type="button"
                      onClick={() => {
                        setAssignmentWeightInput(String(a));
                        setQuizWeightInput(String(q));
                        setConfigError("");
                      }}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-brand hover:bg-blue-50 hover:text-brand"
                    >
                      {a}% / {q}%
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[13px] font-semibold text-slate-700">{t("gradebook.assignmentWeightField")}</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={assignmentWeightInput}
                      onChange={(e) => {
                        setAssignmentWeightInput(e.target.value);
                        setConfigError("");
                      }}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 outline-none focus:border-brand focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-semibold text-slate-700">{t("gradebook.quizWeightField")}</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={quizWeightInput}
                      onChange={(e) => {
                        setQuizWeightInput(e.target.value);
                        setConfigError("");
                      }}
                      className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 outline-none focus:border-brand focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-600">{t("gradebook.totalWeightLabel")}</span>
                    <span className={liveSum === 100 ? "text-emerald-600" : "text-rose-600"}>{Number(liveSum.toFixed(2))}%</span>
                  </div>
                  <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="bg-pink-500 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, Number(assignmentWeightInput) || 0))}%` }}
                    />
                    <div
                      className="bg-violet-500 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, Number(quizWeightInput) || 0))}%` }}
                    />
                  </div>
                  {liveSum === 100 && (
                    <p className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> {t("gradebook.validHundred")}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-[13px] font-semibold text-slate-700" htmlFor="gb-aggregation">
                    {t("gradebook.aggregationField")}
                  </label>
                  <select
                    id="gb-aggregation"
                    value={aggregationInput}
                    onChange={(e) => setAggregationInput(e.target.value as typeof aggregationInput)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-brand"
                  >
                    <option value="MEAN_OF_PERCENT">{t("gradebook.aggMeanPercent")}</option>
                    <option value="TOTAL_POINTS">{t("gradebook.aggTotalPoints")}</option>
                  </select>
                </div>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[13px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={missingAsZeroInput}
                    onChange={(e) => setMissingAsZeroInput(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-brand"
                  />
                  <span>
                    <b>{t("gradebook.missingZeroCheckboxTitle")}</b>
                    <span className="mt-0.5 block text-[12px] text-slate-500">{t("gradebook.missingZeroCheckboxDesc")}</span>
                  </span>
                </label>

                {configError && (
                  <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">{configError}</p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfigModalOpen(false)}
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                  >
                    {savingConfig && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{t("gradebook.saveConfigBtn")}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
