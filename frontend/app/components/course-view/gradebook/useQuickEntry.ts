"use client";

import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "@/components/ui/Toast";
import { updateCourseGrade } from "@/lib/api/gradebook-api";
import { useI18n } from "@/lib/i18n";
import type { GradebookItemDto, GradebookStudentRowDto, UpdateGradeResponse } from "@/lib/types/gradebook";
import { cellKey, clampCell, gridKeyAction, nextCell, parseScoreInput, scoreChanged, type CellMove, type CellPos } from "./gradebook-logic";

/** Ô đang chọn / đang sửa — giữ theo id (không theo chỉ số) để không lệch khi lọc / tải lại */
interface CellRef {
  studentId: string;
  itemId: string;
}

interface EditingState extends CellRef {
  draft: string;
  /** Chọn hết nội dung khi mở ô (Enter / F2 / bấm chuột); gõ số để bắt đầu thì giữ con trỏ cuối ô */
  selectAll: boolean;
}

export type CellStatus = { state: "saving" } | { state: "error"; message: string; draft: string };

export interface QuickEntryOptions {
  courseId: string;
  rows: GradebookStudentRowDto[];
  columns: GradebookItemDto[];
  canEdit: boolean;
  onSaved: (saved: UpdateGradeResponse) => void;
  /** Cuộn để dòng `row` vào vùng nhìn thấy (lưới ảo chỉ vẽ phần đang thấy) */
  reveal: (row: number) => void;
  openDetails: (item: GradebookItemDto, row: GradebookStudentRowDto) => void;
}

/**
 * NC-B12: nhập điểm nhanh bằng bàn phím trong Sổ điểm — chọn ô bằng mũi tên, gõ điểm, Enter/↓ lưu và xuống ô dưới,
 * Shift+Enter/↑ lên, Tab/Shift+Tab sang cột, Esc hủy. Lưu khi rời ô bằng đúng API sửa điểm của hộp chi tiết
 * (`PATCH …/gradebook/items/:item/students/:student`), cùng quy tắc kiểm tra (0 ≤ điểm ≤ thang, 2 chữ số thập phân).
 * Lưu lỗi → ô được đánh dấu đỏ (giữ giá trị đã gõ để sửa lại) và hiện thông báo.
 */
