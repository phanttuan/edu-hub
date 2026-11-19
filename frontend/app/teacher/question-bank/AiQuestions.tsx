"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, CircleCheck, Lightbulb, Loader2, Minus, Pencil, Plus, Sparkles, Target, Trash2, X } from "lucide-react";
import Modal from "../components/Modal";
import { fetchAllMyCourses } from "@/lib/api/course-api";
import { fetchCourseContent } from "@/lib/api/learning-content-api";
import { ApiError } from "@/lib/api/http-client";
import { acceptAiQuestion, generateAiQuestions, rejectAiQuestion } from "@/lib/api/quiz-api";
import { BLOOM_META } from "@/lib/learning-objectives";
import { readableLessonFile } from "@/lib/lesson-files";
import type { CourseDto } from "@/lib/types/course";
import type { AiGenerationMode, AiQuestionDraftDto, QuestionSetDto, QuestionTypeKey } from "@/lib/types/quiz";

/** Khớp với backend: bài ngắn hơn không đủ ý để hỏi */
const LESSON_MIN_CHARS = 200;
/** Số câu mỗi lần sinh — khớp giới hạn của máy chủ: đủ dùng cho một bài, không quá nhiều để duyệt hay gây tốn lượt AI */
const COUNT_MIN = 1;
const COUNT_MAX = 20;
const MODE_OPTIONS: { value: AiGenerationMode; label: string }[] = [
  { value: "SINGLE", label: "Một đáp án" },
  { value: "MULTIPLE", label: "Nhiều đáp án" },
  { value: "MIXED", label: "Kết hợp" },
];

/** Nhóm nút chọn một giá trị (số câu, loại câu) */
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
              value === option.value ? "bg-white text-[#0f6cbf] shadow-xs" : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** `file`: tên tệp AI sẽ đọc (bài dạng tệp / thư mục); bài dạng trang dùng `chars` để biết có đủ dài không */
type LessonOption = { id: string; title: string; moduleTitle: string; chars: number; file?: string };

/** Độ dài nội dung văn bản của bài (bỏ thẻ HTML) — để báo trước bài nào quá ngắn */
function plainLength(html: string) {
  if (!html) return 0;
  const text = new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  return text.replace(/\s+/g, " ").trim().length;
}

function errorText(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message.trim() : "";
  return message || fallback;
}

/* =========================================================================
 * HỘP THOẠI SINH CÂU HỎI
 * ========================================================================= */

