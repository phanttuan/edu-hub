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

/** Nhận xét lưu dạng HTML → văn bản thuần để sửa trong textarea (giữ xuống dòng theo đoạn) */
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

/** Ô đang được sửa: đầu điểm × học viên */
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

/** CS-07: mô tả công thức đang dùng — hiện ngay trên sổ điểm */
function formulaText(config: GradebookMatrixResponse["config"]): string {
  const group =
    config.aggregation === "TOTAL_POINTS"
      ? "Điểm nhóm = tổng điểm đạt ÷ tổng điểm tối đa × 10"
      : "Điểm nhóm = trung bình điểm thang 10 của từng bài";
  const missing = config.missingAsZero
    ? "bài quá hạn / đã đóng chưa có điểm tính 0 (điểm chính thức)"
    : "chỉ tính đầu điểm đã chấm";
  return `${group}; ${missing}.`;
}

export default function CourseGradebookTab({
  courseId,
  coursePath,
  isArchived,
  onToast,
}: CourseGradebookTabProps) {
  const confirm = useConfirm();
  const [data, setData] = useState<GradebookMatrixResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  // CS-10: chỉ hiện học viên có bài nộp chờ chấm
  const [pendingOnly, setPendingOnly] = useState(false);
  // CS-01: cột đang chạy "cho 0 học viên chưa nộp"
  const [fillingItemId, setFillingItemId] = useState<string | null>(null);

  // Thanh công cụ kiểu Moodle 5.3 Grader Report
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [sortAsc, setSortAsc] = useState(true);
  const [exporting, setExporting] = useState<GradebookExportFormat | null>(null);

  // Modal cấu hình trọng số GradeConfig
  const [configModalOpen, setConfigModalOpen] = useState(false);
  const [assignmentWeightInput, setAssignmentWeightInput] = useState("50");
  const [quizWeightInput, setQuizWeightInput] = useState("50");
  const [missingAsZeroInput, setMissingAsZeroInput] = useState(false);
  const [aggregationInput, setAggregationInput] = useState<GradebookMatrixResponse["config"]["aggregation"]>("MEAN_OF_PERCENT");
  const [configError, setConfigError] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);

  // Modal sửa điểm thủ công
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [scoreInput, setScoreInput] = useState("");
  const [feedbackInput, setFeedbackInput] = useState("");
  // Chỉ gửi nhận xét khi giáo viên thật sự sửa → không xóa / làm phẳng nhận xét HTML có sẵn khi chỉ đổi điểm
  const [feedbackDirty, setFeedbackDirty] = useState(false);
  // Ô đang mở — bỏ qua phản hồi lịch sử của ô cũ về muộn (tránh lấy nhận xét học viên này gán cho học viên khác)
  const openCellRef = useRef<string | null>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [editError, setEditError] = useState("");
  const [savingGrade, setSavingGrade] = useState(false);
  const [history, setHistory] = useState<GradeHistoryEntryDto[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  // Không tải được nhận xét hiện tại → khóa ô nhận xét (tránh ghi đè một nhận xét giáo viên chưa nhìn thấy)
  const [historyFailed, setHistoryFailed] = useState(false);

  const loadGradebook = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetchCourseGradebook(courseId);
      setData(res);
    } catch (err) {
      setForbidden(isForbiddenError(err));
      setError(
        err instanceof Error ? err.message : "Không tải được sổ điểm khóa học",
      );
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    // Gọi qua microtask để không setState đồng bộ trong thân effect (quy tắc react-hooks)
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
      setConfigError("Trọng số phải là số không âm hợp lệ.");
      return;
    }
    const sum = Math.round((wA + wQ) * 100) / 100;
    if (sum !== 100) {
      setConfigError(
        `Tổng trọng số hiện tại là ${sum.toFixed(2)}% — bắt buộc phải bằng đúng 100%.`,
      );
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
      onToast("Đã cập nhật cách tính điểm và tính lại điểm tổng kết");
      await loadGradebook();
    } catch (err) {
      setConfigError(
        err instanceof Error
          ? err.message
          : "Không thể lưu cấu hình trọng số điểm",
      );
    } finally {
      setSavingConfig(false);
    }
  };

  // ===================== Sửa điểm thủ công =====================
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
        if (openCellRef.current !== key) return; // đã chuyển sang ô khác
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

  // Popup sửa điểm: Esc để đóng, khóa cuộn trang phía sau (đồng bộ các popup khác)
  const isEditing = editing !== null;
  // Bàn phím: focus vào popup khi mở, Tab chạy vòng trong popup, đóng thì trả focus về ô / nút đã mở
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

  // Popup cấu hình trọng số: cũng đóng bằng Esc như các popup khác
  useEffect(() => {
    if (!configModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingConfig) setConfigModalOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [configModalOpen, savingConfig]);

  // Xóa điểm: lịch sử được giữ; đề kiểm tra → hệ thống tính lại điểm tự động từ các lượt làm
  const handleDeleteGrade = async () => {
    if (!editing) return;
    const isQuiz = editing.item.category === "QUIZ";
    // Đề kiểm tra: chỉ điểm sửa tay mới có nút này → bỏ phần sửa tay, quay về điểm tự động từ các lượt làm
    const ok = await confirm(
      isQuiz
        ? {
            tone: "warning",
            title: "Khôi phục điểm tự động?",
            message: (
              <>
                Điểm sửa tay của <b>{editing.row.student.fullName}</b> sẽ được thay bằng điểm tự động tính từ các lượt làm bài. Lịch sử điểm vẫn được lưu.
              </>
            ),
            confirmText: "Khôi phục",
          }
        : {
            tone: "danger",
            title: "Xóa điểm này?",
            message: (
              <>
                Điểm của <b>{editing.row.student.fullName}</b> sẽ bị xóa, lịch sử điểm vẫn được lưu. Bài nộp (nếu có) trở về trạng thái chưa chấm.
              </>
            ),
            confirmText: "Xóa điểm",
          },
    );
    if (!ok) return;
    setSavingGrade(true);
    setEditError("");
    try {
      await deleteCourseGrade(courseId, editing.item.id, editing.row.student.id, reasonInput);
      onToast(isQuiz ? `Đã bỏ điểm sửa tay của ${editing.row.student.fullName}` : `Đã xóa điểm của ${editing.row.student.fullName}`);
      setEditing(null);
      await loadGradebook();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Không thể xóa điểm");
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
      setEditError("Vui lòng nhập điểm hợp lệ.");
      return;
    }
    if (parsed < 0 || parsed > max) {
      setEditError(`Điểm phải nằm trong khoảng 0 – ${Number(editing.item.maxScore)}.`);
      return;
    }
    setSavingGrade(true);
    setEditError("");
    try {
      const saved = await updateCourseGrade(courseId, editing.item.id, editing.row.student.id, {
        score: Math.round(parsed * 100) / 100,
        // Không sửa nhận xét → không gửi (máy chủ giữ nguyên nhận xét cũ, kể cả định dạng HTML)
        ...(feedbackDirty ? { feedback: feedbackInput.trim() === "" ? null : feedbackInput } : {}),
        ...(reasonInput.trim() ? { reason: reasonInput.trim() } : {}),
      });
      onToast(
        `Đã lưu điểm ${saved.score}/${saved.maxScore} cho ${editing.row.student.fullName}` +
          (saved.overridden ? " (ghi đè điểm tự động)" : ""),
      );
      setEditing(null);
      await loadGradebook();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Không thể lưu điểm");
    } finally {
      setSavingGrade(false);
    }
  };

  // ===================== CS-01: cho 0 học viên chưa nộp =====================
  const handleFillMissing = async (item: GradebookItemDto) => {
    const missingCount = (data?.rows ?? []).filter((r) => r.missingItemIds?.includes(item.id) && !r.pendingItemIds?.includes(item.id)).length;
    const ok = await confirm({
      tone: "warning",
      title: "Cho 0 điểm học viên chưa nộp?",
      message: (
        <>
          Khoảng <b>{missingCount}</b> học viên chưa có điểm ở <b>{item.title}</b> (đã quá hạn, chưa nộp / chưa làm) sẽ được ghi 0 điểm,
          kèm lịch sử. Học viên đang chờ chấm hoặc còn hạn riêng được bỏ qua.
        </>
      ),
      confirmText: "Cho 0 điểm",
    });
    if (!ok) return;
    setFillingItemId(item.id);
    try {
      const res = await fillMissingWithZero(courseId, item.id);
      onToast(res.created > 0 ? `Đã cho 0 điểm ${res.created} học viên chưa nộp` : "Không có học viên nào cần cho 0 điểm");
      await loadGradebook();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể cho 0 điểm");
    } finally {
      setFillingItemId(null);
    }
  };

  // ===================== Xuất sổ điểm =====================
  const handleExport = async (format: GradebookExportFormat) => {
    if (exporting) return;
    setExporting(format);
    try {
      const fileName = await downloadCourseGradebook(courseId, format);
      onToast(`Đã tải ${fileName}`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Không thể xuất sổ điểm");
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

  // Nhóm không có đầu điểm nào trong khóa → ẩn hẳn cột (không để cột TB trống toàn "–")
  const showAssignments =
    assignmentItems.length > 0 && (categoryFilter === "ALL" || categoryFilter === "ASSIGNMENT");
  const showQuizzes = quizItems.length > 0 && (categoryFilter === "ALL" || categoryFilter === "QUIZ");
  // Khóa chỉ có một loại đầu điểm thì nhóm đó luôn chiếm 100% → không cần nhắc "Chuẩn hóa" ở từng dòng
  const hasBothCategories = assignmentItems.length > 0 && quizItems.length > 0;
  /** Trọng số hiển thị của nhóm: khóa chỉ có một loại đầu điểm thì nhóm đó chiếm 100% — trừ khi cấu hình 0% (khớp cách tính ở máy chủ và phía học viên) */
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
      const cmp = a.student.fullName.localeCompare(b.student.fullName, "vi");
      return sortAsc ? cmp : -cmp;
    });
    return matched;
  }, [data, searchQuery, sortAsc, pendingOnly]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-brand" />
        <p className="text-sm font-medium text-slate-600">
          Đang tải dữ liệu sổ điểm khóa học...
        </p>
      </div>
    );
  }

  if (error && forbidden) {
    return <AccessDenied variant="inline" message={error} onRetry={() => void loadGradebook()} />;
  }
  if (error || !data) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-xs">
        <p className="font-semibold text-rose-600">
          {error || "Không thể hiển thị sổ điểm"}
        </p>
        <button
          type="button"
          onClick={() => void loadGradebook()}
          className="mt-3 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
        >
          Thử lại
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
        <Link
          href={href}
          className="line-clamp-1 font-semibold text-brand hover:underline"
          title={item.title}
        >
          {item.title}
        </Link>
        {item.gradesHidden && (
          <span
            className="mt-0.5 inline-block rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700"
            title="Bài tập công bố điểm thủ công — học viên chưa thấy điểm cột này"
          >
            Chưa công bố
          </span>
        )}
        {canEdit && data?.rows.some((r) => r.missingItemIds?.includes(item.id) && !r.grades[item.id]) && (
          <button
            type="button"
            onClick={() => void handleFillMissing(item)}
            disabled={fillingItemId !== null}
            className="mt-0.5 block w-full text-right text-[11px] font-semibold text-rose-600 hover:underline disabled:opacity-60"
            title="Ghi 0 điểm cho mọi học viên chưa nộp / chưa làm của cột này"
          >
            {fillingItemId === item.id ? "Đang ghi…" : "Cho 0 bài thiếu"}
          </button>
        )}
      </>
    );
  };

  /** Ô điểm: bấm để sửa (giáo viên chủ khóa học, khóa học chưa lưu trữ) */
  const renderGradeCell = (item: GradebookItemDto, row: GradebookStudentRowDto) => {
    const cell = row.grades[item.id];
    const overridden = item.category === "QUIZ" && cell?.gradingMethod === "MANUAL";
    const pending = !cell && row.pendingItemIds?.includes(item.id);
    const missing = !cell && !pending && row.missingItemIds?.includes(item.id);
    const content = cell ? (
      <span className="inline-flex items-center gap-1">
        {overridden && (
          <span
            title="Điểm ghi đè thủ công — lượt làm mới không thay đổi điểm này"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
          />
        )}
        <span className={`font-semibold ${scoreToneClass(cell.scoreOn10)}`}>{cell.score}</span>
        <span className="text-[11px] text-slate-600">/ {Number(item.maxScore)}</span>
      </span>
    ) : pending ? (
      <span className="text-[12px] font-semibold text-amber-700" title="Đã nộp bài, chờ chấm">Chờ chấm</span>
    ) : missing ? (
      <span
        className="text-[12px] font-semibold text-rose-600"
        title={data.config.missingAsZero ? "Quá hạn chưa có điểm — tính 0 trong điểm chính thức" : "Quá hạn chưa có điểm"}
      >
        Thiếu{data.config.missingAsZero ? " (0)" : ""}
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
    // Ô sửa được trông như một ô nhập liệu (viền + bút chì luôn hiện) để giáo viên nhận ra ngay có thể bấm vào
    return (
      <td key={item.id} className="border-r border-slate-100 px-2 py-2 text-right tabular-nums">
        <button
          type="button"
          onClick={() => openEditCell(item, row)}
          title={cell ? "Bấm để sửa điểm" : "Bấm để nhập điểm"}
          aria-label={`${cell ? "Sửa" : "Nhập"} điểm ${item.title} của ${row.student.fullName}`}
          className={`group/cell inline-flex min-w-[112px] items-center whitespace-nowrap justify-end gap-1.5 rounded-lg border px-2.5 py-1.5 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-200 ${
            cell
              ? "border-slate-200 bg-white hover:border-brand hover:bg-blue-50"
              : "border-dashed border-slate-300 bg-slate-50/60 text-slate-400 hover:border-brand hover:bg-blue-50 hover:text-brand"
          }`}
        >
          {cell || pending || missing ? content : <span className="text-[12px] font-medium">Nhập điểm</span>}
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
      {/* Thanh công cụ cảm hứng từ Moodle 5.3 Grader Report */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-brand" />
            <h3 className="text-[18px] font-bold text-slate-900">
              Báo cáo sổ điểm
            </h3>
          </div>

          <div className="relative min-w-[230px] sm:min-w-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm học viên theo tên hoặc email..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-[13px] text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100"
            />
          </div>

          {/* Chỉ cần lọc nhóm khi khóa có cả bài tập lẫn đề kiểm tra */}
          {hasBothCategories && (
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as CategoryFilter)
              }
              aria-label="Lọc nhóm đầu điểm"
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none focus:border-brand"
            >
              <option value="ALL">Tất cả đầu điểm</option>
              <option value="ASSIGNMENT">
                Chỉ Bài tập ({assignmentItems.length})
              </option>
              <option value="QUIZ">Chỉ Đề kiểm tra ({quizItems.length})</option>
            </select>
          )}

          {/* CS-10: bộ lọc "chờ chấm" */}
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700">
            <input
              type="checkbox"
              checked={pendingOnly}
              onChange={(e) => setPendingOnly(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
            Có bài chờ chấm ({data.rows.filter((r) => (r.pendingItemIds?.length ?? 0) > 0).length})
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openConfigModal}
            disabled={!canEdit}
            title={
              !canEdit
                ? "Khóa học đã lưu trữ, không thể đổi trọng số"
                : "Cấu hình trọng số điểm"
            }
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand bg-white px-3 text-[13px] font-semibold text-brand transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Settings className="h-4 w-4" />
            <span>Cách tính điểm</span>
          </button>

          <div className="inline-flex overflow-hidden rounded-lg border border-brand">
            <button
              type="button"
              onClick={() => void handleExport("csv")}
              disabled={exporting !== null}
              className="inline-flex h-9 items-center gap-1.5 bg-brand px-3.5 text-[13px] font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60"
            >
              {exporting === "csv" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              <span>Xuất CSV</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport("xlsx")}
              disabled={exporting !== null}
              className="inline-flex h-9 items-center gap-1.5 border-l border-white/30 bg-brand px-3.5 text-[13px] font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60"
            >
              {exporting === "xlsx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              <span>Xuất Excel</span>
            </button>
          </div>
        </div>
      </div>

      {/* Một dòng chú thích ngắn: cách sửa điểm + cách tính (chi tiết đầy đủ ở "Cấu hình trọng số") */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2 text-[12.5px] text-slate-600">
        <span className="flex items-center gap-1.5">
          {canEdit ? <Pencil className="h-3.5 w-3.5 shrink-0 text-brand" /> : <Info className="h-3.5 w-3.5 shrink-0 text-brand" />}
          <span>
            {canEdit && data.items.length > 0 && <>Bấm vào ô điểm để nhập hoặc sửa. </>}
            {formulaText(data.config)}
          </span>
        </span>
        <span className="font-medium text-slate-500">
          Sĩ số: <strong className="text-slate-800">{data.summary.studentCount}</strong>
        </span>
      </div>

      {/* Bảng Ma trận Sổ điểm kiểu Moodle 5.3 Grader Report */}
      {data.items.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">Khóa học chưa có đầu điểm nào</p>
          <p className="mt-1 text-[13px] text-slate-500">Cột điểm sẽ tự xuất hiện khi bạn công bố bài tập hoặc đề kiểm tra.</p>
        </div>
      ) : (
      // Lớp đông: bảng cuộn trong khung, tiêu đề cột + dòng trung bình luôn hiện (kiểu Moodle Grader report)
      <div className="mt-4 max-h-[75vh] overflow-auto rounded-xl border border-slate-200">
        {/* border-separate (không dùng border-collapse): Chrome vẽ lỗi ô cố định của bảng border-collapse khi cuộn — chữ phía dưới lộ qua tiêu đề.
            Đường kẻ ngang vì thế đặt trên từng ô thay cho hàng. */}
        <table className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-[13px] [&_td]:border-b [&_td]:border-slate-200 [&_tfoot_td]:border-b-0 [&_tfoot_td]:border-t [&_th]:border-b [&_th]:border-slate-200">
          <thead className="sticky top-0 z-20">
            {/* Tầng 1: Nhóm danh mục (Category Header như Moodle) */}
            <tr className="border-b border-slate-200 bg-slate-100 text-[12px] font-bold text-slate-700">
              <th
                className="sticky left-0 z-10 border-r border-slate-200 bg-slate-100 px-4 py-2.5 text-slate-600"
              >
                Học viên ({filteredRows.length})
              </th>
              {showAssignments && (
                <th
                  colSpan={assignmentItems.length + 1}
                  className="border-r border-slate-200 bg-pink-50 px-3 py-2.5 text-pink-800"
                >
                  <div className="flex items-center gap-1.5">
                    <ClipboardList className="h-3.5 w-3.5 text-pink-600" />
                    <span>
                      Bài tập · {groupWeight("ASSIGNMENT")}%
                    </span>
                  </div>
                </th>
              )}
              {showQuizzes && (
                <th
                  colSpan={quizItems.length + 1}
                  className="border-r border-slate-200 bg-violet-50 px-3 py-2.5 text-violet-800"
                >
                  <div className="flex items-center gap-1.5">
                    <CheckSquare className="h-3.5 w-3.5 text-violet-600" />
                    <span>
                      Đề kiểm tra · {groupWeight("QUIZ")}%
                    </span>
                  </div>
                </th>
              )}
              <th className="z-10 sm:sticky sm:right-0 border-l border-slate-200 bg-[#f1f6fc] px-4 py-2.5 text-right text-brand shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                Tổng kết
              </th>
            </tr>

            {/* Tầng 2: Từng cột đầu điểm & cột tổng hợp */}
            <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
              <th className="sticky left-0 z-10 min-w-[160px] sm:min-w-[240px] border-r border-slate-200 bg-slate-50 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setSortAsc((prev) => !prev)}
                  className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-brand"
                >
                  <span>Họ và tên / Email</span>
                  <ArrowUpDown className="h-3.5 w-3.5 text-brand" />
                </button>
              </th>

              {showAssignments && (
                <>
                  {assignmentItems.map((item) => (
                    <th
                      key={item.id}
                      className="min-w-[140px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-right"
                    >
                      {renderItemLink(item)}
                      <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                        Thang {Number(item.maxScore)}
                      </span>
                    </th>
                  ))}
                  <th className="min-w-[130px] border-r border-slate-200 bg-[#fcf5f9] px-3 py-2.5 text-right font-bold text-pink-800">
                    <span className="block">∑ TB Bài tập</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-pink-600/80">
                      Thang 10 ({groupWeight("ASSIGNMENT")}%)
                    </span>
                  </th>
                </>
              )}

              {showQuizzes && (
                <>
                  {quizItems.map((item) => (
                    <th
                      key={item.id}
                      className="min-w-[140px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-right"
                    >
                      {renderItemLink(item)}
                      <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                        Thang {Number(item.maxScore)}
                      </span>
                    </th>
                  ))}
                  <th className="min-w-[130px] border-r border-slate-200 bg-[#f8f6fd] px-3 py-2.5 text-right font-bold text-violet-800">
                    <span className="block">∑ TB Đề kiểm tra</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-violet-600/80">
                      Thang 10 ({groupWeight("QUIZ")}%)
                    </span>
                  </th>
                </>
              )}

              <th className="z-10 min-w-[130px] sm:sticky sm:right-0 sm:min-w-[155px] border-l border-slate-200 bg-[#f1f6fc] px-4 py-2.5 text-right font-bold text-brand shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                <span className="block">∑ Điểm tổng kết</span>
                <span className="mt-0.5 block text-[11px] font-normal text-slate-500">
                  {data.config.missingAsZero ? "Chính thức · thang 10" : "Thang 10"}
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
                  {searchQuery.trim()
                    ? "Không tìm thấy học viên nào khớp với từ khóa."
                    : "Chưa có học viên nào đang tham gia khóa học."}
                </td>
              </tr>
            ) : (
              filteredRows.map((row: GradebookStudentRowDto) => (
                <tr
                  key={row.student.id}
                  className="transition hover:bg-slate-50/90"
                >
                  {/* Họ và tên (sticky trái giống Moodle) */}
                  <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                        {row.student.avatarUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={row.student.avatarUrl}
                            alt={row.student.fullName}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          row.student.fullName.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      {/* Email đặt dưới tên (kiểu Moodle) để nhường chỗ cho các cột điểm */}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-brand">
                          {row.student.fullName}
                        </span>
                        <span className="hidden truncate text-[11.5px] text-slate-500 sm:block">
                          {row.student.email}
                        </span>
                      </span>
                    </div>
                  </td>

                  {/* Các cột Assignment */}
                  {showAssignments && (
                    <>
                      {assignmentItems.map((item) => renderGradeCell(item, row))}
                      <td className="border-r border-slate-200 bg-pink-50/20 px-3 py-3 text-right font-bold tabular-nums">
                        {row.assignmentAvg ? (
                          <span className={scoreToneClass(row.assignmentAvg)}>
                            {row.assignmentAvg}
                          </span>
                        ) : (
                          <span className="font-normal text-slate-400">-</span>
                        )}
                      </td>
                    </>
                  )}

                  {/* Các cột Quiz */}
                  {showQuizzes && (
                    <>
                      {quizItems.map((item) => renderGradeCell(item, row))}
                      <td className="border-r border-slate-200 bg-violet-50/20 px-3 py-3 text-right font-bold tabular-nums">
                        {row.quizAvg ? (
                          <span className={scoreToneClass(row.quizAvg)}>
                            {row.quizAvg}
                          </span>
                        ) : (
                          <span className="font-normal text-slate-400">-</span>
                        )}
                      </td>
                    </>
                  )}

                  {/* Điểm tổng kết khóa học (sticky phải) */}
                  <td className="z-10 sm:sticky sm:right-0 border-l border-slate-200 bg-white px-4 py-3 text-right tabular-nums shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]">
                    {row.finalScore ? (
                      <div className="inline-flex flex-col items-end">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[13px] font-bold ${finalBadgeClass(row.finalScore)}`}
                        >
                          {row.finalScore}
                        </span>
                        {data.config.missingAsZero && row.provisional?.finalScore && row.provisional.finalScore !== row.finalScore && (
                          <span className="mt-0.5 text-[10.5px] font-medium text-slate-500" title="Điểm tạm tính: chỉ các bài đã chấm">
                            Tạm tính {row.provisional.finalScore}
                          </span>
                        )}
                        {row.weightNormalized && hasBothCategories && (
                          <span
                            title="Một nhóm đầu điểm chưa có điểm nên nhóm còn lại được chuẩn hóa trọng số về 100%"
                            className="mt-0.5 text-[10.5px] font-medium text-amber-700"
                          >
                            Chuẩn hóa 100%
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

          {/* Hàng trung bình lớp */}
          <tfoot className="sticky bottom-0 z-20">
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-800">
              <td
                className="sticky left-0 z-10 border-r border-slate-200 bg-slate-50 whitespace-nowrap px-4 py-3 text-right text-[13px]"
              >
                Trung bình lớp
              </td>

              {showAssignments && (
                <>
                  {assignmentItems.map((item) => (
                    <td
                      key={item.id}
                      className="border-r border-slate-200 bg-slate-50 px-3 py-3 text-right tabular-nums"
                    >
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
                    <td
                      key={item.id}
                      className="border-r border-slate-200 bg-slate-50 px-3 py-3 text-right tabular-nums"
                    >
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

      {/* Chú thích chấm vàng chỉ khi thật sự có điểm đề kiểm tra bị ghi đè */}
      {data.rows.some((r) => quizItems.some((q) => r.grades[q.id]?.gradingMethod === "MANUAL")) && (
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-500">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />
          Điểm đề kiểm tra do giáo viên ghi đè
        </p>
      )}

      {/* Modal Sửa điểm thủ công */}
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
                {/* Bấm ra ngoài để đóng */}
                <button
                  type="button"
                  aria-label="Đóng"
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
                  {/* Đầu popup */}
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
                        {editingCell ? "Sửa điểm" : "Nhập điểm"}
                      </h4>
                      <p className="mt-0.5 truncate text-[12.5px] text-slate-500" title={editing.item.title}>
                        {isQuiz ? "Đề kiểm tra" : "Bài tập"} · {editing.item.title}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={closeEdit}
                      aria-label="Đóng"
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <form onSubmit={handleSaveGrade} className="flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
                      {/* Học viên + điểm hiện tại */}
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
                          <p className="text-[11.5px] font-semibold text-slate-500">Điểm hiện tại</p>
                          {editingCell ? (
                            <>
                              <p className="text-[16px] font-extrabold tabular-nums text-slate-800">
                                {editingCell.score}
                                <span className="text-[12px] font-semibold text-slate-600"> / {Number(editing.item.maxScore)}</span>
                              </p>
                              <p className="text-[11px] text-slate-600">
                                {editingCell.gradingMethod === "AUTO" ? "Tự động" : "Thủ công"} · {formatDateTime(editingCell.gradedAt)}
                              </p>
                            </>
                          ) : (
                            <p className="text-[13px] font-semibold text-slate-400">Chưa có điểm</p>
                          )}
                        </div>
                      </div>

                      {/* Ô nhập điểm */}
                      <div>
                        <label htmlFor="grade-score-input" className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                          Điểm mới <span className="text-rose-500">*</span>
                        </label>
                        <div className="flex items-stretch gap-2">
                          <button
                            type="button"
                            onClick={() => step(-0.25)}
                            aria-label="Giảm 0.25 điểm"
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
                            aria-label="Tăng 0.25 điểm"
                            className="grid w-11 shrink-0 place-items-center rounded-xl border border-slate-200 text-[18px] font-bold text-slate-600 transition hover:bg-slate-50"
                          >
                            +
                          </button>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                          <span className="text-slate-500">
                            Quy đổi thang 10:{" "}
                            <strong className={`tabular-nums ${previewOn10 !== null ? scoreToneClass(previewOn10.toFixed(2)) : "text-slate-400"}`}>
                              {previewOn10 !== null ? previewOn10.toFixed(2) : "–"}
                            </strong>
                            {delta !== null && delta !== 0 && (
                              <span
                                className={`ml-2 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                                  delta > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                                }`}
                              >
                                {delta > 0 ? "+" : ""}
                                {delta.toFixed(2)} so với hiện tại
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
                              Tối đa
                            </button>
                          </span>
                        </div>
                      </div>

                      {isQuiz && (
                        <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800">
                          <Info className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            Đề kiểm tra được chấm tự động. Điểm bạn nhập sẽ <strong>ghi đè</strong> và không bị thay đổi khi học viên làm thêm
                            lượt mới.
                          </span>
                        </p>
                      )}

                      <div>
                        <label className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-slate-700">
                          Nhận xét
                          <span className="text-[11.5px] font-normal text-slate-600">Học viên nhìn thấy</span>
                        </label>
                        <textarea
                          value={feedbackInput}
                          onChange={(e) => {
                            setFeedbackInput(e.target.value);
                            setFeedbackDirty(true);
                          }}
                          rows={3}
                          // Khóa khi đang tải / tải lỗi: tránh gõ rồi bị nhận xét tải về đè, hoặc ghi đè nhận xét chưa thấy
                          disabled={historyLoading || historyFailed}
                          placeholder={historyFailed ? "Không tải được nhận xét hiện tại — đóng và mở lại để sửa nhận xét" : "Để trống nếu không có nhận xét"}
                          className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                        />
                      </div>

                      {/* Nhập điểm lần đầu thì chưa có gì để "sửa" → ẩn lý do sửa */}
                      {editingCell && (
                        <div>
                          <label className="mb-1.5 flex items-center justify-between text-[13px] font-semibold text-slate-700">
                            Lý do sửa
                            <span className="text-[11.5px] font-normal text-slate-600">Lưu vào lịch sử điểm</span>
                          </label>
                          <input
                            type="text"
                            value={reasonInput}
                            maxLength={255}
                            onChange={(e) => setReasonInput(e.target.value)}
                            placeholder="VD: Cộng điểm câu hỏi lỗi, phúc khảo..."
                            className="h-11 w-full rounded-xl border border-slate-300 px-3.5 text-[13.5px] text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-blue-100"
                          />
                        </div>
                      )}

                      {/* Lịch sử điểm của ô — dòng thời gian, mới nhất ở trên (ô chưa từng có điểm thì ẩn) */}
                      {(editingCell || historyLoading || (history?.length ?? 0) > 0) && (
                        <div>
                          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
                            <History className="h-4 w-4 text-brand" />
                            Lịch sử điểm
                            {history && <span className="font-normal text-slate-400">({history.length})</span>}
                          </p>
                          {historyLoading ? (
                            <p className="flex items-center gap-2 rounded-xl border border-slate-200 px-3.5 py-3 text-[12.5px] text-slate-600">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang tải...
                            </p>
                          ) : !history || history.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-slate-200 px-3.5 py-3 text-center text-[12.5px] text-slate-600">
                              Chưa có thay đổi nào.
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
                                              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold text-slate-600">Đã xóa điểm</span>
                                            </>
                                          ) : first ? (
                                            <>Chấm lần đầu: {h.newScore}</>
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
                      {/* Điểm tự động của đề kiểm tra: xóa xong hệ thống tính lại y hệt → không hiện nút. Điểm đã sửa tay → "Khôi phục điểm tự động" */}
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
                              <RotateCcw className="h-4 w-4" /> Khôi phục điểm tự động
                            </>
                          ) : (
                            <>
                              <Trash2 className="h-4 w-4" /> Xóa điểm
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={closeEdit}
                        className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        // Chờ tải xong nhận xét / lịch sử hiện tại rồi mới cho lưu
                        disabled={savingGrade || historyLoading}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-5 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {savingGrade ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        Lưu điểm
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            );
          })(),
          document.body,
        )}

      {/* Modal Cấu hình Trọng số Điểm */}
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
              aria-label="Cách tính điểm khóa học"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h4 className="text-[16px] font-bold text-slate-900">
                  Cách tính điểm khóa học
                </h4>
                <button
                  type="button"
                  onClick={() => setConfigModalOpen(false)}
                  aria-label="Đóng"
                  className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSaveConfig} className="mt-4 space-y-4">
                <p className="text-[12.5px] text-slate-500">
                  Thiết lập tỷ lệ phần trăm giữa nhóm{" "}
                  <strong>Bài tập</strong> và{" "}
                  <strong>Đề kiểm tra</strong>. Tổng hai trọng số bắt buộc
                  bằng <strong>100%</strong>.
                </p>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">
                    Chọn nhanh:
                  </span>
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
                    <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                      Bài tập (%)
                    </label>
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
                    <label className="mb-1 block text-[13px] font-semibold text-slate-700">
                      Đề kiểm tra (%)
                    </label>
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

                {/* Thanh tỷ lệ trực quan */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-600">Tổng trọng số</span>
                    <span
                      className={
                        liveSum === 100 ? "text-emerald-600" : "text-rose-600"
                      }
                    >
                      {Number(liveSum.toFixed(2))}%
                    </span>
                  </div>
                  <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="bg-pink-500 transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, Number(assignmentWeightInput) || 0))}%`,
                      }}
                    />
                    <div
                      className="bg-violet-500 transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(0, Number(quizWeightInput) || 0))}%`,
                      }}
                    />
                  </div>
                  {liveSum === 100 && (
                    <p className="mt-1.5 flex items-center gap-1 text-[11.5px] font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Hợp lệ (tổng bằng
                      100%)
                    </p>
                  )}
                </div>

                {/* CS-07: cách gộp đầu điểm trong nhóm */}
                <div>
                  <label className="mb-1 block text-[13px] font-semibold text-slate-700" htmlFor="gb-aggregation">
                    Cách tính điểm nhóm
                  </label>
                  <select
                    id="gb-aggregation"
                    value={aggregationInput}
                    onChange={(e) => setAggregationInput(e.target.value as typeof aggregationInput)}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-brand"
                  >
                    <option value="MEAN_OF_PERCENT">Trung bình tỉ lệ — mỗi bài nặng như nhau</option>
                    <option value="TOTAL_POINTS">Theo tổng điểm — bài nhiều điểm nặng hơn</option>
                  </select>
                </div>

                {/* CS-01: bài thiếu tính 0 */}
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[13px] text-slate-700">
                  <input
                    type="checkbox"
                    checked={missingAsZeroInput}
                    onChange={(e) => setMissingAsZeroInput(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-brand"
                  />
                  <span>
                    <b>Bài quá hạn / đã đóng chưa có điểm tính 0</b>
                    <span className="mt-0.5 block text-[12px] text-slate-500">
                      Sổ điểm hiện hai con số: điểm chính thức (thiếu = 0) và điểm tạm tính (chỉ bài đã chấm). Học viên được gia hạn riêng
                      chưa bị tính 0 cho tới hạn của họ.
                    </span>
                  </span>
                </label>

                {configError && (
                  <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-600">
                    {configError}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfigModalOpen(false)}
                    className="rounded-lg px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={savingConfig}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                  >
                    {savingConfig && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>Lưu cấu hình</span>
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
