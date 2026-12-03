import type { GradebookItemDto, GradebookMatrixResponse, GradebookStudentRowDto } from "@/lib/types/gradebook";

/**
 * Logic thuần của Sổ điểm giáo viên (NC-B12 / NC-C3) — tách khỏi component để kiểm thử không cần DOM:
 * điều hướng ô bằng bàn phím, kiểm tra điểm nhập, lọc / sắp xếp học viên, màu theo điểm.
 */

export type CategoryFilter = "ALL" | "ASSIGNMENT" | "QUIZ";

/** Vị trí một ô điểm trong lưới: chỉ số dòng (học viên đang hiển thị) × chỉ số cột (đầu điểm đang hiển thị) */
export interface CellPos {
  row: number;
  col: number;
}

export type CellMove = "up" | "down" | "left" | "right" | "next" | "prev" | "home" | "end";

/**
 * Ô kế tiếp theo một bước di chuyển; `null` khi đã ở mép (không có ô để đi tới).
 * - up/down/left/right: đứng yên ở mép (trả null).
 * - next/prev (Tab / Shift+Tab): hết dòng thì sang đầu dòng sau / cuối dòng trước như bảng tính; hết lưới → null
 *   (để Tab rời khỏi lưới như bình thường).
 */
export function nextCell(pos: CellPos, move: CellMove, rows: number, cols: number): CellPos | null {
  if (rows <= 0 || cols <= 0) return null;
  const { row, col } = pos;
  switch (move) {
    case "up":
      return row > 0 ? { row: row - 1, col } : null;
    case "down":
      return row < rows - 1 ? { row: row + 1, col } : null;
    case "left":
      return col > 0 ? { row, col: col - 1 } : null;
    case "right":
      return col < cols - 1 ? { row, col: col + 1 } : null;
    case "next":
      if (col < cols - 1) return { row, col: col + 1 };
      return row < rows - 1 ? { row: row + 1, col: 0 } : null;
    case "prev":
      if (col > 0) return { row, col: col - 1 };
      return row > 0 ? { row: row - 1, col: cols - 1 } : null;
    case "home":
      return col === 0 ? null : { row, col: 0 };
    case "end":
      return col === cols - 1 ? null : { row, col: cols - 1 };
  }
}

/** Giữ vị trí trong lưới khi số dòng / cột đổi (lọc, tìm kiếm, tải lại) */
export function clampCell(pos: CellPos | null, rows: number, cols: number): CellPos | null {
  if (!pos || rows <= 0 || cols <= 0) return null;
  return { row: Math.min(Math.max(0, pos.row), rows - 1), col: Math.min(Math.max(0, pos.col), cols - 1) };
}

/** Hành động bàn phím trong lưới — tách khỏi sự kiện DOM để kiểm thử */
export type GridKeyAction =
  | { type: "move"; move: CellMove; commit: boolean }
  | { type: "edit"; initial: string | null }
  | { type: "cancel" }
  | { type: "details" }
  | { type: "none" };

export interface GridKeyInput {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

/** Ký tự bắt đầu nhập điểm ngay khi đang chọn ô (gõ đè như bảng tính) */
export function isScoreChar(key: string): boolean {
  return /^[0-9.,]$/.test(key);
}

/**
 * Ánh xạ phím → hành động.
 * Đang sửa ô: Enter/↓ lưu và xuống, Shift+Enter/↑ lưu và lên, Tab/Shift+Tab lưu và sang cột, Esc hủy, Alt+Enter mở chi tiết.
 * Đang chọn ô: mũi tên / Home / End di chuyển, Enter hoặc F2 bắt đầu sửa, gõ số → sửa với ký tự đó, Alt+Enter mở chi tiết.
 */
export function gridKeyAction(e: GridKeyInput, editing: boolean): GridKeyAction {
  if (e.key === "Enter" && e.altKey) return { type: "details" };
  if (e.ctrlKey || e.metaKey || e.altKey) return { type: "none" };
  if (editing) {
    switch (e.key) {
      case "Enter":
        return { type: "move", move: e.shiftKey ? "up" : "down", commit: true };
      case "ArrowDown":
        return { type: "move", move: "down", commit: true };
      case "ArrowUp":
        return { type: "move", move: "up", commit: true };
      case "Tab":
        return { type: "move", move: e.shiftKey ? "prev" : "next", commit: true };
      case "Escape":
        return { type: "cancel" };
      default:
        return { type: "none" };
    }
  }
  switch (e.key) {
    case "ArrowDown":
      return { type: "move", move: "down", commit: false };
    case "ArrowUp":
      return { type: "move", move: "up", commit: false };
    case "ArrowLeft":
      return { type: "move", move: "left", commit: false };
    case "ArrowRight":
      return { type: "move", move: "right", commit: false };
    case "Home":
      return { type: "move", move: "home", commit: false };
    case "End":
      return { type: "move", move: "end", commit: false };
    case "Enter":
    case "F2":
      return { type: "edit", initial: null };
    default:
      return isScoreChar(e.key) ? { type: "edit", initial: e.key === "," ? "." : e.key } : { type: "none" };
  }
}

export type ScoreParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: "empty" | "invalid" | "range" };