export function AiGenerateModal({
  initialCourseId,
  initialLessonId,
  onClose,
  onGenerated,
}: {
  initialCourseId?: string;
  initialLessonId?: string;
  onClose: () => void;
  onGenerated: (result: { created: number; requested: number; partial: boolean; rateLimited: boolean }) => void;
}) {
  const [courses, setCourses] = useState<CourseDto[] | null>(null);
  const [courseId, setCourseId] = useState(initialCourseId ?? "");
  const [lessons, setLessons] = useState<LessonOption[] | null>(null);
  const [lessonId, setLessonId] = useState(initialLessonId ?? "");
  // Giữ nguyên văn người dùng gõ (kể cả ô trống) để báo lỗi đúng chỗ thay vì tự sửa giá trị
  const [countText, setCountText] = useState("5");
  const count = Number(countText);
  const countError = !/^\d{1,3}$/.test(countText.trim())
    ? `Nhập số câu từ ${COUNT_MIN} đến ${COUNT_MAX}.`
    : count < COUNT_MIN
      ? `Cần sinh ít nhất ${COUNT_MIN} câu.`
      : count > COUNT_MAX
        ? `Mỗi lần sinh tối đa ${COUNT_MAX} câu.`
        : "";
  const stepCount = (delta: number) => {
    const base = Number.isFinite(count) && /^\d+$/.test(countText.trim()) ? count : 5;
    setCountText(String(Math.min(COUNT_MAX, Math.max(COUNT_MIN, base + delta))));
  };
  const [mode, setMode] = useState<AiGenerationMode>("SINGLE");
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [generating, setGenerating] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchAllMyCourses()
      .then((list) => {
        if (!alive) return;
        const active = list.filter((c) => c.status !== "ARCHIVED");
        setCourses(active);
        setCourseId((current) => current || active[0]?.id || "");
      })
      .catch((err) => alive && setLoadError(errorText(err, "Không tải được danh sách khóa học.")));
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
            // Độ dài văn bản trong tệp chỉ biết được sau khi máy chủ đọc tệp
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
        // Không để ô chọn bài kẹt ở "Đang tải…" khi tải lỗi
        setLessons([]);
        setLoadError(errorText(err, "Không tải được bài học của khóa."));
      });
    return () => {
      alive = false;
    };
  }, [courseId]);

  useEffect(() => {
    if (!generating) return;
    const timer = window.setTimeout(() => setSlow(true), 7000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [generating]);

  const modules = useMemo(() => {
    const groups = new Map<string, LessonOption[]>();
    for (const lesson of lessons ?? []) groups.set(lesson.moduleTitle, [...(groups.get(lesson.moduleTitle) ?? []), lesson]);
    return [...groups.entries()];
  }, [lessons]);
  const lesson = lessons?.find((l) => l.id === lessonId);
  const tooShort = !!lesson && lesson.chars < LESSON_MIN_CHARS;

  const generate = async () => {
    if (!lesson || tooShort || countError) return;
    setGenerating(true);
    setError("");
    try {
      const result = await generateAiQuestions(lesson.id, { count, mode });
      onGenerated({ created: result.drafts.length, requested: count, partial: !!result.partial, rateLimited: result.partialReason === "RATE_LIMITED" });
    } catch (err) {
      setError(errorText(err, "AI chưa sinh được câu hỏi. Vui lòng thử lại."));
    } finally {
      setGenerating(false);
    }
  };

  const field = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-[13.5px] text-slate-800 outline-none focus:border-[#0f6cbf] focus:ring-4 focus:ring-blue-100 disabled:bg-slate-50";

  return (
    <Modal open onClose={() => !generating && onClose()} title="Sinh câu hỏi bằng AI" widthClass="max-w-[600px]">
      <div className="space-y-4">
        <p className="text-[13px] leading-relaxed text-slate-500">
          AI soạn câu hỏi từ nội dung bài học hoặc tệp PDF, Word của bài. Câu hỏi chỉ vào ngân hàng sau khi bạn duyệt.
        </p>

        {loadError && <p role="alert" className="text-[13px] text-rose-600">{loadError}</p>}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold text-slate-700">Khóa học</span>
            <select value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={!courses || generating} className={field}>
              {!courses && <option>Đang tải…</option>}
              {courses?.length === 0 && <option value="">Bạn chưa có khóa học nào</option>}
              {courses?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.courseCode} · {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-semibold text-slate-700">Bài học</span>
            <select
              value={lessonId}
              onChange={(e) => setLessonId(e.target.value)}
              disabled={!lessons || !lessons.length || generating}
              className={field}
            >
              {!lessons && <option>Đang tải…</option>}
              {lessons?.length === 0 && <option value="">Khóa này chưa có bài học phù hợp</option>}
              {lessons && lessons.length > 0 && !lessonId && <option value="">Chọn bài học…</option>}
              {modules.map(([moduleTitle, items]) => (
                <optgroup key={moduleTitle} label={moduleTitle}>
                  {items.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                      {l.file ? ` · ${l.file.split(".").pop()?.toUpperCase()}` : l.chars < LESSON_MIN_CHARS ? " (quá ngắn)" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        {tooShort && (
          <p className="-mt-1 text-[12.5px] text-amber-700">
            Bài này quá ngắn để soạn câu hỏi. Hãy chọn bài khác.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div>
            <label htmlFor="ai-question-count" className="mb-1.5 block text-[12.5px] font-semibold text-slate-700">
              Số câu <span className="font-normal text-slate-400">({COUNT_MIN}–{COUNT_MAX})</span>
            </label>
            <div
              className={`flex h-10 items-center rounded-lg border bg-white transition focus-within:ring-4 ${
                countError ? "border-rose-300 focus-within:border-rose-400 focus-within:ring-rose-100" : "border-slate-300 focus-within:border-[#0f6cbf] focus-within:ring-blue-100"
              }`}
            >
              <button
                type="button"
                onClick={() => stepCount(-1)}
                disabled={generating || (!countError && count <= COUNT_MIN)}
                aria-label="Giảm số câu"
                className="grid h-full w-10 shrink-0 place-items-center rounded-l-lg text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <Minus className="h-4 w-4" />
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
                aria-label="Tăng số câu"
                className="grid h-full w-10 shrink-0 place-items-center rounded-r-lg text-slate-500 transition hover:bg-slate-50 hover:text-slate-800 disabled:opacity-30 disabled:hover:bg-transparent"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            {countError ? (
              <p id="ai-question-count-error" className="mt-1 text-[12px] font-medium text-rose-600">
                {countError}
              </p>
            ) : (
              count > 10 && <p className="mt-1 text-[12px] text-slate-500">Trên 10 câu dùng 2 lượt AI.</p>
            )}
          </div>
          <Segmented label="Loại câu hỏi" value={mode} options={MODE_OPTIONS} disabled={generating} onChange={setMode} />
        </div>

        {generating && (
          <div className="flex items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50/60 px-3.5 py-3 text-[12.5px] text-slate-700" role="status">
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
            <span>
              {slow
                ? "Hơi lâu hơn thường lệ, vui lòng chờ thêm chút…"
                : count > 10
                  ? `Đang soạn ${count} câu hỏi, có thể mất khoảng 20 giây…`
                  : `Đang soạn ${count} câu hỏi…`}
            </span>
          </div>
        )}
        {error && !generating && <p role="alert" className="text-[13px] text-rose-600">{error}</p>}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={generating}
            className="h-10 rounded-lg px-4 text-[13.5px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            Hủy
          </button>
          <button
            type="button"
            onClick={generate}
            disabled={!lesson || tooShort || !!countError || generating}
            className="flex h-10 items-center gap-2 rounded-lg bg-[#0f6cbf] text-white hover:bg-[#0c599e] px-4 text-[13.5px] font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:opacity-50"
          >
            {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {generating ? "Đang sinh…" : "Sinh câu hỏi"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* =========================================================================
 * DANH SÁCH CHỜ DUYỆT
 * ========================================================================= */

type ChoiceDraft = { content: string; isCorrect: boolean };
type Edit = { content: string; questionType: QuestionTypeKey; choices: ChoiceDraft[]; explanation: string };

/** Cùng quy tắc với ngân hàng câu hỏi — báo lỗi ngay trên thẻ thay vì đợi máy chủ */
function validate(edit: Edit): string {
  if (!edit.content.trim()) return "Nội dung câu hỏi không được để trống.";
  if (edit.choices.length < 2) return "Câu hỏi cần ít nhất 2 lựa chọn.";
  if (edit.choices.some((c) => !c.content.trim())) return "Nội dung lựa chọn không được để trống.";
  const keys = edit.choices.map((c) => c.content.trim().toLocaleLowerCase("vi"));
  if (new Set(keys).size !== keys.length) return "Các lựa chọn không được trùng nhau.";
  const correct = edit.choices.filter((c) => c.isCorrect).length;
  if (edit.questionType === "SINGLE" && correct !== 1) return "Câu một đáp án phải có đúng một lựa chọn đúng.";
  if (edit.questionType === "MULTIPLE" && correct < 2) return "Câu nhiều đáp án phải có ít nhất hai lựa chọn đúng.";
  return "";
}

/** Bộ câu hỏi nhận các câu được chấp nhận — đặt ở đầu khung danh sách chờ duyệt */
export function TargetSetPicker({ sets, value, onChange }: { sets: QuestionSetDto[]; value: string; onChange: (id: string) => void }) {
  return (
    <label className="flex items-center gap-2 text-[12.5px] font-medium text-slate-500">
      Lưu vào
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 max-w-[220px] rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-[#0f6cbf]"
      >
        <option value="">Chưa phân bộ</option>
        {sets.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AiReviewList({
  drafts,
  loading,
  targetSet,
  onReviewed,
  onGenerate,
  notify,
}: {
  drafts: AiQuestionDraftDto[];
  loading: boolean;
  /** Bộ nhận câu hỏi khi chấp nhận ("" = chưa phân bộ) */
  targetSet: string;
  /** Gọi sau khi một câu được chấp nhận / bỏ để tải lại danh sách và số lượng */
  onReviewed: (draftId: string, accepted: boolean) => void;
  onGenerate: () => void;
  notify: (message: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, { title: string; course: string; items: AiQuestionDraftDto[] }>();
    for (const d of drafts) {
      const group = map.get(d.lesson.id) ?? { title: d.lesson.title, course: d.course.courseCode, items: [] };
      group.items.push(d);
      map.set(d.lesson.id, group);
    }
    return [...map.entries()];
  }, [drafts]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-14 text-[13.5px] text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin text-[#0f6cbf]" /> Đang tải câu hỏi chờ duyệt...
      </div>
    );
  }

  if (!drafts.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-5 py-14 text-center">
        <Sparkles className="mx-auto h-9 w-9 text-slate-400" />
        <p className="mt-3 text-[14px] font-semibold text-slate-700">Không còn câu hỏi nào chờ duyệt</p>
        <p className="mt-1 text-[13px] text-slate-500">Chọn một bài học để AI soạn câu hỏi trắc nghiệm.</p>
        <button
          type="button"
          onClick={onGenerate}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0f6cbf] text-white hover:bg-[#0c599e] px-4 py-2 text-[13.5px] font-semibold"
        >
          <Sparkles className="h-4 w-4" /> Sinh câu hỏi bằng AI
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {groups.map(([lessonId, group]) => (
        <section key={lessonId}>
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-bold text-slate-700">
            <BookOpen className="h-4 w-4 text-[#0f6cbf]" />
            <span className="truncate">{group.title}</span>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">{group.course}</span>
            <span className="shrink-0 text-[12px] font-medium text-slate-400">· {group.items.length} câu</span>
          </h3>
          <ul className="space-y-3">
            {group.items.map((draft) => (
              <DraftCard key={draft.id} draft={draft} setId={targetSet} onReviewed={onReviewed} notify={notify} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function DraftCard({
  draft,
  setId,
  onReviewed,
  notify,
}: {
  draft: AiQuestionDraftDto;
  setId: string;
  onReviewed: (draftId: string, accepted: boolean) => void;
  notify: (message: string) => void;
}) {
  const original: Edit = {
    content: draft.content,
    questionType: draft.questionType,
    choices: draft.choices.map((c) => ({ ...c })),
    explanation: draft.explanation,
  };
  const [edit, setEdit] = useState<Edit | null>(null);
  const [objectiveId, setObjectiveId] = useState("");
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const [error, setError] = useState("");

  const view = edit ?? original;
  const problem = edit ? validate(edit) : "";

  /** Câu này đã được duyệt ở thẻ / thiết bị khác (409) hoặc không còn (404) → gỡ khỏi danh sách thay vì kẹt lại kèm lỗi */
  const reviewedElsewhere = (err: unknown) => {
    if (!(err instanceof ApiError) || (err.status !== 409 && err.status !== 404)) return false;
    notify("Câu hỏi này đã được duyệt trước đó.");
    onReviewed(draft.id, false);
    return true;
  };

  const accept = async () => {
    const data = edit ?? original;
    const invalid = validate(data);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy("accept");
    setError("");
    try {
      await acceptAiQuestion(draft.id, {
        content: data.content.trim(),
        questionType: data.questionType,
        explanation: data.explanation.trim() || undefined,
        choices: data.choices.map((c) => ({ content: c.content.trim(), isCorrect: c.isCorrect })),
        ...(setId ? { setId } : {}),
        ...(objectiveId ? { objectiveId } : {}),
      });
      notify("Đã thêm câu hỏi vào ngân hàng.");
      onReviewed(draft.id, true);
    } catch (err) {
      if (reviewedElsewhere(err)) return;
      setError(errorText(err, "Không chấp nhận được câu hỏi. Vui lòng thử lại."));
      setBusy(null);
    }
  };

  const reject = async () => {
    setBusy("reject");
    setError("");
    try {
      await rejectAiQuestion(draft.id);
      notify("Đã bỏ câu hỏi.");
      onReviewed(draft.id, false);
    } catch (err) {
      if (reviewedElsewhere(err)) return;
      setError(errorText(err, "Không bỏ được câu hỏi. Vui lòng thử lại."));
      setBusy(null);
    }
  };

  const setChoice = (index: number, patch: Partial<ChoiceDraft>) =>
    setEdit((e) => e && { ...e, choices: e.choices.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const markCorrect = (index: number) =>
    setEdit(
      (e) =>
        e && {
          ...e,
          choices: e.choices.map((c, i) =>
            e.questionType === "SINGLE" ? { ...c, isCorrect: i === index } : i === index ? { ...c, isCorrect: !c.isCorrect } : c,
          ),
        },
    );

  return (
    <li className={`rounded-xl border bg-white p-4 transition ${edit ? "border-blue-300 ring-4 ring-blue-50" : "border-slate-200 hover:border-slate-300"}`}>
      <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
        {edit ? (
          <div className="inline-flex rounded-full bg-slate-100 p-0.5">
            {(["SINGLE", "MULTIPLE"] as QuestionTypeKey[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() =>
                  setEdit((e) => {
                    if (!e || e.questionType === type) return e;
                    // Sang một đáp án: chỉ giữ lựa chọn đúng đầu tiên
                    const first = e.choices.findIndex((c) => c.isCorrect);
                    return {
                      ...e,
                      questionType: type,
                      choices: type === "SINGLE" ? e.choices.map((c, i) => ({ ...c, isCorrect: i === first })) : e.choices,
                    };
                  })
                }
                className={`rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold transition ${
                  view.questionType === type ? "bg-white text-[#0f6cbf] shadow-xs" : "text-slate-500"
                }`}
              >
                {type === "SINGLE" ? "Một đáp án" : "Nhiều đáp án"}
              </button>
            ))}
          </div>
        ) : (
          <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11.5px] font-semibold text-[#0f6cbf]">
            {view.questionType === "MULTIPLE" ? "Nhiều đáp án" : "Một đáp án"}
          </span>
        )}
      </div>

      {edit ? (
        <textarea
          value={edit.content}
          onChange={(e) => setEdit({ ...edit, content: e.target.value })}
          rows={2}
          maxLength={5000}
          aria-label="Nội dung câu hỏi"
          className="w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-[14px] font-semibold leading-relaxed text-slate-900 outline-none focus:border-[#0f6cbf] focus:ring-4 focus:ring-blue-100"
        />
      ) : (
        <p className="text-[14px] font-semibold leading-relaxed text-slate-900">{view.content}</p>
      )}

      <ul className="mt-3 grid gap-1.5 lg:grid-cols-2">
        {view.choices.map((choice, index) => (
          <li key={index} className="flex items-center gap-2">
            {edit ? (
              <>
                <button
                  type="button"
                  onClick={() => markCorrect(index)}
                  aria-label={choice.isCorrect ? "Đáp án đúng" : "Đánh dấu là đáp án đúng"}
                  aria-pressed={choice.isCorrect}
                  className={`grid h-6 w-6 shrink-0 place-items-center border-2 transition ${
                    edit.questionType === "SINGLE" ? "rounded-full" : "rounded-md"
                  } ${choice.isCorrect ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white hover:border-emerald-400"}`}
                >
                  {choice.isCorrect && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                </button>
                <input
                  value={choice.content}
                  onChange={(e) => setChoice(index, { content: e.target.value })}
                  maxLength={2000}
                  aria-label={`Lựa chọn ${index + 1}`}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-[13.5px] outline-none focus:border-[#0f6cbf] focus:ring-4 focus:ring-blue-100"
                />
                <button
                  type="button"
                  onClick={() => setEdit({ ...edit, choices: edit.choices.filter((_, i) => i !== index) })}
                  disabled={edit.choices.length <= 2}
                  aria-label={`Xóa lựa chọn ${index + 1}`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30 disabled:hover:bg-transparent"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            ) : (
              <div
                className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13.5px] ${
                  choice.isCorrect ? "bg-emerald-50 font-medium text-emerald-800 ring-1 ring-emerald-200" : "bg-slate-50 text-slate-700"
                }`}
              >
                <span
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                    choice.isCorrect ? "bg-emerald-500 text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"
                  }`}
                >
                  {choice.isCorrect ? <Check className="h-3 w-3" strokeWidth={3} /> : String.fromCharCode(65 + index)}
                </span>
                <span className="min-w-0 flex-1">{choice.content}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {edit && edit.choices.length < 6 && (
        <button
          type="button"
          onClick={() => setEdit({ ...edit, choices: [...edit.choices, { content: "", isCorrect: false }] })}
          className="mt-1.5 flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-[#0f6cbf] hover:bg-blue-50"
        >
          <Plus className="h-3.5 w-3.5" /> Thêm lựa chọn
        </button>
      )}

      <div className="mt-3 rounded-lg border border-amber-100 bg-amber-50/60 px-3 py-2.5">
        <p className="mb-1 flex items-center gap-1.5 text-[12px] font-semibold text-amber-800">
          <Lightbulb className="h-3.5 w-3.5" /> Giải thích đáp án
        </p>
        {edit ? (
          <textarea
            value={edit.explanation}
            onChange={(e) => setEdit({ ...edit, explanation: e.target.value })}
            rows={2}
            maxLength={1500}
            aria-label="Giải thích đáp án"
            className="w-full resize-y rounded-md border border-amber-200 bg-white px-2.5 py-1.5 text-[13px] leading-relaxed text-slate-700 outline-none focus:border-amber-400 focus:ring-4 focus:ring-amber-100"
          />
        ) : (
          <p className="text-[13px] leading-relaxed text-slate-700">{view.explanation}</p>
        )}
      </div>

      {(draft.objectives?.length ?? 0) > 0 && (
        <label className="mt-3 flex items-center gap-2 text-[12.5px] font-medium text-slate-500">
          <Target className="h-4 w-4 shrink-0 text-[#0f6cbf]" aria-hidden />
          <span className="shrink-0">Mục tiêu</span>
          <select
            value={objectiveId}
            onChange={(e) => setObjectiveId(e.target.value)}
            disabled={!!busy}
            className="h-9 min-w-0 flex-1 truncate rounded-lg border border-slate-300 bg-white px-2.5 text-[13px] text-slate-700 outline-none focus:border-[#0f6cbf]"
          >
            <option value="">Chưa gắn mục tiêu</option>
            {(draft.objectives ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {BLOOM_META[o.bloomLevel].label} · {o.content}
              </option>
            ))}
          </select>
        </label>
      )}

      {(error || problem) && <p role="alert" className="mt-2.5 text-[12.5px] font-medium text-rose-600">{error || problem}</p>}

      <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
        {edit ? (
          <button
            type="button"
            onClick={() => {
              setEdit(null);
              setError("");
            }}
            disabled={!!busy}
            className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" /> Hủy sửa
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={reject}
              disabled={!!busy}
              className="flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
            >
              {busy === "reject" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Bỏ
            </button>
            <button
              type="button"
              onClick={() => setEdit({ ...original, choices: original.choices.map((c) => ({ ...c })) })}
              disabled={!!busy}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <Pencil className="h-4 w-4" /> Sửa
            </button>
          </>
        )}
        <button
          type="button"
          onClick={accept}
          disabled={!!busy || !!problem}
          className="flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-[13px] font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CircleCheck className="h-4 w-4" />}
          {edit ? "Lưu & chấp nhận" : "Chấp nhận"}
        </button>
      </div>
    </li>
  );
}
