"use client";

import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import type { LucideIcon } from "lucide-react";
import { Loader2 } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "ai";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-brand text-brand-foreground shadow-sm hover:bg-brand-hover focus-visible:ring-brand/30",
  secondary: "border border-line bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-slate-200",
  danger: "bg-danger text-white shadow-sm hover:bg-danger-hover focus-visible:ring-danger/30",
  ghost: "text-slate-700 hover:bg-slate-100 focus-visible:ring-slate-200",
  // NC-C2: nút AI xanh đặc #0f6cbf như nút chính — không tím, không gradient
  ai: "bg-ai text-white shadow-sm hover:bg-ai-hover focus-visible:ring-ai/30",
};

const SIZE: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3 text-[13px]",
  md: "h-10 gap-2 px-4 text-[14px]",
  lg: "h-11 gap-2 px-5 text-[15px]",
};

const ICON_SIZE: Record<ButtonSize, string> = { sm: "h-3.5 w-3.5", md: "h-4 w-4", lg: "h-[18px] w-[18px]" };

/** Chuỗi class của nút — dùng cho `<Link>` cần trông như nút: `<Link className={buttonClass("secondary")}>` */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string): string {
  return cn(
    "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-control font-semibold transition",
    "focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-60",
    VARIANT[variant],
    SIZE[size],
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Đang xử lý: hiện vòng quay thay biểu tượng, khóa nút, báo `aria-busy` */
  loading?: boolean;
  /** Biểu tượng lucide đặt trước chữ */
  icon?: LucideIcon;
  /** Nội dung đặt sau chữ (vd. mũi tên) */
  trailing?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/**
 * Nút dùng chung (NC-C2). Mặc định `type="button"` để không vô tình gửi form.
 * Nút chỉ có biểu tượng phải có `aria-label`.
 *
 *   <Button onClick={save} loading={saving}>Lưu</Button>
 *   <Button variant="danger" icon={Trash2}>Xóa</Button>
 *   <Button variant="ai" icon={Sparkles}>Gợi ý bằng AI</Button>
 */
export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  icon: Icon,
  trailing,
  className,
  disabled,
  children,
  type = "button",
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {loading ? (
        <Loader2 className={cn("animate-spin", ICON_SIZE[size])} aria-hidden />
      ) : (
        Icon && <Icon className={ICON_SIZE[size]} aria-hidden />
      )}
      {children}
      {trailing}
    </button>
  );
}
