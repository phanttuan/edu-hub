import { getIntlLocale } from "./i18n";

/**
 * NC-C6: một bộ hàm định dạng số / điểm / dung lượng tệp cho cả ứng dụng (theo ngôn ngữ đang chọn).
 * Ngày giờ nằm ở `lib/format-date.ts`.
 */

const FALLBACK = "—";

type NumberInput = number | string | null | undefined;

function toNumber(value: NumberInput): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Số có phân tách hàng nghìn theo ngôn ngữ: 12345.6 → "12.345,6" (vi) / "12,345.6" (en) */
export function formatNumber(value: NumberInput, options: Intl.NumberFormatOptions = { maximumFractionDigits: 2 }, fallback = FALLBACK): string {
  const n = toNumber(value);
  return n === null ? fallback : new Intl.NumberFormat(getIntlLocale(), options).format(n);
}

/**
 * Điểm: tối đa 2 chữ số thập phân, bỏ số 0 thừa (8.50 → "8.5", "10.00" → "10"). Dấu thập phân luôn là dấu chấm
 * như điểm nhập trong sổ điểm. Rỗng → `fallback`; chuỗi không phải số → giữ nguyên chuỗi.
 */
export function formatScore(score: NumberInput, fallback = FALLBACK): string {
  if (score === null || score === undefined || score === "") return fallback;
  const n = Number(score);
  return Number.isFinite(n) ? String(Number(n.toFixed(2))) : String(score);
}

/** "8.5/10" — điểm kèm thang điểm */
export function formatScoreOf(score: NumberInput, max: NumberInput, fallback = FALLBACK): string {
  const s = formatScore(score, "");
  if (!s) return fallback;
  const m = formatScore(max, "");
  return m ? `${s}/${m}` : s;
}

/** Tỉ lệ 0..1 → "85%" (tối đa `digits` chữ số thập phân) */
export function formatPercent(ratio: NumberInput, digits = 0, fallback = FALLBACK): string {
  const n = toNumber(ratio);
  if (n === null) return fallback;
  return new Intl.NumberFormat(getIntlLocale(), { style: "percent", maximumFractionDigits: digits }).format(n);
}

/** Dung lượng tệp: 1536 → "1.5 KB". Không xác định / ≤ 0 → chuỗi rỗng (ẩn khỏi giao diện) */
export function formatFileSize(bytes: NumberInput): string {
  const n = toNumber(bytes);
  if (n === null || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
