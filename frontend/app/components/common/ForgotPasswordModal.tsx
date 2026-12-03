"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, MailCheck, X } from "lucide-react";
import { toast } from "./Toast";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { useI18n } from "@/lib/i18n";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,64}$/;
const RESEND_COOLDOWN_SECONDS = 60;

type Step = "email" | "reset" | "done";

interface ApiResult {
  success?: boolean;
  message?: string;
  errors?: Record<string, string>;
}

async function postJson(path: string, body: unknown): Promise<{ ok: boolean; result: ApiResult }> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => ({}))) as ApiResult;
  return { ok: response.ok && result.success !== false, result };
}

const firstError = (result: ApiResult, fallback: string) =>
  (result.errors && Object.values(result.errors)[0]) || result.message || fallback;

export function ForgotPasswordModal({
  initialEmail,
  onClose,
  onDone,
}: {
  initialEmail?: string;
  onClose: () => void;
  onDone?: (email: string) => void;
}) {
  const { t } = useI18n();
  const dialogRef = useDialogFocus<HTMLDivElement>();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(initialEmail ?? "");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [loading, onClose]);

  const requestCode = async () => {
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError(t("forgotPassword.invalidEmail"));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { ok, result } = await postJson("/auth/forgot-password", { email: trimmed });
      if (!ok) {
        setError(firstError(result, t("forgotPassword.sendFailed")));
        return;
      }
      setStep("reset");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success(t("forgotPassword.requestSentTitle"), result.message || t("forgotPassword.requestSentMsg"));
    } catch {
      setError(t("errors.networkUnreachable"));
    } finally {
      setLoading(false);
    }
  };

  const submitReset = async () => {
    if (!/^\d{6}$/.test(otp.trim())) {
      setError(t("forgotPassword.invalidOtp"));
      return;
    }
    if (!PASSWORD_RULE.test(newPassword)) {
      setError(t("forgotPassword.passwordRule"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("forgotPassword.passwordMismatch"));
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { ok, result } = await postJson("/auth/reset-password", {
        email: email.trim(),
        otp: otp.trim(),
        newPassword,
      });
      if (!ok) {
        setError(firstError(result, t("forgotPassword.resetFailed")));
        return;
      }
      setStep("done");
      toast.success(t("forgotPassword.titleDone"), t("forgotPassword.resetSuccessMsg"));
    } catch {
      setError(t("errors.networkUnreachable"));
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    "w-full px-4 py-3 text-[15px] bg-slate-50 border border-slate-200 rounded-xl placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand focus:bg-white transition";

  return (
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <button
        type="button"
        aria-label={t("common.close")}
        tabIndex={-1}
        onClick={() => !loading && onClose()}
        className="fixed inset-0 cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="forgot-password-title"
        className="my-auto w-full max-w-[460px] bg-white rounded-3xl p-6 sm:p-9 shadow-2xl border border-slate-100 relative"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label={t("common.close")}
          className="absolute top-5 right-5 p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {step === "done" ? (
          <div className="text-center py-3 space-y-5">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/60 mx-auto flex items-center justify-center">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div className="space-y-2">
              <h3 id="forgot-password-title" className="text-[22px] font-extrabold tracking-tight text-slate-900">
                {t("forgotPassword.titleDone")}
              </h3>
              <p className="text-[14.5px] text-slate-500 leading-relaxed max-w-[340px] mx-auto">
                {t("forgotPassword.descDone")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onDone?.(email.trim());
                onClose();
              }}
              className="w-full py-3 text-[15px] font-semibold rounded-xl bg-brand text-white shadow-md shadow-brand/25 hover:bg-brand-hover cursor-pointer transition"
            >
              {t("forgotPassword.loginNow")}
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void (step === "email" ? requestCode() : submitReset());
            }}
            className="space-y-5"
            noValidate
          >
            <div className="w-16 h-16 rounded-full bg-brand-soft text-brand ring-8 ring-blue-50/60 mx-auto flex items-center justify-center">
              {step === "email" ? <KeyRound className="w-7 h-7" /> : <MailCheck className="w-7 h-7" />}
            </div>
            <div className="space-y-2 text-center">
              <h3 id="forgot-password-title" className="text-[22px] font-extrabold tracking-tight text-slate-900">
                {step === "email" ? t("forgotPassword.titleEmail") : t("forgotPassword.titleReset")}
              </h3>
              <p className="text-[14.5px] text-slate-500 leading-relaxed max-w-[360px] mx-auto">
                {step === "email" ? (
                  t("forgotPassword.descEmail")
                ) : (
                  <>
                    {t("forgotPassword.descResetPrefix")}
                    <span className="font-semibold text-slate-700">{email.trim()}</span>
                    {t("forgotPassword.descResetSuffix")}
                  </>
                )}
              </p>
            </div>

            {step === "email" ? (
              <div className="space-y-2">
                <label htmlFor="forgot-email" className="block text-[12.5px] font-semibold text-slate-700 uppercase tracking-wide">
                  {t("forgotPassword.emailLabel")}
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  // eslint-disable-next-line jsx-a11y/no-autofocus -- ô đầu tiên của hộp thoại / khung nổi vừa mở: đặt tiêu điểm sẵn là chủ ý
                  autoFocus
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className={inputClass}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="forgot-otp" className="block text-[12.5px] font-semibold text-slate-700 uppercase tracking-wide">
                    {t("forgotPassword.otpLabel")}
                  </label>
                  <input
                    id="forgot-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    // eslint-disable-next-line jsx-a11y/no-autofocus -- ô đầu tiên của hộp thoại / khung nổi vừa mở: đặt tiêu điểm sẵn là chủ ý
                    autoFocus
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="••••••"
                    className={`${inputClass} text-center !text-[22px] !py-2.5 tracking-[0.5em] font-bold text-slate-900 placeholder:font-semibold placeholder:text-slate-300`}
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="forgot-new-password" className="block text-[12.5px] font-semibold text-slate-700 uppercase tracking-wide">
                    {t("forgotPassword.newPasswordLabel")}
                  </label>
                  <div className="relative">
                    <input
                      id="forgot-new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={t("forgotPassword.newPasswordPlaceholder")}
                      className={`${inputClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? t("common.hidePassword") : t("common.showPassword")}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="forgot-confirm-password"
                    className="block text-[12.5px] font-semibold text-slate-700 uppercase tracking-wide"
                  >
                    {t("forgotPassword.confirmPasswordLabel")}
                  </label>
                  <input
                    id="forgot-confirm-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <p className="text-center text-[13.5px] text-slate-500">
                  {t("forgotPassword.noCodeYet")}{" "}
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={() => void requestCode()}
                    className="font-semibold text-brand hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                  >
                    {cooldown > 0 ? t("forgotPassword.resendIn", { seconds: cooldown }) : t("forgotPassword.resendCode")}
                  </button>
                  {" · "}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setStep("email");
                      setOtp("");
                      setError(null);
                    }}
                    className="font-semibold text-slate-600 hover:underline cursor-pointer"
                  >
                    {t("forgotPassword.changeEmail")}
                  </button>
                </p>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[13.5px] leading-snug text-rose-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
                <span>{error}</span>
              </p>
            )}

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="w-1/2 py-3 text-[15px] font-semibold rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer transition"
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={loading}
                className="w-1/2 py-3 text-[15px] font-semibold rounded-xl bg-brand text-white shadow-md shadow-brand/25 hover:bg-brand-hover flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading
                  ? t("common.processing")
                  : step === "email"
                    ? t("forgotPassword.sendCode")
                    : t("forgotPassword.resetAction")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
