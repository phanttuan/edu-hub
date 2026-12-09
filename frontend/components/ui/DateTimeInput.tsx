"use client";

import { useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { CalendarDays, Clock } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "./cn";

export type DateTimeInputType = "date" | "datetime-local" | "time";

export interface DateTimeInputProps {
  /** Cùng định dạng giá trị với input gốc: `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`, `HH:mm`; chuỗi rỗng = chưa chọn */
  value: string;
  /** Chỉ gọi khi ô đã đủ và hợp lệ, hoặc khi người dùng xóa trắng (`""`) */
  onChange: (value: string) => void;
  type?: DateTimeInputType;
  /** Lớp của ô nhập (giữ nguyên lớp của `<input>` cũ); lớp lề / độ rộng tự chuyển ra khung bọc */
  className?: string;
  id?: string;
  name?: string;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

const SPEC: Record<DateTimeInputType, { digits: number; placeholder: string }> = {
  date: { digits: 8, placeholder: "dd/mm/yyyy" },
  "datetime-local": { digits: 12, placeholder: "dd/mm/yyyy hh:mm" },
  time: { digits: 4, placeholder: "hh:mm" },
};

const pad = (n: string) => n.padStart(2, "0");

/** Giá trị máy (`2026-12-05T14:30`) → chữ hiển thị (`05/12/2026 14:30`) */
export function formatDateTimeText(value: string, type: DateTimeInputType): string {
  if (!value) return "";
  if (type === "time") {
    const m = /^(\d{2}):(\d{2})/.exec(value);
    return m ? `${m[1]}:${m[2]}` : "";
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  if (!m) return "";
  const date = `${m[3]}/${m[2]}/${m[1]}`;
  if (type === "date") return date;
  return `${date} ${m[4] ?? "00"}:${m[5] ?? "00"}`;
}

/** Chèn dấu phân cách theo số chữ số đã gõ: `0512202614` → `05/12/2026 14` */
function maskDigits(digits: string, type: DateTimeInputType): string {
  if (type === "time") return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i === 2 || i === 4) out += "/";
    else if (i === 8) out += " ";
    else if (i === 10) out += ":";
    out += digits[i];
  }
  return out;
}

function validTime(h: string, m: string) {
  return Number(h) <= 23 && Number(m) <= 59;
}

function validDate(d: string, mo: string, y: string) {
  const day = Number(d);
  const month = Number(mo);
  const year = Number(y);
  if (year < 1000 || month < 1 || month > 12 || day < 1) return false;
  // Ngày 0 của tháng sau = ngày cuối của tháng này (tính theo UTC nên không phụ thuộc múi giờ máy)
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Chữ đã gõ → giá trị máy; `null` khi chưa đủ hoặc không hợp lệ */
export function parseDateTimeText(text: string, type: DateTimeInputType): string | null {
  const digits = text.replace(/\D/g, "");
  if (digits.length !== SPEC[type].digits) return null;
  if (type === "time") {
    const [h, m] = [digits.slice(0, 2), digits.slice(2, 4)];
    return validTime(h, m) ? `${h}:${m}` : null;
  }
  const [d, mo, y] = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 8)];
  if (!validDate(d, mo, y)) return null;
  const date = `${y}-${pad(mo)}-${pad(d)}`;
  if (type === "date") return date;
  const [h, m] = [digits.slice(8, 10), digits.slice(10, 12)];
  return validTime(h, m) ? `${date}T${h}:${m}` : null;
}

/** Lớp lề / độ rộng / co giãn thuộc về khung bọc, phần còn lại giữ trên ô nhập */
const WRAPPER_CLASS = /^(?:-?m[trblxyse]?-|w-|min-w-|max-w-|flex-|grow|shrink|basis-|self-|col-|row-)/;

function splitClassName(className = "") {
  const wrapper: string[] = [];
  const input: string[] = [];
  for (const cls of className.split(/\s+/).filter(Boolean)) {
    const bare = cls.slice(cls.lastIndexOf(":") + 1);
    (WRAPPER_CLASS.test(bare) ? wrapper : input).push(cls);
  }
  return { wrapper: wrapper.join(" "), input: input.join(" ") };
}

