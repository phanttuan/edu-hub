import type { BloomLevel } from "@/lib/types/learning-content";

/** Thang Bloom (bản sửa đổi) — nhãn tiếng Việt, mô tả ngắn và màu nhãn, từ thấp lên cao */
export const BLOOM_LEVELS: BloomLevel[] = ["REMEMBER", "UNDERSTAND", "APPLY", "ANALYZE", "EVALUATE", "CREATE"];

export const BLOOM_META: Record<BloomLevel, { label: string; hint: string; badge: string }> = {
  REMEMBER: { label: "Nhớ", hint: "Nhắc lại, liệt kê, nêu được", badge: "bg-slate-100 text-slate-700 ring-slate-200" },
  UNDERSTAND: { label: "Hiểu", hint: "Giải thích, mô tả, phân biệt", badge: "bg-sky-50 text-sky-700 ring-sky-200" },
  APPLY: { label: "Vận dụng", hint: "Áp dụng, thực hiện, giải bài", badge: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  ANALYZE: { label: "Phân tích", hint: "So sánh, phân loại, tìm nguyên nhân", badge: "bg-amber-50 text-amber-700 ring-amber-200" },
  EVALUATE: { label: "Đánh giá", hint: "Nhận xét, lựa chọn, bảo vệ quan điểm", badge: "bg-orange-50 text-orange-700 ring-orange-200" },
  CREATE: { label: "Sáng tạo", hint: "Thiết kế, xây dựng, đề xuất mới", badge: "bg-violet-50 text-violet-700 ring-violet-200" },
};

export const OBJECTIVE_MIN_LENGTH = 10;
export const OBJECTIVE_MAX_LENGTH = 300;
export const MAX_OBJECTIVES_PER_MODULE = 10;

/** Chuẩn hóa để so trùng — khớp với cách backend kiểm tra */
export const objectiveKey = (value: string) =>
  value.normalize("NFC").trim().replace(/\s+/g, " ").replace(/[.;:,!]+$/u, "").toLocaleLowerCase("vi");
