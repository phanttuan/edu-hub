import type { PointBiserialLevel, ReliabilityLevel, ScoreBin } from "./types/quiz-analysis";

/**
 * NC-B18: hàm thuần cho phần thống kê đề (độ tin cậy, phân bố điểm, tương quan điểm–câu) — tách khỏi
 * QuizAnalysisView để kiểm thử. Màu dùng token giao diện (success / warning / danger / slate), không tô đậm.
 */

export type StatTone = "success" | "neutral" | "warning" | "danger";

/** Lớp màu nhãn theo sắc thái — nền nhạt + chữ đậm + viền mảnh, đọc được ở cả hai chế độ sáng */
export const STAT_TONE_CLASS: Record<StatTone, string> = {
  success: "bg-success-soft text-success ring-success/30",
  neutral: "bg-slate-50 text-slate-600 ring-slate-200",
  warning: "bg-warning-soft text-warning ring-warning/30",
  danger: "bg-danger-soft text-danger ring-danger/30",
};

export function reliabilityTone(level: ReliabilityLevel | null | undefined): StatTone {
  switch (level) {
    case "GOOD":
      return "success";
    case "ACCEPTABLE":
      return "neutral";
    case "LOW":
      return "warning";
    case "VERY_LOW":
      return "danger";
    default:
      return "neutral";
  }
}

export function pointBiserialTone(level: PointBiserialLevel | null | undefined): StatTone {
  switch (level) {
    case "GOOD":
      return "success";
    case "FAIR":
      return "neutral";
    case "POOR":
      return "warning";
    case "NEGATIVE":
      return "danger";
    default:
      return "neutral";
  }
}

/** Nhãn khoảng của một cột: "0–10%" (làm tròn tới số nguyên) */
export function binPercentLabel(bin: Pick<ScoreBin, "fromPercent" | "toPercent">): string {
  return `${Math.round(bin.fromPercent)}–${Math.round(bin.toPercent)}%`;
}

export interface HistogramBar extends ScoreBin {
  /** Chiều cao tương đối 0..1 so với cột cao nhất */
  ratio: number;
  /** Tỉ lệ học viên trong khoảng 0..1 so với tổng */
  share: number;
  label: string;
}

export interface Histogram {
  bars: HistogramBar[];
  /** Số học viên ở cột cao nhất (0 khi rỗng) */
  peak: number;
  total: number;
  /** Các mốc trục tung (số nguyên, tăng dần, gồm 0 và đỉnh trục) */
  ticks: number[];
}

/**
 * Chuẩn bị dữ liệu vẽ biểu đồ cột phân bố điểm: tỉ lệ chiều cao theo cột cao nhất, tỉ lệ học viên, nhãn khoảng
 * và các mốc trục tung "đẹp" (bước 1, 2, 5, 10…) để trục không bị lẻ.
 */
export function buildHistogram(bins: ScoreBin[] | null | undefined, maxTicks = 4): Histogram {
  const list = (bins ?? []).filter((b) => Number.isFinite(b.count) && b.count >= 0);
  const total = list.reduce((sum, b) => sum + b.count, 0);
  const peak = list.reduce((max, b) => Math.max(max, b.count), 0);
  const step = niceStep(peak, maxTicks);
  const top = peak === 0 ? 0 : Math.ceil(peak / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  const scale = top || 1;
  return {
    bars: list.map((b) => ({
      ...b,
      ratio: b.count / scale,
      share: total ? b.count / total : 0,
      label: binPercentLabel(b),
    })),
    peak,
    total,
    ticks: ticks.length ? ticks : [0],
  };
}

/** Bước trục số nguyên gọn (1, 2, 5 × 10^n) sao cho số mốc ≤ maxTicks */
export function niceStep(peak: number, maxTicks = 4): number {
  if (peak <= 0) return 1;
  const raw = peak / Math.max(1, maxTicks);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) {
    const step = Math.max(1, m * magnitude);
    if (step >= raw) return Math.round(step);
  }
  return Math.max(1, Math.round(10 * magnitude));
}