export function useQuickEntry({ courseId, rows, columns, canEdit, onSaved, reveal, openDetails }: QuickEntryOptions) {
  const { t } = useI18n();
  const [active, setActive] = useState<CellRef | null>(null);
  const [editing, setEditingState] = useState<EditingState | null>(null);
  /** Bản sao đồng bộ của `editing` cho sự kiện blur (blur có thể tới giữa lúc React đang gỡ ô nhập cũ) */
  const editingRef = useRef<EditingState | null>(null);
  const setEditing = (next: EditingState | null) => {
    editingRef.current = next;
    setEditingState(next);
  };
  const [status, setStatus] = useState<Record<string, CellStatus>>({});
  const [announcement, setAnnouncement] = useState("");
  /** Ô cần nhận tiêu điểm ở lần vẽ tới (có thể chưa được vẽ vì nằm ngoài vùng ảo) */
  const pendingFocus = useRef<string | null>(null);

  const rowIndex = (studentId: string) => rows.findIndex((r) => r.student.id === studentId);
  const colIndex = (itemId: string) => columns.findIndex((c) => c.id === itemId);

  const posOf = (ref: CellRef | null): CellPos | null => {
    if (!ref) return null;
    return clampCell({ row: Math.max(0, rowIndex(ref.studentId)), col: Math.max(0, colIndex(ref.itemId)) }, rows.length, columns.length);
  };
  const refAt = (pos: CellPos): CellRef | null => {
    const row = rows[pos.row];
    const col = columns[pos.col];
    return row && col ? { studentId: row.student.id, itemId: col.id } : null;
  };

  /** Ô nhận Tab khi vào lưới (roving tabindex): ô đang chọn, mặc định ô đầu tiên */
  const activePos = posOf(active) ?? (rows.length && columns.length ? { row: 0, col: 0 } : null);
  const activeKey = activePos ? (() => {
    const ref = refAt(activePos);
    return ref ? cellKey(ref.itemId, ref.studentId) : null;
  })() : null;

  const focusCell = (pos: CellPos) => {
    const ref = refAt(pos);
    if (!ref) return;
    setActive(ref);
    pendingFocus.current = cellKey(ref.itemId, ref.studentId);
    reveal(pos.row);
  };

  const currentScore = (ref: CellRef) => rows.find((r) => r.student.id === ref.studentId)?.grades[ref.itemId]?.score ?? "";

  const startEdit = (pos: CellPos, initial: string | null) => {
    if (!canEdit) return;
    const ref = refAt(pos);
    if (!ref) return;
    const key = cellKey(ref.itemId, ref.studentId);
    const failed = status[key];
    setActive(ref);
    setEditing({
      ...ref,
      draft: initial ?? (failed?.state === "error" ? failed.draft : currentScore(ref)),
      selectAll: initial === null,
    });
    pendingFocus.current = key;
    reveal(pos.row);
  };

  const setCellStatus = (key: string, next: CellStatus | null) =>
    setStatus((prev) => {
      if (!next) {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: next };
    });

  /** Lưu ô đang sửa. Trả false khi giá trị không hợp lệ (giữ người dùng ở lại ô để sửa). */
  const commit = (edit: EditingState): boolean => {
    const row = rows.find((r) => r.student.id === edit.studentId);
    const item = columns.find((c) => c.id === edit.itemId);
    if (!row || !item) return true;
    const key = cellKey(item.id, row.student.id);
    const original = row.grades[item.id]?.score ?? null;
    const max = Number(item.maxScore);
    const parsed = parseScoreInput(edit.draft, max);

    if (!parsed.ok && parsed.reason === "empty") {
      setCellStatus(key, null);
      // Xóa điểm cần xác nhận và lý do → làm ở hộp chi tiết, không xóa ngầm khi nhập nhanh
      if (original !== null) toast.info(t("gradebook.quickClearHint"));
      return true;
    }
    if (!parsed.ok) {
      const message = parsed.reason === "range" ? t("gradebook.errScoreRange", { max }) : t("gradebook.errInvalidScore");
      setCellStatus(key, { state: "error", message, draft: edit.draft });
      setAnnouncement(message);
      toast.error(message);
      return false;
    }
    if (!scoreChanged(original, parsed.value)) {
      setCellStatus(key, null);
      return true;
    }

    setCellStatus(key, { state: "saving" });
    setAnnouncement(t("gradebook.quickSaving"));
    updateCourseGrade(courseId, item.id, row.student.id, { score: parsed.value })
      .then((saved) => {
        setCellStatus(key, null);
        onSaved(saved);
        setAnnouncement(t("gradebook.quickSaved", { score: saved.score, max: saved.maxScore, name: row.student.fullName }));
        // Sửa tay điểm đề chấm tự động → báo rõ như hộp chi tiết (điểm tự động sẽ không đè lại)
        if (saved.overridden && item.category === "QUIZ" && row.grades[item.id]?.gradingMethod !== "MANUAL") {
          toast.info(t("gradebook.savedGradeToast", { score: saved.score, max: saved.maxScore, name: row.student.fullName }) + t("gradebook.overriddenSuffix"));
        }
      })
      .catch((err: unknown) => {
        const message = err instanceof Error && err.message ? err.message : t("gradebook.saveGradeFailed");
        setCellStatus(key, { state: "error", message, draft: edit.draft });
        setAnnouncement(t("gradebook.quickSaveFailed", { name: row.student.fullName }));
        toast.error(t("gradebook.quickSaveFailed", { name: row.student.fullName }), message);
      });
    return true;
  };

  const move = (from: CellPos, dir: CellMove, keepEditing: boolean): boolean => {
    const target = nextCell(from, dir, rows.length, columns.length);
    if (!target) return false;
    if (keepEditing) {
      startEdit(target, null);
    } else {
      focusCell(target);
    }
    return true;
  };

  /** Bàn phím trên ô (đang chọn) hoặc ô nhập (đang sửa) */
  const onKeyDown = (e: KeyboardEvent<HTMLElement>, pos: CellPos) => {
    const ref = refAt(pos);
    if (!ref) return;
    const isEditingHere = !!editing && editing.studentId === ref.studentId && editing.itemId === ref.itemId;
    const action = gridKeyAction(e, isEditingHere);

    switch (action.type) {
      case "none":
        return;
      case "details": {
        e.preventDefault();
        if (isEditingHere && editing) {
          if (!commit(editing)) return;
          setEditing(null);
        }
        const row = rows[pos.row];
        const item = columns[pos.col];
        if (row && item && canEdit) openDetails(item, row);
        return;
      }
      case "edit":
        if (!canEdit) return;
        e.preventDefault();
        startEdit(pos, action.initial);
        return;
      case "cancel":
        e.preventDefault();
        setEditing(null);
        focusCell(pos);
        return;
      case "move": {
        e.preventDefault();
        if (action.commit && isEditingHere && editing) {
          if (!commit(editing)) return;
          // Hết lưới theo hướng đó → thoát chế độ sửa, ở lại ô hiện tại
          if (!move(pos, action.move, true)) {
            setEditing(null);
            focusCell(pos);
          }
          return;
        }
        move(pos, action.move, false);
        return;
      }
    }
  };

  /** Rời ô nhập bằng chuột (bấm chỗ khác) → lưu như khi nhấn Enter */
  const onInputBlur = (ref: CellRef) => {
    // Ô đã được lưu / hủy bằng phím (đã chuyển sang ô khác) → không lưu lần nữa
    const cur = editingRef.current;
    if (!cur || cur.studentId !== ref.studentId || cur.itemId !== ref.itemId) return;
    commit(cur);
    setEditing(null);
  };

  const onDraftChange = (draft: string) => {
    const cur = editingRef.current;
    if (!cur) return;
    setEditing({ ...cur, draft, selectAll: false });
    setCellStatus(cellKey(cur.itemId, cur.studentId), null);
  };

  /** Bấm chuột vào ô: chọn ô và mở ô nhập */
  const onCellClick = (pos: CellPos) => {
    if (!canEdit) {
      focusCell(pos);
      return;
    }
    const ref = refAt(pos);
    if (!ref || (editing && editing.studentId === ref.studentId && editing.itemId === ref.itemId)) return;
    startEdit(pos, null);
  };

  const onCellFocus = (pos: CellPos) => {
    const ref = refAt(pos);
    if (ref && (ref.studentId !== active?.studentId || ref.itemId !== active?.itemId)) setActive(ref);
  };

  /** Gọi sau mỗi lần vẽ lưới: đặt tiêu điểm vào ô / ô nhập đang chờ (nếu đã được vẽ) */
  const flushFocus = useCallback((container: HTMLElement | null) => {
    const key = pendingFocus.current;
    if (!key || !container) return;
    const el = container.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`);
    if (!el) return;
    pendingFocus.current = null;
    if (document.activeElement !== el) el.focus({ preventScroll: false });
  }, []);

  return {
    activeKey,
    editing,
    status,
    announcement,
    onKeyDown,
    onInputBlur,
    onDraftChange,
    onCellClick,
    onCellFocus,
    flushFocus,
    /** Đóng ô đang sửa (vd. khi mở hộp chi tiết bằng chuột) mà không lưu */
    cancelEdit: () => setEditing(null),
  };
}
