"use client";

import React, { useState } from "react";
import { AlertCircle, ChevronDown, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function Fieldset({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-slate-100 last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-6 py-4 text-left text-[16px] font-bold text-slate-900 hover:text-brand"
      >
        {open ? (
          <ChevronDown className="h-5 w-5 text-brand" aria-hidden />
        ) : (
          <ChevronRight className="h-5 w-5 text-brand" aria-hidden />
        )}
        {title}
      </button>
      {open && <div className="space-y-5 px-6 pb-6 sm:pl-[52px]">{children}</div>}
    </section>
  );
}

export function Field({
  label,
  required,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  /** Id của ô nhập chính — nối nhãn với ô (trình đọc màn hình đọc đúng tên ô, bấm nhãn đưa con trỏ vào ô) */
  htmlFor?: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="grid gap-2 lg:grid-cols-[200px_1fr] lg:gap-6">
      <label htmlFor={htmlFor} className="pt-2 text-[14px] font-medium text-slate-700">
        {label}
        {required && (
          <span className="ml-1 text-red-600" title={t("courseShell.forms.requiredTitle")}>
            *
          </span>
        )}
      </label>
      <div className="min-w-0">
        {children}
        {hint && !error && <p className="mt-1.5 text-[12.5px] text-slate-600">{hint}</p>}
        {error && (
          <p role="alert" className="mt-1.5 flex items-center gap-1 text-[12.5px] font-medium text-red-600">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden /> {error}
          </p>
        )}
      </div>
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  hint,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-2.5 text-[14px] text-slate-700 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand"
      />
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-[12.5px] text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}
