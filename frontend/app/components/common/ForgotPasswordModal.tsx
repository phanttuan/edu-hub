"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, MailCheck, X } from "lucide-react";
import { toast } from "./Toast";
import { useDialogFocus } from "@/components/ui/useDialogFocus";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

/** Khớp quy tắc mật khẩu của backend (PASSWORD_PATTERN): ≥ 8 ký tự, có chữ hoa, chữ thường và chữ số */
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

/**
 * Quên mật khẩu 2 bước: (1) nhập email → backend gửi mã OTP 6 số; (2) nhập mã + mật khẩu mới.
 * Đặt lại thành công thì mọi phiên cũ bị đăng xuất; người dùng đăng nhập lại bằng mật khẩu mới.
 */
export function ForgotPasswordModal({
  initialEmail,
  onClose,
  onDone,
}: {
  initialEmail?: string;
  onClose: () => void;
  /** Gọi khi đặt lại thành công — trang đăng nhập điền sẵn email */
  onDone?: (email: string) => void;
}) {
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
      setError("Email không đúng định dạng (vd: name@domain.com).");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const { ok, result } = await postJson("/auth/forgot-password", { email: trimmed });
      if (!ok) {
        setError(firstError(result, "Không gửi được mã. Vui lòng thử lại."));
        return;
      }
      setStep("reset");
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.success("Đã gửi yêu cầu", result.message || "Vui lòng kiểm tra hộp thư của bạn.");
    } catch {
      setError("Không thể kết nối đến máy chủ. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  };

  const submitReset = async () => {
    if (!/^\d{6}$/.test(otp.trim())) {
      setError("Mã xác thực gồm đúng 6 chữ số.");
      return;
    }
    if (!PASSWORD_RULE.test(newPassword)) {
      setError("Mật khẩu mới cần 8–64 ký tự, gồm chữ hoa, chữ thường và chữ số.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Mật khẩu nhập lại không khớp.");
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
        setError(firstError(result, "Không đặt lại được mật khẩu. Vui lòng thử lại."));
        return;
      }
      setStep("done");
      toast.success("Đặt lại mật khẩu thành công", "Hãy đăng nhập bằng mật khẩu mới.");
    } catch {
      setError("Không thể kết nối đến máy chủ. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    "w-full px-4 py-3 text-[15px] bg-slate-50 border border-slate-200 rounded-xl placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white transition";

  return (
    // overflow-y-auto + my-auto: màn hình thấp (điện thoại xoay ngang) vẫn cuộn tới được nút gửi
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <button
        type="button"
        aria-label="Đóng"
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
          aria-label="Đóng"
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
                Đã đặt lại mật khẩu
              </h3>
              <p className="text-[14.5px] text-slate-500 leading-relaxed max-w-[340px] mx-auto">
                Mọi phiên đăng nhập cũ đã được đăng xuất. Hãy đăng nhập lại bằng mật khẩu mới.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onDone?.(email.trim());
                onClose();
              }}
              className="w-full py-3 text-[15px] font-semibold rounded-xl bg-brand text-white shadow-md shadow-blue-600/25 hover:bg-blue-700 cursor-pointer transition"
            >
              Đăng nhập ngay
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
            <div className="w-16 h-16 rounded-full bg-blue-50 text-blue-600 ring-8 ring-blue-50/60 mx-auto flex items-center justify-center">
              {step === "email" ? <KeyRound className="w-7 h-7" /> : <MailCheck className="w-7 h-7" />}
            </div>
            <div className="space-y-2 text-center">
              <h3 id="forgot-password-title" className="text-[22px] font-extrabold tracking-tight text-slate-900">
                {step === "email" ? "Quên mật khẩu?" : "Đặt mật khẩu mới"}
              </h3>
              <p className="text-[14.5px] text-slate-500 leading-relaxed max-w-[360px] mx-auto">
                {step === "email" ? (
                  "Nhập email tài khoản của bạn, chúng tôi sẽ gửi mã xác thực 6 số để đặt lại mật khẩu. Tài khoản đăng nhập bằng Google cũng dùng cách này để đặt mật khẩu đầu tiên."
                ) : (
                  <>
                    Nhập mã 6 số vừa gửi tới <span className="font-semibold text-slate-700">{email.trim()}</span> (hiệu
                    lực 5 phút) và mật khẩu mới.
                  </>
                )}
              </p>
            </div>

            {step === "email" ? (
              <div className="space-y-2">
                <label htmlFor="forgot-email" className="block text-[12.5px] font-semibold text-slate-700 uppercase tracking-wide">
                  Email đã đăng ký
                </label>
                <input
                  id="forgot-email"
                  type="email"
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
                    Mã xác thực
                  </label>
                  <input
                    id="forgot-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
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
                    Mật khẩu mới
                  </label>
                  <div className="relative">
                    <input
                      id="forgot-new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Tối thiểu 8 ký tự"
                      className={`${inputClass} pr-11`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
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
                    Nhập lại mật khẩu mới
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
                  Không nhận được mã?{" "}
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={() => void requestCode()}
                    className="font-semibold text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                  >
                    {cooldown > 0 ? `Gửi lại sau ${cooldown}s` : "Gửi lại mã"}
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
                    Đổi email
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
                Hủy
              </button>
              <button
                type="submit"
                disabled={loading}
                className="w-1/2 py-3 text-[15px] font-semibold rounded-xl bg-brand text-white shadow-md shadow-blue-600/25 hover:bg-blue-700 flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {loading ? "Đang xử lý..." : step === "email" ? "Gửi mã" : "Đặt lại mật khẩu"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
