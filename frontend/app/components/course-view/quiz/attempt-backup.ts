/**
 * Bản sao lưu đáp án đang làm trong localStorage (theo lượt làm) — mất mạng / tải lại trang không mất bài.
 * Tách khỏi QuizAttemptRunner (NC-C3).
 */

export interface AnswerBackup {
  answers: Record<string, string[]>;
  changedAt: number | null;
}

export const backupKeyOf = (attemptId: string) => `quiz-answers:${attemptId}`;

export function readBackup(attemptId: string): AnswerBackup | null {
  try {
    const raw = window.localStorage.getItem(backupKeyOf(attemptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnswerBackup;
    return parsed && typeof parsed.answers === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function writeBackup(attemptId: string, backup: AnswerBackup | null) {
  try {
    if (!backup || Object.keys(backup.answers).length === 0) window.localStorage.removeItem(backupKeyOf(attemptId));
    else window.localStorage.setItem(backupKeyOf(attemptId), JSON.stringify(backup));
  } catch {}
}

export const sameChoices = (a: string[] | undefined, b: string[] | undefined) => {
  const x = [...(a ?? [])].sort().join(",");
  const y = [...(b ?? [])].sort().join(",");
  return x === y;
};
