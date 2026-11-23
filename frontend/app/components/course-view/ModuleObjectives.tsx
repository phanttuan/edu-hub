"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Pencil, Plus, Sparkles, Target, Trash2, X } from "lucide-react";
import Modal from "@/app/teacher/components/Modal";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { saveModuleObjectives, suggestModuleObjectives } from "@/lib/api/learning-content-api";
import {
  BLOOM_LEVELS,
  BLOOM_META,
  MAX_OBJECTIVES_PER_MODULE,
  OBJECTIVE_MAX_LENGTH,
  OBJECTIVE_MIN_LENGTH,
  objectiveKey,
} from "@/lib/learning-objectives";
import type { BloomLevel, LearningObjectiveDto, ModuleDto } from "@/lib/types/learning-content";

function BloomBadge({ level }: { level: BloomLevel }) {
  const meta = BLOOM_META[level];
  return (
    <span
      title={meta.hint}
      // Cùng một chiều rộng cho mọi mức để các nhãn thẳng hàng, không cái to cái nhỏ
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
  notify,
}: {
  courseId: string;
  module: ModuleDto;
  /** Giáo viên phụ trách, khóa học chưa lưu trữ, đang ở chế độ chỉnh sửa */
  canEdit: boolean;
  onSaved: () => void | Promise<unknown>;
  notify: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const objectives = module.learningObjectives ?? [];

  if (!objectives.length && !canEdit) return null;

  return (
    <div className="mx-3 mt-3 mb-1 rounded-xl border border-blue-100 bg-blue-50/40 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[13px] font-bold text-slate-800">
          <Target className="h-4 w-4 text-[#0f6cbf]" aria-hidden />
          Mục tiêu học tập
          {objectives.length > 0 && <span className="font-medium text-slate-500">({objectives.length})</span>}
        </p>
        {canEdit && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-semibold text-[#0f6cbf] transition hover:bg-blue-100/70"
          >
            {objectives.length ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {objectives.length ? "Chỉnh sửa" : "Thêm mục tiêu"}
          </button>
        )}
      </div>

      {objectives.length > 0 ? (
        <>
        <p className="mt-1.5 text-[12.5px] text-slate-500">Sau khi học xong chủ đề này, học viên có thể:</p>
        <ol className="mt-1.5 space-y-1.5">
          {objectives.map((objective, index) => (
            <li key={objective.id} className="flex items-center gap-2.5 text-[13.5px] leading-relaxed text-slate-700">
              <span className="w-5 shrink-0 text-right font-semibold tabular-nums text-slate-400">{index + 1}.</span>
              <span className="min-w-0 flex-1">{objective.content}</span>
              <BloomBadge level={objective.bloomLevel} />
            </li>
          ))}
        </ol>
        </>
      ) : (
        <p className="mt-1.5 text-[12.5px] text-slate-500">
          Chưa có mục tiêu cho chủ đề này.
        </p>
      )}

      {open && (
        <ObjectivesEditor
          courseId={courseId}
          module={module}
          initial={objectives}
          onClose={() => setOpen(false)}
          onSaved={async () => {
            // Tải lại nội dung khóa học TRƯỚC khi đóng: nếu đóng trước, mở lại ngay sẽ nhận danh sách cũ
            // và lần lưu sau âm thầm xóa mục tiêu vừa thêm
            try {
              await onSaved();
            } finally {
              setOpen(false);
              notify("Đã lưu mục tiêu học tập");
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
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    initial.map((o) => ({ key: nextKey(), id: o.id, content: o.content, bloomLevel: o.bloomLevel })),
  );
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  // Chờ lâu (model ưu tiên đang chậm / đang chuyển model dự phòng) → nói rõ cho giáo viên thay vì im lặng
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!suggesting) return;
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [suggesting]);
  const [aiError, setAiError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const listEnd = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();

  const full = drafts.length >= MAX_OBJECTIVES_PER_MODULE;
  const takenKeys = useMemo(() => new Set(drafts.map((d) => objectiveKey(d.content))), [drafts]);
  const visibleSuggestions = suggestions.filter((s) => !takenKeys.has(objectiveKey(s.content)));

  /** Lỗi của từng dòng: quá ngắn hoặc trùng với dòng phía trên */
  const rowErrors = useMemo(() => {
    const seen = new Set<string>();
    return drafts.map((d) => {
      const text = d.content.trim();
      if (text.length < OBJECTIVE_MIN_LENGTH) return `Cần ít nhất ${OBJECTIVE_MIN_LENGTH} ký tự`;
      const key = objectiveKey(text);
      if (seen.has(key)) return "Trùng với mục tiêu phía trên";
      seen.add(key);
      return "";
    });
  }, [drafts]);

  const update = (key: string, patch: Partial<Draft>) =>
    setDrafts((list) =>
      list.map((d) =>
        d.key === key
          ? // Giáo viên sửa nội dung một gợi ý AI vẫn giữ nguồn gốc gợi ý để truy vết
            { ...d, ...patch }
          : d,
      ),
    );

  const addRow = (row?: Omit<Draft, "key">) => {
    if (full) return;
    setDrafts((list) => [...list, { key: nextKey(), content: "", bloomLevel: "UNDERSTAND", ...row }]);
    requestAnimationFrame(() => listEnd.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };

  const askAi = async () => {
    setSuggesting(true);
    setAiError("");
    try {
      const { suggestions: items, requestId } = await suggestModuleObjectives(courseId, module.id);
      if (!items.length) setAiError("AI không có gợi ý mới khác với các mục tiêu hiện có.");
      setSuggestions(items.map((item) => ({ ...item, requestId })));
    } catch (err) {
      setAiError((err as Error)?.message || "Không lấy được gợi ý. Vui lòng thử lại.");
    } finally {
      setSuggesting(false);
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

  /** Đã sửa gì so với danh sách đang lưu chưa — để không mất công soạn khi lỡ bấm ra ngoài hộp thoại */
  const dirty =
    drafts.length !== initial.length ||
    drafts.some((d, i) => d.id !== initial[i]?.id || d.content !== initial[i]?.content || d.bloomLevel !== initial[i]?.bloomLevel);
  const close = async () => {
    if (saving) return;
    if (dirty && !(await confirm({ title: "Bỏ các thay đổi?", message: "Những mục tiêu bạn vừa sửa chưa được lưu.", confirmText: "Bỏ thay đổi", tone: "warning" }))) return;
    onClose();
  };

  const save = async () => {
    setShowErrors(true);
    if (rowErrors.some(Boolean)) {
      setError("Hãy sửa các dòng được đánh dấu trước khi lưu.");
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
      setError((err as Error)?.message || "Không lưu được mục tiêu. Vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={close} title={`Mục tiêu học tập · ${module.title}`} widthClass="max-w-[760px]">
      <div className="max-h-[min(70vh,640px)] space-y-4 overflow-y-auto pr-1">
        <p className="text-[13px] leading-relaxed text-slate-500">
          Học xong chủ đề, học viên <b className="font-semibold text-slate-700">có thể làm được gì</b>? Mỗi mục tiêu bắt đầu bằng một động từ
          như giải thích, phân biệt, vận dụng.
        </p>

        {/* ===== Gợi ý bằng AI ===== */}
        <section className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
              <Sparkles className="h-4 w-4 text-[#0f6cbf]" aria-hidden />
              Gợi ý từ nội dung bài học
            </p>
            <button
              type="button"
              onClick={askAi}
              disabled={suggesting || saving || full}
              title={full ? "Chủ đề đã đủ số mục tiêu tối đa" : undefined}
              className="flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] text-white hover:bg-[#0c599e] px-3 py-1.5 text-[12.5px] font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60"
            >
              {suggesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {suggesting ? "Đang gợi ý…" : suggestions.length ? "Gợi ý lại" : "Gợi ý"}
            </button>
          </div>

          {suggesting && (
            <p className="mt-2 text-[12.5px] text-slate-600" role="status">
              {slow
                ? "Hơi lâu hơn thường lệ, vui lòng chờ thêm chút…"
                : "Đang đọc nội dung bài học…"}
            </p>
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
                      className="flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-semibold text-[#0f6cbf] transition hover:bg-blue-50 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> Thêm
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-[11.5px] text-slate-500">Đọc lại và chỉnh sửa trước khi lưu.</p>
                <button
                  type="button"
                  onClick={acceptAll}
                  disabled={full}
                  className="flex items-center gap-1 text-[12px] font-semibold text-[#0f6cbf] hover:underline disabled:opacity-40"
                >
                  <Check className="h-3.5 w-3.5" /> Thêm tất cả
                </button>
              </div>
            </>
          )}
        </section>

        {/* ===== Danh sách đang soạn ===== */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[13px] font-bold text-slate-800">
              Mục tiêu <span className="font-medium text-slate-400">{drafts.length}/{MAX_OBJECTIVES_PER_MODULE}</span>
            </p>
          </div>

          {drafts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-[13px] text-slate-400">
              Chưa có mục tiêu nào
            </div>
          ) : (
            <ol className="space-y-2">
              {drafts.map((d, index) => {
                const rowError = showErrors ? rowErrors[index] : "";
                return (
                  <li key={d.key}>
                    <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                    <span className="w-5 shrink-0 text-right text-[13px] font-semibold tabular-nums text-slate-400">{index + 1}.</span>
                      <textarea
                        style={{ flexBasis: "calc(100% - 28px)" }}
                        aria-label={`Nội dung mục tiêu ${index + 1}`}
                        value={d.content}
                        onChange={(e) => update(d.key, { content: e.target.value })}
                        rows={2}
                        maxLength={OBJECTIVE_MAX_LENGTH}
                        placeholder="Ví dụ: Vận dụng vòng lặp để duyệt và xử lý các phần tử của mảng"
                        aria-invalid={!!rowError}
                        className={`min-w-0 flex-1 resize-none rounded-lg border px-3 py-2 text-[13.5px] leading-relaxed outline-none transition focus:ring-4 ${
                          rowError
                            ? "border-rose-300 bg-rose-50/40 focus:border-rose-400 focus:ring-rose-100"
                            : "border-slate-200 focus:border-blue-400 focus:ring-blue-100"
                        }`}
                      />
                    <select
                      value={d.bloomLevel}
                      onChange={(e) => update(d.key, { bloomLevel: e.target.value as BloomLevel })}
                      aria-label="Mức nhận thức"
                      title={BLOOM_META[d.bloomLevel].hint}
                      className="h-10 w-[118px] shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[13px] outline-none focus:border-blue-400 focus:ring-4 focus:ring-blue-100"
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
                      aria-label={`Xóa mục tiêu ${index + 1}`}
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
            className="mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-[#0f6cbf] transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="h-4 w-4" /> Thêm mục tiêu
          </button>
        </section>
      </div>

      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[13px] text-rose-700">{error}</p>}

      <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-4">
        <button
          type="button"
          onClick={close}
          disabled={saving}
          className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-[13.5px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
        >
          <X className="h-4 w-4" /> Hủy
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] px-5 py-2 text-[13.5px] font-semibold text-white shadow-sm transition hover:bg-[#0c599e] disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {saving ? "Đang lưu…" : "Lưu mục tiêu"}
        </button>
      </div>
    </Modal>
  );
}
