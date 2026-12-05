"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Clock, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "@/components/ui/Toast";
import { saveAuthSession } from "@/lib/auth";
import { formatCountdown } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";
const OTP_LENGTH = 6;

/**
 * Bước 2 của đăng ký: nhập mã OTP 6 số gửi qua email, đếm ngược hạn mã và thời gian chờ gửi lại.
 * Tách từ trang đăng ký (NC-C3) — trạng thái OTP sống trong bước này, quay lại bước 1 là bỏ.
 */
export default function RegisterOtpStep({
  email,
  fullName,
  initialCooldown,
  initialExpiry,
  onBack,
  onVerified,
}: {
  email: string;
  fullName: string;
  initialCooldown: number;
  initialExpiry: number;
  onBack: () => void;
  onVerified: () => void;
}) {
  const { t } = useI18n();
  const [otpDigits, setOtpDigits] = useState<string[]>(() => Array(OTP_LENGTH).fill(""));
  const [otpError, setOtpError] = useState<string | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(initialCooldown);
  const [expirySeconds, setExpirySeconds] = useState(initialExpiry);
  const [isResending, setIsResending] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const normalizedEmail = email.trim().toLowerCase();

  useEffect(() => {
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      setExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    const focus = setTimeout(() => inputRefs.current[0]?.focus(), 200);
    return () => {
      clearInterval(timer);
      clearTimeout(focus);
    };
  }, []);

  const handleDigitChange = (index: number, val: string) => {
    setOtpError(null);
    if (val.length > 1) {
      const pasted = val.replace(/\D/g, "").slice(0, OTP_LENGTH);
      if (pasted) {
        setOtpDigits(Array.from({ length: OTP_LENGTH }, (_, i) => pasted[i] || ""));
        inputRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
        return;
      }
    }
    const singleDigit = val.replace(/\D/g, "").slice(-1);
    setOtpDigits((digits) => digits.map((d, i) => (i === index ? singleDigit : d)));
    if (singleDigit && index < OTP_LENGTH - 1) inputRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !otpDigits[index] && index > 0) inputRefs.current[index - 1]?.focus();
  };

  const verify = async () => {
    const code = otpDigits.join("");
    if (code.length !== OTP_LENGTH) {
      setOtpError(t("register.otpIncomplete"));
      return;
    }
    if (expirySeconds === 0) {
      setOtpError(t("register.otpExpired"));
      return;
    }
    setIsVerifying(true);
    setOtpError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: normalizedEmail, otp: code }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const msg = result.message || t("register.otpInvalid");
        setOtpError(msg);
        toast.error(t("register.otpFailedTitle"), msg);
        return;
      }
      saveAuthSession(result.data?.tokens, result.data?.user);
      toast.registerSuccess(fullName);
      onVerified();
    } catch {
      const networkError = t("register.otpNetworkError");
      setOtpError(networkError);
      toast.error(t("login.connectionErrorTitle"), networkError);
    } finally {
      setIsVerifying(false);
    }
  };

  const resend = async () => {
    if (resendCooldown > 0 || isResending) return;
    setIsResending(true);
    setOtpError(null);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/resend-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        const msg = result.message || t("register.resendFailed");
        setOtpError(msg);
        toast.error(t("register.resendErrorTitle"), msg);
        return;
      }
      setResendCooldown(result.data?.cooldownSeconds || 60);
      toast.success(t("register.resendSuccessTitle"), t("register.resendSuccessMsg"));
    } catch {
      const err = t("register.resendNetworkError");
      setOtpError(err);
      toast.error(t("register.resendErrorTitle"), err);
    } finally {
      setIsResending(false);
    }
  };

  return (
    <div className="mx-auto max-w-[480px] animate-fadeIn space-y-4 py-1">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-slate-800"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        <span>{t("register.back")}</span>
      </button>

      <div className="space-y-1.5 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
          <ShieldCheck className="h-6 w-6" aria-hidden />
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-slate-900">{t("register.verifyHeading")}</h2>
        <p className="mx-auto max-w-sm text-xs leading-relaxed text-slate-600 sm:text-sm">
          {t("register.verifyDescPrefix")}
          {/* Email xuống dòng riêng, chỉ ngắt giữa chữ khi quá dài (break-all cũ làm rớt "m" của ".com") */}
          <strong className="block break-words text-slate-900">{email}</strong>
        </p>
      </div>

      {otpError && (
        <div
          role="alert"
          className="flex animate-fadeIn items-start gap-2 rounded-xl border border-rose-200 bg-danger-soft p-3 text-xs text-rose-700 sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden />
          <div className="leading-relaxed">{otpError}</div>
        </div>
      )}

      <div className="space-y-2.5">
        <div className="flex items-center justify-center gap-2 sm:gap-3" role="group" aria-label={t("register.verifyHeading")}>
          {otpDigits.map((digit, index) => (
            <input
              key={index}
              ref={(el) => {
                inputRefs.current[index] = el;
              }}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              aria-label={`${index + 1}/${OTP_LENGTH}`}
              maxLength={OTP_LENGTH}
              value={digit}
              onChange={(e) => handleDigitChange(index, e.target.value)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              className={`h-13 w-11 rounded-xl border text-center text-xl font-extrabold transition-all focus:outline-none sm:h-14 sm:w-12 sm:text-2xl ${
                otpError
                  ? "border-rose-300 bg-rose-50/20 text-rose-900 focus:ring-2 focus:ring-rose-400"
                  : digit
                    ? "border-brand bg-brand-soft/40 text-brand-hover ring-2 ring-brand/20"
                    : "border-slate-200 bg-slate-50 text-slate-900 focus:border-transparent focus:bg-white focus:ring-2 focus:ring-brand"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden />
          <span>
            {t("register.otpValidFor")}{" "}
            <strong className={expirySeconds < 60 ? "text-rose-600" : "text-brand"}>{formatCountdown(expirySeconds * 1000)}</strong>
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={() => void verify()}
        disabled={isVerifying || otpDigits.join("").length !== OTP_LENGTH || expirySeconds === 0}
        className="flex w-full cursor-pointer items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand/25 transition-all duration-200 hover:bg-brand-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 sm:py-3 sm:text-base"
      >
        {isVerifying ? (
          <>
            <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
            <span>{t("register.verifying")}</span>
          </>
        ) : (
          <span>{t("register.verifyBtn")}</span>
        )}
      </button>

      <div className="flex items-center justify-center gap-1 pt-1 text-center text-xs text-slate-600">
        <span>{t("register.noCodeYet")}</span>
        {resendCooldown > 0 ? (
          <span className="font-medium text-slate-500">{t("register.resendIn", { seconds: resendCooldown })}</span>
        ) : (
          <button
            type="button"
            onClick={() => void resend()}
            disabled={isResending}
            className="flex cursor-pointer items-center gap-1 font-semibold text-brand hover:text-brand-hover hover:underline disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isResending ? "animate-spin" : ""}`} aria-hidden />
            <span>{isResending ? t("register.sending") : t("register.resendBtn")}</span>
          </button>
        )}
      </div>

      <p className="pt-1 text-center text-[11px] leading-relaxed text-slate-500 text-balance">{t("register.spamHint")}</p>
    </div>
  );
}
