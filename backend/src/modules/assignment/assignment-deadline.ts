/**
 * Hạn nộp hiệu lực của một học viên (CS-04, CS-15): hạn chung của bài tập, hoặc hạn riêng
 * (AssignmentOverride) nếu giáo viên đã gia hạn cho học viên đó.
 * - Hạn chót nhận bài trễ (cut-off) chỉ có nghĩa khi bài tập cho nộp trễ.
 * - Gia hạn riêng vượt quá hạn chót chung → hạn chót của học viên đó lùi theo (không bao giờ < hạn nộp).
 */
export interface EffectiveDeadline {
  dueAt: Date;
  cutoffAt: Date | null;
  hasOverride: boolean;
}

/** Khoảng thời gian theo hạn riêng nếu có, dùng chung cho lịch và bộ đếm trên trang tổng quan. */
export function deadlineInRange(range: { gte?: Date; lte?: Date }, studentId?: bigint) {
  if (studentId === undefined) return { dueAt: range };
  return {
    OR: [
      { overrides: { some: { studentId, dueAt: range } } },
      { dueAt: range, overrides: { none: { studentId, dueAt: { not: null } } } },
    ],
  };
}

export function effectiveDeadline(
  assignment: { dueAt: Date; cutoffAt?: Date | null; allowLateSubmission?: boolean | null },
  override?: { dueAt: Date | null; cutoffAt: Date | null } | null,
): EffectiveDeadline {
  const dueAt = override?.dueAt ?? assignment.dueAt;
  let cutoffAt = override?.cutoffAt ?? assignment.cutoffAt ?? null;
  if (cutoffAt && cutoffAt < dueAt) cutoffAt = dueAt;
  return {
    dueAt,
    cutoffAt: assignment.allowLateSubmission ? cutoffAt : null,
    hasOverride: Boolean(override && (override.dueAt || override.cutoffAt)),
  };
}
