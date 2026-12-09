"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { adminFieldLabelClass } from "./admin-shared";

export default function AdminSelect({
  label,
  value,
  options,
  onChange,
  disabled = false,
  variant = "form",
  className = "",
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  /** `toolbar`: ô chọn gọn (cao 40px) trong hàng bộ lọc của thẻ danh sách — nhãn chỉ dành cho trình đọc màn hình */
  variant?: "form" | "toolbar";
  className?: string;
}) {
  const toolbar = variant === "toolbar";
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const selected =
      list.current?.querySelector<HTMLButtonElement>(
        '[aria-selected="true"]',
      ) ?? list.current?.querySelector<HTMLButtonElement>('[role="option"]');
    selected?.focus();
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div ref={root} className={`relative min-w-[140px] ${className || "flex-1 sm:flex-none"}`}>
      <span
        id={`${id}-label`}
        className={toolbar ? "sr-only" : adminFieldLabelClass}
      >
        {label}
      </span>
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={
          toolbar
            ? `flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-left text-[13px] font-semibold text-slate-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/20 disabled:opacity-50 ${open ? "border-brand" : "border-slate-300 hover:border-slate-400 focus-visible:border-brand"}`
            : `flex min-h-11 w-full items-center justify-between gap-5 rounded-xl border bg-white px-3.5 py-2.5 text-left text-sm font-medium shadow-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 ${open ? "border-brand/60 ring-4 ring-brand-soft" : "border-slate-200 hover:border-brand/40"}`
        }
      >
        <span id={`${id}-value`} className="min-w-0 truncate whitespace-nowrap">
          {options.find((option) => option.value === value)?.label ?? value}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div
          ref={list}
          id={id}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={`${id}-label`}
          className="absolute left-0 right-0 top-full z-[160] mt-2 max-h-60 min-w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10"
          onKeyDown={(event) => {
            const buttons = Array.from(
              list.current?.querySelectorAll<HTMLButtonElement>(
                '[role="option"]',
              ) ?? [],
            );
            const index = buttons.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
              event.preventDefault();
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? buttons.length - 1
                    : (index +
                        (event.key === "ArrowDown" ? 1 : -1) +
                        buttons.length) %
                      buttons.length;
              buttons[next]?.focus();
            } else if (event.key === "Escape" || event.key === "Tab") {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              trigger.current?.focus();
            }
          }}
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={option.value === value}
              onClick={() => {
                onChange(option.value);
                setOpen(false);
                trigger.current?.focus();
              }}
              className={`flex w-full items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-left text-sm outline-none transition focus:bg-brand-soft ${option.value === value ? "bg-brand-soft font-semibold text-brand" : "text-slate-600 hover:bg-slate-50"}`}
            >
              {option.label}
              {option.value === value && <Check className="h-4 w-4 shrink-0" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
