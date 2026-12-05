"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import FieldError from "../components/common/FieldError";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
} from "lucide-react";
import Navbar from "../components/common/Navbar";
import { toast } from "@/components/ui/Toast";
import { resolvePostLoginDestination, safeCallbackPath, saveAuthSession } from "@/lib/auth";
import { GoogleAuthButton } from "../components/common/GoogleAuthButton";
import { ForgotPasswordModal } from "../components/common/ForgotPasswordModal";
import TurnstileWidget, { isTurnstileEnabled } from "../components/common/TurnstileWidget";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api/v1";

function LoginFormContent() {
  const { t } = useI18n();
  usePageTitle(t("login.pageTitle"));
  const searchParams = useSearchParams();

  const [email, setEmail] = useState(() => searchParams.get("email") || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    password?: string;
  }>({});

  const [showForgotModal, setShowForgotModal] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  useEffect(() => {
    try {
      localStorage.removeItem("user");
      localStorage.removeItem("auth_token");
      sessionStorage.clear();
    } catch {}
  }, []);

  const handleEmailChange = (val: string) => {
    setEmail(val);
    if (fieldErrors.email) {
      setFieldErrors((prev) => ({ ...prev, email: undefined }));
    }
    setErrorMessage(null);
  };

  const handlePasswordChange = (val: string) => {
    setPassword(val);
    if (fieldErrors.password) {
      setFieldErrors((prev) => ({ ...prev, password: undefined }));
    }
    setErrorMessage(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const errors: { email?: string; password?: string } = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      errors.email = t("login.emailRequired");
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(trimmedEmail)) {
        errors.email = t("login.emailInvalid");
      }
    }

    if (!password) {
      errors.password = t("login.passwordRequired");
    } else if (password.length < 8) {
      errors.password = t("login.passwordMin");
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    if (isTurnstileEnabled && !turnstileToken) {
      setErrorMessage(t("turnstile.required"));
      return;
    }

    setFieldErrors({});
    setIsLoading(true);

    try {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          email: trimmedEmail,
          password,
          rememberMe,
          ...(turnstileToken ? { turnstileToken } : {}),
        }),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (result.errors && typeof result.errors === "object") {
          setFieldErrors(result.errors);
        }
        const msg = result.message || t("login.invalidCredentials");
        setErrorMessage(msg);
        toast.error(t("login.loginFailedTitle"), msg);
        setTurnstileResetKey((k) => k + 1);
        setIsLoading(false);
        return;
      }

      saveAuthSession(result.data?.tokens, result.data?.user);

      const user = result.data?.user;
      let targetPath = "/teacher";
      let roleLabel = t("roles.TEACHER");

      if (user?.role === "ADMIN") {
        targetPath = "/admin";
        roleLabel = t("roles.ADMIN");
      } else if (user?.role === "STUDENT") {
        targetPath = "/student";
        roleLabel = t("roles.STUDENT");
      } else if (user?.role === "TEACHER") {
        targetPath = "/teacher";
        roleLabel = t("roles.TEACHER");
      }

      toast.flash(
        "success",
        t("toast.loginSuccessTitle"),
        user?.fullName ? t("login.welcomeBack", { name: user.fullName }) : t("toast.loginSuccessGeneric"),
        { icon: "login", badge: roleLabel },
      );

      let destination = targetPath;
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const callbackPath = safeCallbackPath(params.get("callbackUrl"));
        if (callbackPath) {
          destination = callbackPath;
        }
      }

      window.location.href = resolvePostLoginDestination(user, destination);
    } catch {
      const networkError = t("errors.networkUnreachable");
      setErrorMessage(networkError);
      toast.error(t("login.connectionErrorTitle"), networkError);
      setTurnstileResetKey((k) => k + 1);
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col pt-16 selection:bg-brand selection:text-white">
      <Navbar forceSolid={true} />

      <div className="fixed inset-0 z-0">
        <Image
          src="/images/background_login.webp"
          alt={t("login.bgAlt")}
          fill
          priority
          quality={100}
          className="object-cover object-center"
        />
        <div className="absolute inset-0 bg-slate-900/35 backdrop-blur-[2px]" />
      </div>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-4">
        <div className="w-full max-w-[530px] bg-white/95 backdrop-blur-xl rounded-3xl shadow-[0_20px_50px_rgba(15,23,42,0.2)] border border-white/80 px-8 py-7 sm:px-11 sm:py-8 transition-all duration-300">
          <div className="text-center mb-4 sm:mb-5">
            <div className="flex justify-center mb-2">
              <Link href="/" className="inline-block transition-transform hover:scale-105 duration-200" title={t("login.homeLinkTitle")}>
                <Image
                  src="/images/logo.webp"
                  alt={t("common.appName")}
                  width={140}
                  height={36}
                  priority
                  className="h-8 sm:h-8.5 w-auto object-contain"
                />
              </Link>
            </div>
            <h1 className="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight leading-tight">
              {t("login.heading")}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {t("login.subtitle")}
            </p>
          </div>

          {errorMessage && (
            <div className="mb-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-start gap-2.5 animate-fadeIn">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
              <div className="leading-relaxed">{errorMessage}</div>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="email"
                  className="shrink-0 text-xs font-semibold text-slate-700 uppercase tracking-wide"
                >
                  {t("login.emailLabel")}
                </label>
                <FieldError message={fieldErrors.email} />
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  placeholder={t("login.emailPlaceholder")}
                  autoComplete="email"
                  className={`w-full pl-10 pr-4 py-2.5 sm:py-3 text-sm rounded-xl focus:outline-none transition-all placeholder:text-slate-400 text-slate-800 ${
                    fieldErrors.email
                      ? "bg-rose-50/30 border border-rose-300 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                      : "bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                  }`}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="password"
                  className="shrink-0 text-xs font-semibold text-slate-700 uppercase tracking-wide"
                >
                  {t("login.passwordLabel")}
                </label>
                <FieldError message={fieldErrors.password} />
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => handlePasswordChange(e.target.value)}
                  placeholder={t("login.passwordPlaceholder")}
                  autoComplete="current-password"
                  className={`w-full pl-10 pr-10 py-2.5 sm:py-3 text-sm rounded-xl focus:outline-none transition-all placeholder:text-slate-400 text-slate-800 ${
                    fieldErrors.password
                      ? "bg-rose-50/30 border border-rose-300 focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                      : "bg-slate-50/70 hover:bg-slate-50 focus:bg-white border border-slate-200 focus:ring-2 focus:ring-blue-600 focus:border-transparent"
                  }`}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label={showPassword ? t("common.hidePassword") : t("common.showPassword")}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 border-slate-300 transition-colors cursor-pointer"
                />
                <span className="text-xs sm:text-sm text-slate-600">{t("login.rememberMe")}</span>
              </label>
              <button
                type="button"
                onClick={() => setShowForgotModal(true)}
                className="text-xs sm:text-sm font-medium text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
              >
                {t("login.forgotPassword")}
              </button>
            </div>

            <TurnstileWidget
              action="login"
              resetKey={turnstileResetKey}
              onToken={(token) => {
                setTurnstileToken(token);
                if (token) setErrorMessage(null);
              }}
            />

            <button
              type="submit"
              disabled={isLoading || (isTurnstileEnabled && !turnstileToken)}
              className="w-full py-2.5 sm:py-3 px-4 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm sm:text-base shadow-md shadow-brand/25 transition-all duration-200 flex items-center justify-center cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed mt-2 active:scale-[0.99]"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-2" />
                  <span>{t("login.submitting")}</span>
                </>
              ) : (
                <span>{t("login.submit")}</span>
              )}
            </button>
          </form>

          <div className="flex items-center my-3.5 sm:my-4">
            <div className="flex-1 border-t border-slate-200" />
            <span className="px-3.5 text-xs font-semibold text-slate-500 uppercase tracking-wider">
              {t("login.or")}
            </span>
            <div className="flex-1 border-t border-slate-200" />
          </div>

          <div>
            <GoogleAuthButton
              mode="login"
              onError={(msg) => setErrorMessage(msg)}
            />
          </div>

          <div className="mt-3.5 pt-2.5 border-t border-slate-100 text-center text-xs sm:text-sm text-slate-500">
            {t("login.noAccount")}{" "}
            <Link
              href="/register"
              className="font-semibold text-blue-600 hover:text-blue-700 hover:underline"
            >
              {t("login.registerNow")}
            </Link>
          </div>
        </div>
      </main>

      {showForgotModal && (
        <ForgotPasswordModal
          initialEmail={email}
          onClose={() => setShowForgotModal(false)}
          onDone={(resetEmail) => {
            setEmail(resetEmail);
            setPassword("");
            setErrorMessage(null);
          }}
        />
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-900">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