/** Kiểm tra điểm nhập (chấp nhận dấu phẩy thập phân), làm tròn 2 chữ số như hộp sửa điểm */
export function parseScoreInput(raw: string, max: number): ScoreParseResult {
  const text = raw.trim().replace(",", ".");
  if (text === "") return { ok: false, reason: "empty" };
  // Number("") / Number(" ") = 0 và Number("1e1") = 10 — chỉ nhận dạng số thập phân thường
  if (!/^\d*\.?\d+$|^\d+\.$/.test(text)) return { ok: false, reason: "invalid" };
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return { ok: false, reason: "invalid" };
  if (parsed < 0 || parsed > max) return { ok: false, reason: "range" };
  return { ok: true, value: Math.round(parsed * 100) / 100 };
}

/** Điểm nhập có khác điểm đang có không (so theo giá trị số, "8.5" = "8.50") */
export function scoreChanged(original: string | null | undefined, value: number): boolean {
  if (original === null || original === undefined || original === "") return true;
  return Math.round(Number(original) * 100) !== Math.round(value * 100);
}

/** Lọc theo tên / email, chỉ học viên có bài chờ chấm, rồi sắp theo họ tên */
export function filterGradebookRows(
  rows: GradebookStudentRowDto[],
  opts: { search: string; pendingOnly: boolean; sortAsc: boolean; locale: string },
): GradebookStudentRowDto[] {
  const q = opts.search.trim().toLowerCase();
  const matched = rows.filter(
    (r) =>
      (!q || r.student.fullName.toLowerCase().includes(q) || r.student.email.toLowerCase().includes(q)) &&
      (!opts.pendingOnly || (r.pendingItemIds?.length ?? 0) > 0),
  );
  return matched.sort((a, b) => {
    const cmp = a.student.fullName.localeCompare(b.student.fullName, opts.locale);
    return opts.sortAsc ? cmp : -cmp;
  });
}

/** Cột đầu điểm đang hiển thị theo bộ lọc nhóm, theo đúng thứ tự trên bảng (bài tập trước, đề sau) */
export function visibleGradeColumns(items: GradebookItemDto[], filter: CategoryFilter) {
  const assignments = items.filter((i) => i.category === "ASSIGNMENT");
  const quizzes = items.filter((i) => i.category === "QUIZ");
  const showAssignments = assignments.length > 0 && (filter === "ALL" || filter === "ASSIGNMENT");
  const showQuizzes = quizzes.length > 0 && (filter === "ALL" || filter === "QUIZ");
  return {
    assignments,
    quizzes,
    showAssignments,
    showQuizzes,
    hasBoth: assignments.length > 0 && quizzes.length > 0,
    /** Cột điều hướng bằng bàn phím (chỉ ô điểm, bỏ cột trung bình / tổng kết) */
    navigable: [...(showAssignments ? assignments : []), ...(showQuizzes ? quizzes : [])],
  };
}

/** Trọng số hiển thị của nhóm: chỉ có một nhóm → nhóm đó chiếm 100% */
export function groupWeight(config: GradebookMatrixResponse["config"], cat: "ASSIGNMENT" | "QUIZ", hasBoth: boolean): number {
  const configured = Number(cat === "ASSIGNMENT" ? config.assignmentWeight : config.quizWeight);
  return hasBoth ? configured : configured > 0 ? 100 : 0;
}

/** Màu chữ theo điểm thang 10 */
export function scoreToneClass(scoreOn10: string | null | undefined): string {
  if (!scoreOn10) return "text-slate-500";
  const val = Number(scoreOn10);
  if (Number.isNaN(val)) return "text-slate-700";
  if (val >= 8) return "text-emerald-700"; // ≥ 4.5:1 trên trắng (emerald-600 chỉ 3.67:1)
  if (val >= 5) return "text-slate-800";
  return "text-danger";
}

/** Nhãn điểm tổng kết */
export function finalBadgeClass(scoreOn10: string | null | undefined): string {
  if (!scoreOn10) return "text-slate-500";
  const val = Number(scoreOn10);
  if (Number.isNaN(val)) return "bg-slate-100 text-slate-700";
  if (val >= 8) return "bg-success-soft text-emerald-700 border border-success/30";
  if (val >= 5) return "bg-brand-soft text-brand border border-brand/30";
  return "bg-danger-soft text-danger border border-danger/30";
}

/** Khóa ô điểm (đầu điểm × học viên) */
export const cellKey = (itemId: string, studentId: string) => `${itemId}:${studentId}`;
