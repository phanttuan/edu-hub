"use client";

import { useState, type ReactNode } from "react";
import { Eye, EyeOff, type LucideIcon } from "lucide-react";
import FieldError from "@/app/components/common/FieldError";
import { useI18n } from "@/lib/i18n";

const BASE_INPUT =
  "w-full rounded-xl py-2.5 pl-10 text-sm text-slate-800 transition-all placeholder:text-slate-400 focus:outline-none";
const OK_INPUT =
  "border border-slate-200 bg-slate-50/70 hover:bg-slate-50 focus:border-transparent focus:bg-white focus:ring-2 focus:ring-brand";
const ERR_INPUT = "border border-rose-300 bg-rose-50/30 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20";

/**
 * Một ô nhập của form đăng ký (nhãn + lỗi + biểu tượng; ô mật khẩu có nút hiện / ẩn) — tách từ trang đăng ký (NC-C3).
 * `aside` hiện cạnh nhãn khi không có lỗi (vd. thanh độ mạnh mật khẩu).
 */
export default function RegisterField({
  id,
  label,
  icon: Icon,
  value,
  onChange,
  error,
  placeholder,
  autoComplete,
  type = "text",
  aside,
}: {
  id: string;
  label: string;
  icon: LucideIcon;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  placeholder?: string;
  autoComplete?: string;
  type?: "text" | "email" | "password";
  aside?: ReactNode;
}) {
  const { t } = useI18n();
  const [reveal, setReveal] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="shrink-0 text-xs font-semibold uppercase tracking-wide text-slate-700">
          {label}
        </label>
        {error ? <FieldError message={error} /> : aside}
      </div>
      <div className="relative">
        <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
          <Icon className="h-4 w-4" aria-hidden />
        </div>
        <input
          id={id}
          type={isPassword && !reveal ? "password" : isPassword ? "text" : type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          aria-invalid={!!error}
          className={`${BASE_INPUT} ${isPassword ? "pr-10" : "pr-3.5"} ${error ? ERR_INPUT : OK_INPUT}`}
        />
        {isPassword && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setReveal((v) => !v)}
            className="absolute inset-y-0 right-0 flex cursor-pointer items-center pr-3.5 text-slate-400 hover:text-slate-600"
            aria-label={reveal ? t("common.hidePassword") : t("common.showPassword")}
          >
            {reveal ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
}
