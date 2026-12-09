"use client";

import { useI18n } from "@/lib/i18n";

/** Thanh độ mạnh mật khẩu (4 nấc) cạnh nhãn ô mật khẩu — tách từ trang đăng ký (NC-C3) */
export default function PasswordStrength({ password }: { password: string }) {
  const { t } = useI18n();
  if (!password) return null;
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  const levels = [
    { label: t("profile.strengthWeak"), color: "bg-rose-500" },
    { label: t("profile.strengthWeak"), color: "bg-rose-500" },
    { label: t("profile.strengthFair"), color: "bg-amber-500" },
    { label: t("profile.strengthGood"), color: "bg-brand" },
    { label: t("profile.strengthStrong"), color: "bg-emerald-500" },
  ];
  const shown = Math.max(1, score);
  const { label, color } = levels[score];
  return (
    <span className="flex items-center gap-1.5" title={t("register.strengthTooltip", { label })}>
      <span className="grid h-1.5 w-16 grid-cols-4 gap-0.5" aria-hidden>
        {[1, 2, 3, 4].map((step) => (
          <span key={step} className={`h-full rounded-full transition-colors ${step <= shown ? color : "bg-slate-200"}`} />
        ))}
      </span>
      <span className="text-[11px] font-medium text-slate-500">{label}</span>
    </span>
  );
}
