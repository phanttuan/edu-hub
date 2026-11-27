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

/** "ai-pending": câu hỏi AI sinh đang chờ giáo viên duyệt; "hidden": câu đã ẩn (CS-18) */
type FilterKey = "all" | "unfiled" | "ai-pending" | "hidden" | string;

/** Số câu mỗi trang danh sách (CS-17: phân trang phía máy chủ) */
const BANK_PAGE_SIZE = 30;

interface ChoiceDraft {
  content: string;
  isCorrect: boolean;
}

function bankErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message.trim() : "";
  if (!raw) return fallback;
  if (raw.includes("401")) return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
  if (raw.includes("403")) return "Bạn không có quyền thực hiện thao tác này.";
  if (raw.includes("404")) return "Không tìm thấy dữ liệu cần thao tác.";
  return raw;
}

function typeLabel(type: QuestionTypeKey) {
  return type === "MULTIPLE" ? "Nhiều đáp án" : "Một đáp án";
}

export default function QuestionBankPage() {
  const [sets, setSets] = useState<QuestionSetDto[]>([]);
  const [unfiledCount, setUnfiledCount] = useState(0);
  const [questions, setQuestions] = useState<QuestionBankQuestionDto[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  // CS-17: trang hiện tại gắn với bộ lọc — đổi bộ lọc thì tự về trang 1
  const [pageState, setPageState] = useState<{ sig: string; page: number }>({ sig: "", page: 1 });
  const [listMeta, setListMeta] = useState<{ total: number; totalPages: number }>({ total: 0, totalPages: 1 });
  // CS-18: câu đang nằm trong đề nháp → máy chủ cảnh báo, giáo viên xác nhận mới ẩn
  const [draftWarning, setDraftWarning] = useState("");
  const [versionsOf, setVersionsOf] = useState<QuestionBankQuestionDto | null>(null);
  const [selectedKey, setSelectedKey] = useState<FilterKey>("all");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | QuestionTypeKey>("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [editor, setEditor] = useState<{
    question: QuestionBankQuestionDto | null;
  } | null>(null);
  const [deleteQuestionTarget, setDeleteQuestionTarget] =
    useState<QuestionBankQuestionDto | null>(null);
  const [deletingQuestion, setDeletingQuestion] = useState(false);

  const [setModal, setSetModal] = useState<{
    mode: "create" | "rename";
    set?: QuestionSetDto;
  } | null>(null);
  const [setName, setSetName] = useState("");
  const [setSaving, setSetSaving] = useState(false);
  const [setModalError, setSetModalError] = useState("");
  const [deleteSetTarget, setDeleteSetTarget] = useState<QuestionSetDto | null>(
    null,
  );
  const [deletingSet, setDeletingSet] = useState(false);

  const [drafts, setDrafts] = useState<AiQuestionDraftDto[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(true);
  const [generator, setGenerator] = useState<{ courseId?: string; lessonId?: string } | null>(null);
  const [targetSet, setTargetSet] = useState("");
  /** Mục tiêu học tập của các khóa đang dạy — tải một lần, dùng cho ô "Mục tiêu" trong form câu hỏi */
  const [objectives, setObjectives] = useState<QuestionObjectiveOptionDto[]>([]);
  useEffect(() => {
    // Không có mục tiêu nào (hoặc tải lỗi) thì form chỉ ẩn ô chọn, không chặn việc soạn câu hỏi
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
  useEffect(
    () => () => window.clearTimeout(toastTimer.current),
    [],
  );

  const loadSets = useCallback(async () => {
    // Chỉ cần tổng số → xin trang 1 câu (không tải toàn bộ câu hỏi chỉ để đếm)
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
      setError(bankErrorMessage(err, "Không tải được câu hỏi chờ duyệt."));
    } finally {
      setDraftsLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadDrafts);
    // Mở thẳng hộp thoại sinh câu hỏi từ trang bài học: ?generate=<lessonId>&course=<courseId>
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

  /** Số thứ tự lần tải gần nhất — kết quả của lần tải cũ về muộn không được ghi đè kết quả mới */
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
      // Gõ nhanh "ab" → "abc": nếu kết quả "ab" về sau "abc" thì bỏ qua, không hiện sai dưới ô tìm kiếm
      if (seq !== loadSeq.current) return;
      setQuestions(data.items);
      setListMeta({ total: data.total, totalPages: data.totalPages });
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setError(
        bankErrorMessage(err, "Không tải được ngân hàng câu hỏi. Vui lòng thử lại."),
      );
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [search, selectedKey, typeFilter, pageNo]);

  useEffect(() => {
    // Đẩy sang microtask để không bị coi là setState đồng bộ ngay trong effect
    void Promise.resolve()
      .then(() => loadSets())
      .catch((err) => setError(bankErrorMessage(err, "Không tải được bộ câu hỏi.")));
  }, [loadSets]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadQuestions(), 250);
    return () => window.clearTimeout(timer);
  }, [loadQuestions]);

  const totalCount = useMemo(
    () =>
      unfiledCount +
      sets.reduce((sum, set) => sum + set.questionCount, 0),
    [sets, unfiledCount],
  );

  const selectedSet = useMemo(
    () => sets.find((set) => set.id === selectedKey) ?? null,
    [sets, selectedKey],
  );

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
      setSetModalError("Tên bộ câu hỏi không được để trống.");
      return;
    }

    setSetSaving(true);
    setSetModalError("");
    try {
      if (setModal.mode === "create") {
        const created = await createQuestionSet(name);
        await loadSets();
        setSelectedKey(created.id);
        showToast(`Đã tạo bộ “${created.name}”.`);
      } else if (setModal.set) {
        const updated = await renameQuestionSet(setModal.set.id, name);
        await loadSets();
        showToast(`Đã đổi tên bộ thành “${updated.name}”.`);
      }
      setSetModal(null);
    } catch (err) {
      setSetModalError(bankErrorMessage(err, "Không lưu được bộ câu hỏi."));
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
      showToast(
        `Đã xóa bộ “${deleteSetTarget.name}”. Câu hỏi bên trong đã chuyển về Chưa phân bộ.`,
      );
      setDeleteSetTarget(null);
    } catch (err) {
      setError(bankErrorMessage(err, "Không xóa được bộ câu hỏi."));
    } finally {
      setDeletingSet(false);
    }
  };

  const confirmDeleteQuestion = async () => {
    if (!deleteQuestionTarget) return;
    setDeletingQuestion(true);
    try {
      // Lần đầu không ép: máy chủ báo 409 nếu câu đang nằm trong đề nháp → hiện cảnh báo, bấm lần nữa mới ẩn
      await deleteQuestionBankQuestion(deleteQuestionTarget.id, Boolean(draftWarning));
      await refreshAll();
      showToast("Đã ẩn câu hỏi. Bạn có thể khôi phục trong mục Đã ẩn.");
      setDeleteQuestionTarget(null);
      setDraftWarning("");
    } catch (err) {
      const message = bankErrorMessage(err, "Không ẩn được câu hỏi.");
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
      showToast("Đã khôi phục câu hỏi vào ngân hàng.");
    } catch (err) {
      setError(bankErrorMessage(err, "Không khôi phục được câu hỏi."));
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
      searchPlaceholder="Tìm câu hỏi trong ngân hàng..."
      searchValue={search}
      onSearchChange={setSearch}
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight text-slate-900">
            Ngân hàng câu hỏi
          </h1>
          <p className="mt-1 text-[14px] text-slate-500">
            Tạo, phân loại và tái sử dụng câu hỏi cho đề kiểm tra trong mọi khóa học.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGenerator({})}
            className="flex items-center gap-2 rounded-lg bg-brand text-white hover:bg-brand-hover px-4 py-2.5 text-[14px] font-semibold shadow-xs transition"
          >
            <Sparkles className="h-4 w-4" /> Sinh bằng AI
          </button>
          <button
            type="button"
            onClick={() => setEditor({ question: null })}
            className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover"
          >
            <Plus className="h-4 w-4" /> Tạo câu hỏi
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
            aria-label="Đóng thông báo"
            className="rounded p-0.5 text-red-500 hover:bg-red-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* ================= BỘ CÂU HỎI ================= */}
        <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-104px)] lg:overflow-y-auto">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-slate-900">Bộ câu hỏi</h2>
            <button
              type="button"
              onClick={openCreateSet}
              title="Tạo bộ câu hỏi"
              className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-brand"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-1">
            <FilterButton
              active={selectedKey === "all"}
              icon={<Layers className="h-4 w-4" />}
              label="Tất cả"
              count={totalCount}
              onClick={() => setSelectedKey("all")}
            />
            {sets.map((set) => (
              <div
                key={set.id}
                className={`group flex items-center rounded-lg transition ${
                  selectedKey === set.id
                    ? "bg-blue-50 text-brand"
                    : "text-slate-600 hover:bg-slate-50"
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
                      selectedKey === set.id
                        ? "bg-white/80 text-brand"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {set.questionCount}
                  </span>
                </button>
                <div className="flex shrink-0 items-center pr-1 opacity-100 transition focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => openRenameSet(set)}
                    title="Đổi tên bộ"
                    className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteSetTarget(set)}
                    title="Xóa bộ"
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
              label="Chưa phân bộ"
              count={unfiledCount}
              onClick={() => setSelectedKey("unfiled")}
            />
            <FilterButton
              active={showingHidden}
              icon={<EyeOff className="h-4 w-4" />}
              label="Đã ẩn"
              count={hiddenCount}
              onClick={() => setSelectedKey("hidden")}
            />
            <div className="my-2 border-t border-slate-100" />
            <FilterButton
              active={reviewing}
              icon={<Sparkles className="h-4 w-4" />}
              label="Chờ duyệt"
              count={drafts.length}
              onClick={() => setSelectedKey("ai-pending")}
            />
          </div>

          <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2.5 text-[12px] leading-relaxed text-slate-500">
            Xóa bộ chỉ bỏ phân loại, không xóa câu hỏi. Câu hỏi đã dùng trong đề kiểm tra
            đã xuất bản luôn giữ nguyên nội dung tại thời điểm thêm vào đề.
          </p>
        </aside>

        {/* ================= DANH SÁCH CÂU HỎI ================= */}
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-bold text-slate-900">
                  {reviewing
                    ? "Câu hỏi chờ duyệt"
                    : selectedKey === "all"
                    ? "Tất cả câu hỏi"
                    : showingHidden
                    ? "Câu hỏi đã ẩn"
                    : selectedKey === "unfiled"
                      ? "Câu hỏi chưa phân bộ"
                      : selectedSet?.name || "Câu hỏi"}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-slate-500">
                  {reviewing
                    ? `${drafts.length} câu do AI soạn`
                    : showingHidden
                      ? `${listMeta.total} câu đã ẩn — khôi phục để dùng lại cho đề mới`
                      : `${listMeta.total} câu hỏi đang hoạt động`}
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
                    placeholder="Tìm nội dung câu hỏi..."
                    className="h-9 w-full min-w-[220px] rounded-lg border border-slate-300 pl-9 pr-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                  />
                </div>
                <select
                  value={typeFilter}
                  onChange={(event) =>
                    setTypeFilter(event.target.value as "ALL" | QuestionTypeKey)
                  }
                  className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-brand"
                >
                  <option value="ALL">Mọi loại</option>
                  <option value="SINGLE">Một đáp án</option>
                  <option value="MULTIPLE">Nhiều đáp án</option>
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
                Đang tải câu hỏi...
              </div>
            ) : questions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-14 text-center">
                <FileQuestion className="mx-auto h-9 w-9 text-slate-400" />
                <p className="mt-3 text-[14px] font-semibold text-slate-700">
                  {showingHidden ? "Không có câu hỏi nào đã ẩn" : "Chưa có câu hỏi nào"}
                </p>
                <p className="mt-1 text-[13px] text-slate-500">
                  {search.trim() || typeFilter !== "ALL"
                    ? "Không tìm thấy câu hỏi phù hợp với bộ lọc hiện tại."
                    : "Tạo câu hỏi đầu tiên để bắt đầu xây dựng ngân hàng."}
                </p>
                <button
                  type="button"
                  onClick={() => setEditor({ question: null })}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover"
                >
                  <Plus className="h-4 w-4" /> Tạo câu hỏi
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
                            {typeLabel(question.questionType)}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600">
                            {question.defaultScore} điểm
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600">
                            v{question.version}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600">
                            {question.choices.length} lựa chọn
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
                              question.usageCount > 0
                                ? "bg-green-50 text-green-700"
                                : "bg-amber-50 text-amber-700"
                            }`}
                          >
                            {question.usageCount > 0
                              ? `${question.usageCount} đề kiểm tra đang dùng`
                              : "Chưa dùng trong đề kiểm tra"}
                          </span>
                          {question.sourceLesson && (
                            <span
                              title={`Sinh từ bài học “${question.sourceLesson.title}”`}
                              className="inline-flex max-w-[260px] items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-semibold text-slate-600"
                            >
                              <Sparkles className="h-3 w-3 shrink-0 text-slate-500" />
                              <span className="truncate">{question.sourceLesson.title}</span>
                            </span>
                          )}
                          {question.objective && (
                            <span
                              title={`Mục tiêu: ${question.objective.content}`}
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
                            title="Lịch sử phiên bản"
                            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-brand"
                          >
                            <History className="h-4 w-4" />
                          </button>
                        )}
                        {showingHidden ? (
                          <button
                            type="button"
                            onClick={() => void restoreQuestion(question)}
                            title="Khôi phục câu hỏi"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[12.5px] font-semibold text-brand hover:bg-blue-50"
                          >
                            <RotateCcw className="h-4 w-4" /> Khôi phục
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditor({ question })}
                              title="Sửa câu hỏi"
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
                              title="Ẩn câu hỏi"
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
            {/* CS-17: phân trang phía máy chủ */}
            {!reviewing && !loading && listMeta.totalPages > 1 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[13px]">
                <button
                  type="button"
                  disabled={pageNo <= 1}
                  onClick={() => goToPage(pageNo - 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" /> Trước
                </button>
                <span className="px-2 text-slate-500">
                  Trang {pageNo}/{listMeta.totalPages} · {listMeta.total} câu
                </span>
                <button
                  type="button"
                  disabled={pageNo >= listMeta.totalPages}
                  onClick={() => goToPage(pageNo + 1)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Sau <ChevronRight className="h-4 w-4" />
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
            // Nói rõ khi nhận ít hơn số đã yêu cầu: AI bận, hoặc bài không đủ ý để hỏi thêm câu khác nhau
            showToast(
              created >= requested
                ? `Đã soạn ${created} câu hỏi chờ duyệt.`
                : rateLimited
                  ? `Bạn đã dùng hết lượt AI trong phút này nên mới soạn được ${created}/${requested} câu. Hãy thử sinh thêm sau ít phút.`
                  : partial
                  ? `AI đang bận nên mới soạn được ${created}/${requested} câu. Bạn có thể sinh thêm sau.`
                  : `Đã soạn ${created}/${requested} câu — nội dung bài chưa đủ để có thêm câu khác nhau.`,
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
        title={setModal?.mode === "create" ? "Tạo bộ câu hỏi" : "Đổi tên bộ câu hỏi"}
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
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              Tên bộ câu hỏi
            </span>
            <input
              autoFocus
              value={setName}
              onChange={(event) => setSetName(event.target.value)}
              maxLength={255}
              placeholder="VD: Chương 1 – Giới thiệu"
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
              Hủy
            </button>
            <button
              type="submit"
              disabled={setSaving}
              className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {setSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              {setModal?.mode === "create" ? "Tạo bộ" : "Lưu tên"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!deleteSetTarget}
        onClose={() => !deletingSet && setDeleteSetTarget(null)}
        title="Xóa bộ câu hỏi?"
        widthClass="max-w-[440px]"
      >
        <div className="space-y-4">
          <p className="text-[13.5px] leading-relaxed text-slate-600">
            Bộ <b className="text-slate-900">{deleteSetTarget?.name}</b> sẽ bị xóa.
            Các câu hỏi bên trong không bị xóa mà chuyển về{" "}
            <b className="text-slate-900">Chưa phân bộ</b>.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={deletingSet}
              onClick={() => setDeleteSetTarget(null)}
              className="rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={deletingSet}
              onClick={() => void confirmDeleteSet()}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {deletingSet && <Loader2 className="h-4 w-4 animate-spin" />}
              Xóa bộ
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
        title="Ẩn câu hỏi?"
        widthClass="max-w-[480px]"
      >
        <div className="space-y-4">
          <p className="text-[13.5px] leading-relaxed text-slate-600">
            Câu hỏi sẽ bị ẩn khỏi ngân hàng và không thể chọn cho đề kiểm tra mới. Đề kiểm tra đã
            dùng câu hỏi này vẫn giữ nguyên nội dung đã thêm vào đề. Bạn có thể khôi phục trong mục{" "}
            <b>Đã ẩn</b>.
          </p>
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
              Hủy
            </button>
            <button
              type="button"
              disabled={deletingQuestion}
              onClick={() => void confirmDeleteQuestion()}
              className="flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-red-700 disabled:opacity-60"
            >
              {deletingQuestion && <Loader2 className="h-4 w-4 animate-spin" />}
              {draftWarning ? "Vẫn ẩn câu hỏi" : "Ẩn câu hỏi"}
            </button>
          </div>
        </div>
      </Modal>

      {versionsOf && <VersionsModal question={versionsOf} onClose={() => setVersionsOf(null)} />}

      <Toast message={toast} />
    </TeacherShell>
  );
}

/** Lịch sử phiên bản của một câu hỏi (CS-18) — mỗi lần sửa câu đã dùng trong đề đã công bố sinh một phiên bản */
function VersionsModal({ question, onClose }: { question: QuestionBankQuestionDto; onClose: () => void }) {
  const [versions, setVersions] = useState<QuestionBankQuestionDto[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    fetchQuestionVersions(question.id)
      .then((rows) => active && setVersions(rows))
      .catch((err) => active && setError(bankErrorMessage(err, "Không tải được lịch sử phiên bản.")));
    return () => {
      active = false;
    };
  }, [question.id]);
  return (
    <Modal open onClose={onClose} title="Lịch sử phiên bản" widthClass="max-w-[640px]">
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
                  {v.status === "ACTIVE" ? "Đang dùng" : "Đã thay / đã ẩn"}
                </span>
                <span className="text-slate-500">{new Date(v.createdAt).toLocaleString("vi-VN")}</span>
                {v.usageCount > 0 && <span className="text-slate-500">· {v.usageCount} đề kiểm tra dùng bản này</span>}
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
      <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold ${badgeClass}`}>
        {count}
      </span>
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
  const [markdown, setMarkdown] = useState(() => QUESTION_MARKDOWN_HEADER.test(question?.content ?? ""));
  const [content, setContent] = useState(() => (question?.content ?? "").replace(QUESTION_MARKDOWN_HEADER, ""));
  const markdownPrefix = markdown ? QUESTION_MARKDOWN_PREFIX : "";
  const [questionType, setQuestionType] = useState<QuestionTypeKey>(
    question?.questionType ?? "SINGLE",
  );
  const [defaultScore, setDefaultScore] = useState(
    question?.defaultScore ?? "1",
  );
  const [setId, setSetId] = useState(
    question ? (question.setId ?? "") : (defaultSetId ?? ""),
  );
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
  /** Nhóm theo "khóa học · chủ đề"; mục tiêu đang gắn luôn có trong danh sách kể cả khi khóa đã lưu trữ */
  const objectiveGroups = useMemo(() => {
    const groups = new Map<string, { label: string; items: { id: string; label: string }[] }>();
    for (const o of objectives) {
      const group = groups.get(o.moduleId) ?? { label: `${o.courseCode} · ${o.moduleTitle}`, items: [] };
      group.items.push({ id: o.id, label: `${BLOOM_META[o.bloomLevel].label} · ${o.content}` });
      groups.set(o.moduleId, group);
    }
    return [...groups.values()];
  }, [objectives]);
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
        return choiceIndex === index
          ? { ...choice, isCorrect: !choice.isCorrect }
          : choice;
      }),
    );
  };

  const submit = async () => {
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      setFormError("Nội dung câu hỏi không được để trống.");
      return;
    }
    if (choices.length < 2) {
      setFormError("Câu hỏi phải có ít nhất 2 lựa chọn.");
      return;
    }
    const normalizedChoices = choices.map((choice) => ({
      content: choice.content.trim(),
      isCorrect: choice.isCorrect,
    }));
    if (normalizedChoices.some((choice) => !choice.content)) {
      setFormError("Nội dung lựa chọn không được để trống.");
      return;
    }
    const correctCount = normalizedChoices.filter(
      (choice) => choice.isCorrect,
    ).length;
    if (correctCount === 0) {
      setFormError("Câu hỏi phải có ít nhất một lựa chọn đúng.");
      return;
    }
    if (questionType === "SINGLE" && correctCount !== 1) {
      setFormError("Câu hỏi một đáp án chỉ được có đúng một lựa chọn đúng.");
      return;
    }
    if (questionType === "MULTIPLE" && correctCount < 2) {
      setFormError("Câu hỏi nhiều đáp án phải có ít nhất hai lựa chọn đúng.");
      return;
    }
    if (questionType === "MULTIPLE" && correctCount === normalizedChoices.length) {
      setFormError("Câu hỏi nhiều đáp án phải có ít nhất một lựa chọn sai.");
      return;
    }
    const seenChoices = new Map<string, number>();
    for (const [index, choice] of normalizedChoices.entries()) {
      const key = choice.content.replace(/\s+/g, " ").toLocaleLowerCase("vi");
      const first = seenChoices.get(key);
      if (first !== undefined) {
        setFormError(`Lựa chọn ${index + 1} trùng nội dung với lựa chọn ${first + 1}.`);
        return;
      }
      seenChoices.set(key, index);
    }
    const score = Number(defaultScore);
    if (!Number.isFinite(score) || score < 0.01) {
      setFormError("Điểm mặc định phải từ 0,01 trở lên.");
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
            ? `Đã tạo phiên bản v${updated.version}; đề đã xuất bản vẫn giữ phiên bản trước, đề nháp dùng bản mới.`
            : "Đã cập nhật câu hỏi.",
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
        await onSaved("Đã thêm câu hỏi vào ngân hàng.");
      }
    } catch (err) {
      setFormError(bankErrorMessage(err, "Không lưu được câu hỏi."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={question ? "Sửa câu hỏi" : "Tạo câu hỏi mới"}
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
            Câu hỏi đang được <b>{question?.usageCount} đề kiểm tra</b> sử dụng. Nếu bạn sửa
            nội dung, loại câu hỏi hoặc đáp án, hệ thống sẽ tạo phiên bản mới trong
            cùng bộ câu hỏi hiện tại; đề đã xuất bản giữ bản cũ, đề nháp chuyển sang bản mới.
          </div>
        )}

        <label className="block">
          <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
            Nội dung câu hỏi <span className="text-red-500">*</span>
          </span>
          <textarea
            autoFocus
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={3}
            maxLength={5000 - markdownPrefix.length}
            aria-describedby={markdown ? "question-format-help" : undefined}
            placeholder="Nhập nội dung câu hỏi..."
            className="w-full resize-y rounded-lg border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={markdown} onChange={(event) => setMarkdown(event.target.checked)} className="accent-brand" />
          Soạn bằng Markdown
        </label>
        {markdown && (
          <>
            <p id="question-format-help" className="text-xs text-slate-600">
              Dùng <code>![Mô tả](https://…)</code> cho ảnh, <code>$…$</code> cho công thức và ba dấu backtick cho khối mã.
            </p>
            {content.trim() && (
              <div className="rounded-lg border border-slate-200 p-3 text-sm">
                <p className="mb-2 font-semibold text-slate-700">Xem trước</p>
                <QuestionContent content={markdownPrefix + content} />
              </div>
            )}
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              Loại câu hỏi
            </span>
            <select
              value={questionType}
              onChange={(event) =>
                changeType(event.target.value as QuestionTypeKey)
              }
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
            >
              <option value="SINGLE">Một đáp án</option>
              <option value="MULTIPLE">Nhiều đáp án</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              Điểm mặc định
            </span>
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
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              Bộ câu hỏi
            </span>
            <select
              value={setId}
              onChange={(event) => setSetId(event.target.value)}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
            >
              <option value="">Chưa phân bộ</option>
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
                Lựa chọn trả lời <span className="text-red-500">*</span>
              </p>
              <p className="mt-0.5 text-[12px] text-slate-500">
                {questionType === "SINGLE"
                  ? "Chọn đúng một đáp án."
                  : "Chọn ít nhất hai đáp án đúng."}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setChoices((prev) => [
                  ...prev,
                  { content: "", isCorrect: false },
                ])
              }
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Thêm lựa chọn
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
                  title="Đánh dấu đáp án đúng"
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
                        choiceIndex === index
                          ? { ...item, content: event.target.value }
                          : item,
                      ),
                    )
                  }
                  placeholder={`Nội dung lựa chọn ${String.fromCharCode(65 + index)}`}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-[13.5px] outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
                />
                {choice.isCorrect && (
                  <span className="hidden shrink-0 items-center gap-1 text-[11.5px] font-semibold text-green-700 sm:flex">
                    <Check className="h-3.5 w-3.5" /> Đúng
                  </span>
                )}
                <button
                  type="button"
                  disabled={choices.length <= 2}
                  onClick={() =>
                    setChoices((prev) =>
                      prev.filter((_, choiceIndex) => choiceIndex !== index),
                    )
                  }
                  title="Xóa lựa chọn"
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
            Giải thích đáp án <span className="font-normal text-slate-400">(không bắt buộc)</span>
          </span>
          <textarea
            value={explanation}
            onChange={(event) => setExplanation(event.target.value)}
            rows={2}
            maxLength={1500}
            placeholder="Vì sao đáp án này đúng? Học viên đọc được khi xem lại bài sau khi đáp án được công bố."
            className="w-full resize-y rounded-lg border border-slate-300 px-3.5 py-2.5 text-[13.5px] leading-relaxed outline-none focus:border-brand focus:ring-4 focus:ring-blue-100"
          />
        </label>

        {(objectiveGroups.length > 0 || attached) && (
          <label className="block">
            <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              Mục tiêu học tập <span className="font-normal text-slate-400">(không bắt buộc)</span>
            </span>
            <select
              value={objectiveId}
              onChange={(event) => setObjectiveId(event.target.value)}
              className="h-10 w-full truncate rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] outline-none focus:border-brand"
            >
              <option value="">Chưa gắn mục tiêu</option>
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
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {question ? "Lưu thay đổi" : "Tạo câu hỏi"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