/**
 * Ô ngày / ngày giờ / giờ hiển thị thống nhất `dd/mm/yyyy` và giờ 24h `HH:mm`, không phụ thuộc ngôn ngữ của
 * trình duyệt (input gốc hiện `mm/dd/yyyy` và giờ AM/PM trên máy cài tiếng Anh). Gõ trực tiếp (tự chèn dấu
 * `/`, `:`) hoặc bấm biểu tượng để mở bộ chọn gốc của trình duyệt.
 */
export function DateTimeInput({
  value,
  onChange,
  type = "date",
  className,
  id,
  name,
  min,
  max,
  required,
  disabled,
  ...aria
}: DateTimeInputProps) {
  const { t } = useI18n();
  const textRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const caretRef = useRef<number | null>(null);
  const [text, setText] = useState(() => formatDateTimeText(value, type));
  // Giá trị đổi từ bên ngoài (bộ chọn, đặt lại biểu mẫu…) → hiện lại theo giá trị mới
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== syncedValue) {
    setSyncedValue(value);
    if (parseDateTimeText(text, type) !== value) setText(formatDateTimeText(value, type));
  }

  // Giữ con trỏ đúng chỗ khi sửa giữa chuỗi (chèn dấu phân cách làm React đẩy con trỏ về cuối)
  useLayoutEffect(() => {
    const caret = caretRef.current;
    if (caret === null || !textRef.current) return;
    caretRef.current = null;
    textRef.current.setSelectionRange(caret, caret);
  }, [text]);

  const handleText = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const digitsBeforeCaret = raw.slice(0, e.target.selectionStart ?? raw.length).replace(/\D/g, "").length;
    const digits = raw.replace(/\D/g, "").slice(0, SPEC[type].digits);
    const next = maskDigits(digits, type);
    // Vị trí ngay sau chữ số thứ `digitsBeforeCaret` trong chuỗi mới
    let caret = 0;
    for (let seen = 0; caret < next.length && seen < digitsBeforeCaret; caret++) {
      if (/\d/.test(next[caret])) seen++;
    }
    caretRef.current = caret;
    setText(next);
    if (!digits) {
      if (value) onChange("");
      return;
    }
    const parsed = parseDateTimeText(next, type);
    if (parsed !== null && parsed !== value) onChange(parsed);
  };

  // Rời ô khi chưa gõ xong / sai ngày → trả về giá trị hợp lệ gần nhất
  const handleBlur = () => {
    if (text && parseDateTimeText(text, type) === null) setText(formatDateTimeText(value, type));
  };

  const openPicker = () => {
    const picker = pickerRef.current;
    if (!picker || disabled) return;
    try {
      picker.showPicker();
    } catch {
      // Trình duyệt cũ không có showPicker → vẫn gõ tay được
      textRef.current?.focus();
    }
  };

  const { wrapper, input } = splitClassName(className);
  const Icon = type === "time" ? Clock : CalendarDays;
  const pickLabel =
    type === "time" ? t("common.pickTime") : type === "date" ? t("common.pickDate") : t("common.pickDateTime");

  return (
    <span className={cn("relative inline-flex min-w-0 items-stretch", wrapper)}>
      <input
        ref={textRef}
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        placeholder={SPEC[type].placeholder}
        value={text}
        onChange={handleText}
        onBlur={handleBlur}
        required={required}
        disabled={disabled}
        {...aria}
        className={cn(input, "w-full min-w-0 pr-9 tabular-nums placeholder:text-slate-400")}
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-label={pickLabel}
        title={pickLabel}
        className="absolute inset-y-0 right-0 grid w-9 cursor-pointer place-items-center rounded-r-lg text-slate-400 transition hover:text-brand focus-visible:text-brand focus-visible:outline-none disabled:cursor-not-allowed disabled:hover:text-slate-400"
      >
        <Icon className="h-4 w-4" aria-hidden />
      </button>
      {/* Input gốc ẩn chỉ để mở bộ chọn của trình duyệt (neo ngay dưới ô) */}
      <input
        ref={pickerRef}
        type={type}
        tabIndex={-1}
        aria-hidden
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value;
          setText(formatDateTimeText(next, type));
          if (next !== value) onChange(next);
        }}
        className="pointer-events-none absolute bottom-0 left-0 h-px w-full opacity-0"
      />
    </span>
  );
}
